import { DayOfWeek } from '../types';

const DAY_PATTERNS: { day: DayOfWeek; regex: RegExp }[] = [
  { day: 'Mon', regex: /\b(mon(day)?)\b/i },
  { day: 'Tue', regex: /\b(tue(sday|s)?)\b/i },
  { day: 'Wed', regex: /\b(wed(nesday)?)\b/i },
  { day: 'Thu', regex: /\b(thu(rsday|rs|r)?)\b/i },
  { day: 'Fri', regex: /\b(fri(day)?)\b/i },
  { day: 'Sat', regex: /\b(sat(urday)?)\b/i },
];

const NOISE_WORDS = new Set([
  'DAY', 'TIME', 'TIMETABLE', 'SCHEDULE', 'CLASS', 'CLASSES', 'ROOM',
  'LUNCH', 'BREAK', 'RECESS', 'FREE', 'PERIOD', 'SLOT', 'NO', 'SEM',
  'AM', 'PM', 'TO', 'THE', 'AND', 'OR',
]);

function normalizeTimeRange(raw: string): string | null {
  const m = raw.match(/(\d{1,2})[:.](\d{2})\s*(?:[-–—]+|\bto\b)\s*(\d{1,2})[:.](\d{2})/i);
  if (!m) return null;
  let sh = Number(m[1]);
  const sm = Number(m[2]);
  let eh = Number(m[3]);
  const em = Number(m[4]);
  if (sh < 7) sh += 12; // College afternoon heuristic (e.g. 2:00 -> 14:00)
  if (eh < 7 || (eh < sh && eh <= 12)) eh += 12;
  if (sh > 23 || eh > 23 || sm > 59 || em > 59) return null;
  return `${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}-${String(eh).padStart(
    2,
    '0'
  )}:${String(em).padStart(2, '0')}`;
}

/**
 * Parses raw OCR text into clean Quick Paste lines:
 *   Mon: SUB1, SUB2, SUB3
 *   Tue: 09:00-10:00 SUB1, 10:00-11:00 SUB2
 */
export function parseOcrTextToPasteLines(rawText: string): {
  pasteText: string;
  detectedDays: number;
  detectedClasses: number;
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/[|_[\]{}()~`]+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2);

  // Extract header time ranges if present on top rows
  const headerTimes: string[] = [];
  for (const line of lines.slice(0, 4)) {
    const matches = line.match(/\d{1,2}[:.]\d{2}\s*(?:[-–—]+|\bto\b)\s*\d{1,2}[:.]\d{2}/gi) ?? [];
    for (const m of matches) {
      const norm = normalizeTimeRange(m);
      if (norm && !headerTimes.includes(norm)) headerTimes.push(norm);
    }
  }

  const outputLines: string[] = [];
  let detectedClasses = 0;
  const seenDays = new Set<DayOfWeek>();

  for (const line of lines) {
    const dayMatch = DAY_PATTERNS.find((dp) => dp.regex.test(line));
    if (!dayMatch || seenDays.has(dayMatch.day)) continue;

    // Strip the day word and split remaining tokens
    const rest = line.replace(dayMatch.regex, ' ').replace(/[:;,]+/g, ' ').trim();
    const rawTokens = rest
      .split(/\s+/)
      .map((t) => t.replace(/[^A-Za-z0-9&+-]/g, '').trim())
      .filter(Boolean);

    const subjectCodes: string[] = [];
    for (const tok of rawTokens) {
      // Skip pure numbers (room numbers, dates, times)
      if (/^\d+([.:-]\d+)*$/.test(tok)) continue;
      if (tok.length < 2 || tok.length > 10) continue;
      const upper = tok.toUpperCase();
      if (NOISE_WORDS.has(upper)) continue;
      subjectCodes.push(upper.slice(0, 8));
    }

    if (subjectCodes.length === 0) continue;
    seenDays.add(dayMatch.day);

    const formatted = subjectCodes.map((code, idx) =>
      headerTimes[idx] ? `${headerTimes[idx]} ${code}` : code
    );
    detectedClasses += formatted.length;
    outputLines.push(`${dayMatch.day}: ${formatted.join(', ')}`);
  }

  return {
    pasteText: outputLines.join('\n'),
    detectedDays: seenDays.size,
    detectedClasses,
  };
}

/**
 * Runs 100% free, private, on-device OCR using Tesseract.js (no API key required!).
 */
export async function runOnDeviceTimetableOcr(
  imageDataUrl: string,
  onProgress?: (pct: number, status: string) => void
): Promise<{
  rawText: string;
  pasteText: string;
  detectedDays: number;
  detectedClasses: number;
}> {
  const Tesseract = await import('tesseract.js');
  const result = await Tesseract.recognize(imageDataUrl, 'eng', {
    logger: (m) => {
      if (onProgress && typeof m.progress === 'number') {
        const pct = Math.round(m.progress * 100);
        const label =
          m.status === 'recognizing text'
            ? `Reading text (${pct}%)...`
            : m.status === 'loading language traineddata'
              ? `Loading OCR engine (${pct}%)...`
              : `Preparing image (${pct}%)...`;
        onProgress(pct, label);
      }
    },
  });

  const rawText = result?.data?.text ?? '';
  const parsed = parseOcrTextToPasteLines(rawText);
  return { rawText, ...parsed };
}
