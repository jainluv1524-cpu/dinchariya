export const VALID_STATUSES = new Set(['present', 'absent', 'cancelled']);
export const VALID_COLORS = new Set(['sky', 'peach', 'mint', 'lavender', 'coral', 'highlight']);
export const VALID_SUBJECT_TYPES = new Set(['Lecture', 'Lab', 'Tutorial']);
export const VALID_DAYS = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
export const VALID_REASONS = new Set(['medical', 'od', 'personal']);

export function clampWeight(value, fallback = 1) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(4, Math.max(1, Math.round(num)));
}

export function sanitizeReason(value) {
  if (value === null || value === undefined || value === '') return null;
  const clean = String(value).trim().toLowerCase();
  return VALID_REASONS.has(clean) ? clean : null;
}

export const GEMINI_OCR_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-3.8-flash',
];

const MODEL_CACHE_TTL_MS = 60 * 60 * 1000;
let cachedModels = null;
let cachedModelsAt = 0;

/**
 * Dynamically discovers active multimodal Gemini Flash models enabled for the API key
 * so deprecated/renamed model IDs never break timetable scanning.
 */
async function resolveGeminiVisionModels(apiKey) {
  if (cachedModels && Date.now() - cachedModelsAt < MODEL_CACHE_TTL_MS) {
    return cachedModels;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
      signal: controller.signal,
      headers: { 'x-goog-api-key': apiKey },
    });
    if (!res.ok) return GEMINI_OCR_MODELS;
    const data = await res.json();
    const list = Array.isArray(data?.models) ? data.models : [];

    const valid = list
      .filter((m) => {
        const methods = m?.supportedGenerationMethods || [];
        if (!methods.includes('generateContent')) return false;
        const id = String(m?.name || '').replace(/^models\//, '').toLowerCase();
        if (!id.startsWith('gemini-')) return false;
        // Skip retired, preview/exp, TTS, embedding, image-gen, audio-only, robotics, computer-use
        if (
          id.includes('embedding') ||
          id.includes('tts') ||
          id.includes('imagen') ||
          id.includes('veo') ||
          id.includes('audio') ||
          id.includes('robotics') ||
          id.includes('computer-use') ||
          id.includes('gemma') ||
          id.includes('live') ||
          id.includes('2.5-flash') ||
          id.includes('2.0-flash') ||
          id.includes('1.5-') ||
          id.includes('1.0-')
        ) {
          return false;
        }
        return id.includes('flash');
      })
      .map((m) => String(m.name).replace(/^models\//, ''));

    // Prioritize fastest stable Flash models first
    const score = (id) => {
      if (id === 'gemini-3.5-flash-lite') return 0;
      if (id === 'gemini-flash-lite-latest') return 1;
      if (id === 'gemini-flash-latest') return 2;
      if (/flash-lite/.test(id) && !/preview|exp/.test(id)) return 3;
      if (/flash/.test(id) && !/preview|exp|image/.test(id)) return 4;
      if (!/preview|exp/.test(id)) return 5;
      return 6;
    };

    valid.sort((a, b) => score(a) - score(b) || b.localeCompare(a));
    if (valid.length > 0) {
      cachedModels = Array.from(new Set([...valid, ...GEMINI_OCR_MODELS])).slice(0, 5);
      cachedModelsAt = Date.now();
      return cachedModels;
    }
  } catch {
    // Fall back silently to default list if ListModels is slow/blocked
  } finally {
    clearTimeout(timer);
  }
  return GEMINI_OCR_MODELS;
}

export const TIMETABLE_OCR_PROMPT = `Extract the complete weekly college class timetable from this image.
Carefully handle complex tables:
- Supports BOTH layouts: Days as rows OR Days as columns (transposed).
- Merged / multi-hour lab cells: repeat the exact lab code in EVERY time slot it spans.
- Ignore teacher names/initials, room numbers (e.g. R-204, LH2, CR3), and header/footer text.
- If a cell has split batches (e.g. A1/A2), pick the primary subject or keep short combined code.
- Treat Lunch, Break, Recess, Sports, Library, or empty cells as null.
- Convert ALL times to 24-hour "HH:MM" format (e.g. 1:00 PM -> "13:00").
- Use short uppercase subject codes (max 8 chars, e.g. "DBMS", "DBMSLAB", "OS", "CS301").

Return ONLY valid JSON matching this exact schema:
{
  "slots": [{ "start": "09:00", "end": "10:00" }],
  "schedule": {
    "Mon": ["SUB1", "SUB2", null],
    "Tue": [],
    "Wed": [],
    "Thu": [],
    "Fri": [],
    "Sat": []
  }
}
Every day array length should match "slots" length (use null for free periods).`;

export function parseGeminiJsonResponse(rawText) {
  const cleaned = String(rawText || '')
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  const jsonStr = start !== -1 && end > start ? cleaned.slice(start, end + 1) : cleaned;
  const parsed = JSON.parse(jsonStr);
  if (!parsed || !Array.isArray(parsed.slots) || typeof parsed.schedule !== 'object' || !parsed.schedule) {
    const err = new Error('AI returned an unexpected timetable format.');
    err.status = 502;
    throw err;
  }
  return parsed;
}

export async function runGeminiTimetableOcr({ apiKey, base64, mimeType }) {
  let lastStatus = 502;
  let lastDetail = 'No Gemini model responded.';
  const candidateModels = await resolveGeminiVisionModels(apiKey);

  for (const model of candidateModels) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    let apiRes;
    try {
      apiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: TIMETABLE_OCR_PROMPT },
                  { inline_data: { mime_type: mimeType, data: base64 } },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.1,
              maxOutputTokens: 4096,
              thinkingConfig: { thinkingBudget: 0 },
            },
          }),
        }
      );
    } catch (fetchErr) {
      lastStatus = 504;
      lastDetail = fetchErr?.name === 'AbortError' ? `${model} timed out` : String(fetchErr?.message || fetchErr);
      continue;
    } finally {
      clearTimeout(timer);
    }

    if (apiRes.ok) {
      const ocrJson = await apiRes.json();
      const rawText = ocrJson?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      return parseGeminiJsonResponse(rawText);
    }

    lastStatus = apiRes.status;
    try {
      const errBody = await apiRes.json();
      lastDetail = errBody?.error?.message || `HTTP ${apiRes.status}`;
    } catch {
      lastDetail = `HTTP ${apiRes.status}`;
    }

    // If model rejects thinkingConfig, retry same model cleanly without thinkingConfig
    if (apiRes.status === 400 && /thinking/i.test(lastDetail)) {
      const retryCtrl = new AbortController();
      const retryTimer = setTimeout(() => retryCtrl.abort(), 14000);
      try {
        const retryRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: 'POST',
            signal: retryCtrl.signal,
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: TIMETABLE_OCR_PROMPT },
                    { inline_data: { mime_type: mimeType, data: base64 } },
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.1,
                maxOutputTokens: 4096,
              },
            }),
          }
        );
        if (retryRes.ok) {
          const ocrJson = await retryRes.json();
          const rawText = ocrJson?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
          return parseGeminiJsonResponse(rawText);
        }
        lastStatus = retryRes.status;
        try {
          const retryErr = await retryRes.json();
          lastDetail = retryErr?.error?.message || `HTTP ${retryRes.status}`;
        } catch {
          lastDetail = `HTTP ${retryRes.status}`;
        }
      } catch (retryFetchErr) {
        lastStatus = 504;
        lastDetail =
          retryFetchErr?.name === 'AbortError'
            ? `${model} timed out`
            : String(retryFetchErr?.message || retryFetchErr);
      } finally {
        clearTimeout(retryTimer);
      }
    }

    // Stop retrying on auth errors (bad API key) — retrying won't help
    if (apiRes.status === 400 && /api.?key/i.test(lastDetail)) break;
    if (apiRes.status === 401 || apiRes.status === 403) break;
    // Invalidate model cache if Google retired/moved a model so next call re-discovers
    if (apiRes.status === 404 || /deprecated|no longer available|not found/i.test(lastDetail)) {
      cachedModels = null;
    }
  }

  const err = new Error(`Gemini AI (${lastStatus}): ${lastDetail}`);
  err.status = lastStatus === 429 ? 429 : lastStatus === 401 || lastStatus === 403 ? 403 : 502;
  throw err;
}

export function formatTimeLabel(hhmm) {
  const [hStr, mStr] = String(hhmm).split(':');
  let h = Number(hStr);
  const m = Number(mStr) || 0;
  if (!Number.isFinite(h)) return String(hhmm);
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function normalizeShareCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

const SHARE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generateShareCode() {
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += SHARE_ALPHABET[Math.floor(Math.random() * SHARE_ALPHABET.length)];
  }
  return out;
}

export function clampTargetPercent(value, fallback = 75) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(99, Math.max(1, Math.round(num)));
}

export function matchPath(pattern, pathname) {
  const patParts = pattern.split('/').filter(Boolean);
  const pathParts = pathname.split('/').filter(Boolean);
  if (patParts.length !== pathParts.length) return null;
  const params = {};
  for (let i = 0; i < patParts.length; i += 1) {
    if (patParts[i].startsWith(':')) {
      params[patParts[i].slice(1)] = decodeURIComponent(pathParts[i]);
    } else if (patParts[i] !== pathParts[i]) {
      return null;
    }
  }
  return params;
}
