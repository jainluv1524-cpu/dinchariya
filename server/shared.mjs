export const VALID_STATUSES = new Set(['present', 'absent', 'cancelled']);
export const VALID_COLORS = new Set(['sky', 'peach', 'mint', 'lavender', 'coral', 'highlight']);
export const VALID_SUBJECT_TYPES = new Set(['Lecture', 'Lab', 'Tutorial']);
export const VALID_DAYS = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);

export const GEMINI_OCR_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-2.5-flash',
];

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

  for (const model of GEMINI_OCR_MODELS) {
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
