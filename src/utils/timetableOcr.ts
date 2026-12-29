import type { DayOfWeek } from '../types';

export interface OcrWord {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
  conf: number;
}

export interface ParsedTimetableOcr {
  pasteText: string;
  detectedDays: number;
  detectedClasses: number;
  layout: 'rows' | 'columns' | 'none';
}

const DAY_ORDER: DayOfWeek[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const DAY_TOKEN_PATTERNS: { day: DayOfWeek; regex: RegExp }[] = [
  { day: 'Mon', regex: /^(mon|monday|m0n|rn0n)$/i },
  { day: 'Tue', regex: /^(tue|tues|tuesday|tve|tu)$/i },
  { day: 'Wed', regex: /^(wed|weds|wednesday|wcd)$/i },
  { day: 'Thu', regex: /^(thu|thur|thurs|thursday|th)$/i },
  { day: 'Fri', regex: /^(fri|friday|fr1|fr)$/i },
  { day: 'Sat', regex: /^(sat|saturday|5at|sa)$/i },
];

const NOISE_WORDS = new Set([
  'DAY', 'DAYS', 'TIME', 'TIMING', 'TIMINGS', 'TIMETABLE', 'SCHEDULE', 'ROUTINE',
  'CLASS', 'CLASSES', 'ROOM', 'NO', 'SEM', 'SEMESTER', 'SECTION', 'SEC', 'BATCH',
  'BREAK', 'LUNCH', 'RECESS', 'TEA', 'TIFFIN', 'FREE', 'OFF', 'HOLIDAY', 'SPORTS',
  'LIBRARY', 'MENTOR', 'MENTORING', 'ASSEMBLY', 'PERIOD', 'SLOT', 'SLOTS', 'SR',
  'FROM', 'TO', 'AM', 'PM', 'THE', 'AND', 'OR', 'FOR', 'OF', 'IN', 'AT', 'ON',
  'PROF', 'DR', 'MR', 'MS', 'MRS', 'LABS', 'TUT', 'LECTURE', 'LEC', 'DEPT',
  'YEAR', 'BRANCH', 'COURSE', 'SUBJECT', 'SUBJECTS', 'CODE', 'FACULTY', 'NAME',
  'SUNDAY', 'SUN', 'EFFECTIVE', 'DATE', 'WEF', 'WEEK', 'WEEKLY', 'VERSION',
]);

// Matches: 9-10, 09:00-10:00, 9.00 - 9.50, 1:15 to 2:05, 09:00AM-10:00AM, 09:00 - 10:00
const TIME_RANGE_GLOBAL_RE =
  /\b(\d{1,2})(?:[:.](\d{2}))?\s*(?:am|pm)?\s*(?:[-–—~]+|\bto\b)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(?:am|pm)?\b/gi;

const SINGLE_TIME_RE = /^(\d{1,2})[:.](\d{2})(?:am|pm)?$/i;

function normalizeHourMin(hRaw: string, mRaw?: string): { h: number; m: number } | null {
  const h = Number(hRaw);
  const m = mRaw !== undefined ? Number(mRaw) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return { h, m };
}

function toCollegeTimeRange(
  shRaw: string,
  smRaw: string | undefined,
  ehRaw: string,
  emRaw: string | undefined,
  hasAmPmHint = ''
): string | null {
  const start = normalizeHourMin(shRaw, smRaw);
  const end = normalizeHourMin(ehRaw, emRaw);
  if (!start || !end) return null;

  let sh = start.h;
  let eh = end.h;

  // Reject impossible period lengths (e.g., room numbers like "201-202" or dates like "12-2026")
  if (sh > 20 || eh > 22) return null;

  const hint = hasAmPmHint.toLowerCase();
  if (hint.includes('pm') && sh >= 1 && sh <= 11 && !hint.includes('am')) {
    sh += 12;
    if (eh >= 1 && eh <= 11) eh += 12;
  } else {
    // College afternoon heuristic: 1:00..6:59 is PM
    if (sh >= 1 && sh <= 6) sh += 12;
    if (eh >= 1 && eh <= 7) eh += 12;
    if (eh < sh && eh <= 12) eh += 12;
  }

  // Must be a plausible class duration (20 mins .. 4 hours)
  const startMins = sh * 60 + start.m;
  const endMins = eh * 60 + end.m;
  const diff = endMins - startMins;
  if (diff < 20 || diff > 240) return null;
  if (sh > 23 || eh > 23) return null;

  return `${String(sh).padStart(2, '0')}:${String(start.m).padStart(2, '0')}-${String(
    eh
  ).padStart(2, '0')}:${String(end.m).padStart(2, '0')}`;
}

function extractTimeRanges(text: string): string[] {
  const results: string[] = [];
  const regex = new RegExp(TIME_RANGE_GLOBAL_RE.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const full = m[0];
    // Require colon/dot OR small college hour (7..18 / 1..6) so we don't confuse "2025-2026"
    const hasSep = /[:.]/.test(full);
    const sh = Number(m[1]);
    const eh = Number(m[3]);
    if (!hasSep && (sh > 12 || eh > 12 || sh === 0 || eh === 0)) continue;
    const norm = toCollegeTimeRange(m[1], m[2], m[3], m[4], full);
    if (norm) results.push(norm);
  }
  return results;
}

function matchDayToken(raw: string): DayOfWeek | null {
  const cleaned = raw.replace(/[^A-Za-z0-9]/g, '');
  if (!cleaned) return null;
  for (const pat of DAY_TOKEN_PATTERNS) {
    if (pat.regex.test(cleaned)) return pat.day;
  }
  return null;
}

function isNoiseWord(raw: string): boolean {
  const upper = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!upper) return true;
  if (NOISE_WORDS.has(upper)) return true;
  if (/^\d+$/.test(upper)) return true;
  // Room numbers like LH2, CR3, LT1, R-204, B204, G01, F12
  if (/^(LH|CR|LT|ROOM|HALL|BLK)-?\d{1,4}[A-Z]?$/i.test(raw.trim())) return true;
  if (/^(R|B|C|G|F|S)(-?\d{2,4}|-\d{1,4})[A-Z]?$/i.test(raw.trim())) return true;
  return false;
}

function cleanSubjectCellText(raw: string): string | null {
  // Remove time ranges inside cell
  let cleaned = raw
    .replace(new RegExp(TIME_RANGE_GLOBAL_RE.source, 'gi'), ' ')
    .replace(/[|_[\]{}()~`•·.,;:/\\=]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return null;

  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9&+-]+$/g, ''))
    .filter(Boolean);

  const kept: string[] = [];
  for (const tok of tokens) {
    if (SINGLE_TIME_RE.test(tok)) continue;
    if (matchDayToken(tok)) continue;
    if (isNoiseWord(tok)) continue;
    // Drop lone punctuation or OCR single-char junk except common 1-letter language subjects (C, R)
    if (tok.length === 1 && !/^[CR]$/i.test(tok)) continue;
    kept.push(tok.toUpperCase());
  }

  if (kept.length === 0) return null;

  // Turn multi-word cell into a clean compact code (max 8 chars, matching Quick Paste & backend limit)
  if (kept.length === 1) return kept[0].slice(0, 8);
  const joined = kept.join('');
  if (joined.length <= 8) return joined;

  // Prefer keeping first code + LAB suffix if it's a lab (e.g. "DBMS LAB" -> "DBMSLAB")
  const hasLab = kept.some((k) => k === 'LAB' || k === 'PRACTICAL' || k === 'PRAC');
  if (hasLab) {
    const base = kept.find((k) => k !== 'LAB' && k !== 'PRACTICAL' && k !== 'PRAC') || kept[0];
    return `${base.slice(0, 5)}LAB`.slice(0, 8);
  }
  // If looks like a subject code (letters+digits like CS301), prefer that
  const codeTok = kept.find((k) => /^[A-Z]{2,5}-?\d{2,4}$/.test(k));
  if (codeTok) return codeTok.replace('-', '').slice(0, 8);

  // Acronym for long multi-word names (e.g. "DATA STRUCTURES ALGO" -> "DSA") or first word
  if (kept.length >= 3) {
    return kept.map((k) => k[0]).join('').slice(0, 8);
  }
  return kept[0].slice(0, 8);
}

function buildPasteOutput(
  dayMap: Map<DayOfWeek, { time?: string; code: string }[]>,
  layout: 'rows' | 'columns'
): ParsedTimetableOcr {
  const lines: string[] = [];
  let detectedClasses = 0;

  for (const day of DAY_ORDER) {
    const items = dayMap.get(day);
    if (!items || items.length === 0) continue;
    const formatted = items.map((it) => (it.time ? `${it.time} ${it.code}` : it.code));
    detectedClasses += formatted.length;
    lines.push(`${day}: ${formatted.join(', ')}`);
  }

  return {
    pasteText: lines.join('\n'),
    detectedDays: lines.length,
    detectedClasses,
    layout: lines.length > 0 ? layout : 'none',
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Parse Tesseract TSV output into structured word bounding boxes.
 */
export function parseTsvWords(tsv: string): OcrWord[] {
  const words: OcrWord[] = [];
  const lines = tsv.split(/\r?\n/);
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split('\t');
    if (cols.length < 12) continue;
    const level = Number(cols[0]);
    if (level !== 5) continue; // word level
    const left = Number(cols[6]);
    const top = Number(cols[7]);
    const width = Number(cols[8]);
    const height = Number(cols[9]);
    const conf = Number(cols[10]);
    const text = cols.slice(11).join('\t').trim();
    if (!text || conf < 15 || width <= 1 || height <= 3) continue;
    // Drop pure vertical/horizontal border noise
    if (/^[|_—–\-=+\\/`~]+$/.test(text)) continue;
    words.push({ text, left, top, width, height, conf });
  }
  return words;
}

function clusterRows(words: OcrWord[]): OcrWord[][] {
  if (words.length === 0) return [];
  const medH = Math.max(10, median(words.map((w) => w.height)));
  const threshold = medH * 0.65;

  const sorted = [...words].sort((a, b) => a.top + a.height / 2 - (b.top + b.height / 2));
  const rows: { centerY: number; words: OcrWord[] }[] = [];

  for (const w of sorted) {
    const cy = w.top + w.height / 2;
    const last = rows[rows.length - 1];
    if (last && Math.abs(cy - last.centerY) <= threshold) {
      last.words.push(w);
      last.centerY =
        last.words.reduce((sum, x) => sum + x.top + x.height / 2, 0) / last.words.length;
    } else {
      rows.push({ centerY: cy, words: [w] });
    }
  }

  return rows.map((r) => r.words.sort((a, b) => a.left - b.left));
}

function extractTimeColumnsFromRow(row: OcrWord[]): { time: string; xCenter: number }[] {
  // Join adjacent tokens tightly to detect ranges split across boxes (e.g. ["09:00", "-", "10:00"])
  const cols: { time: string; xCenter: number }[] = [];
  let i = 0;
  while (i < row.length) {
    const windowEnd = Math.min(row.length, i + 5);
    let matched = false;
    for (let len = 1; len <= windowEnd - i; len += 1) {
      const slice = row.slice(i, i + len);
      // Don't bridge huge horizontal gaps when trying to form a single time range
      let gapTooBig = false;
      for (let k = 1; k < slice.length; k += 1) {
        const prev = slice[k - 1];
        const curr = slice[k];
        if (curr.left - (prev.left + prev.width) > Math.max(30, prev.height * 2.2)) {
          gapTooBig = true;
          break;
        }
      }
      if (gapTooBig) break;
      const joined = slice.map((w) => w.text).join(' ');
      const ranges = extractTimeRanges(joined);
      if (ranges.length === 1) {
        const x0 = slice[0].left;
        const x1 = slice[slice.length - 1].left + slice[slice.length - 1].width;
        cols.push({ time: ranges[0], xCenter: (x0 + x1) / 2 });
        i += len;
        matched = true;
        break;
      }
    }
    if (!matched) i += 1;
  }
  return cols;
}

function findNearestIndex(x: number, centers: number[], maxDist?: number): number {
  let bestIdx = -1;
  let bestDist = Infinity;
  for (let i = 0; i < centers.length; i += 1) {
    const d = Math.abs(x - centers[i]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  if (maxDist !== undefined && bestDist > maxDist) return -1;
  return bestIdx;
}

/**
 * Coordinate-aware grid parser supporting BOTH:
 *  - Days as rows (Mon/Tue/Wed... on the left, time ranges on top)
 *  - Days as columns (Mon/Tue/Wed... across the top, time ranges on the left)
 */
export function parseOcrWordsToTimetable(words: OcrWord[]): ParsedTimetableOcr {
  if (words.length < 4) {
    return { pasteText: '', detectedDays: 0, detectedClasses: 0, layout: 'none' };
  }

  const rows = clusterRows(words);

  // ── Strategy 1: Check for Days-as-Columns header (>= 3 distinct days on one row) ──
  let bestDayHeaderIdx = -1;
  let dayColumns: { day: DayOfWeek; xCenter: number }[] = [];
  for (let r = 0; r < Math.min(rows.length, 6); r += 1) {
    const found: { day: DayOfWeek; xCenter: number }[] = [];
    const seen = new Set<DayOfWeek>();
    for (const w of rows[r]) {
      const d = matchDayToken(w.text);
      if (d && !seen.has(d)) {
        seen.add(d);
        found.push({ day: d, xCenter: w.left + w.width / 2 });
      }
    }
    if (found.length >= 3 && found.length > dayColumns.length) {
      bestDayHeaderIdx = r;
      dayColumns = found;
    }
  }

  const colResult = new Map<DayOfWeek, { time?: string; code: string }[]>();
  if (bestDayHeaderIdx !== -1) {
    const centers = dayColumns.map((c) => c.xCenter);
    const colSpacing =
      centers.length >= 2 ? median(centers.slice(1).map((c, i) => c - centers[i])) : 200;

    for (let r = bestDayHeaderIdx + 1; r < rows.length; r += 1) {
      const row = rows[r];
      const timeCols = extractTimeColumnsFromRow(row);
      const rowTime = timeCols[0]?.time;
      const firstDayLeft = dayColumns[0].xCenter - colSpacing * 0.6;

      // Group words into nearest day column
      const buckets = new Map<number, OcrWord[]>();
      for (const w of row) {
        const wx = w.left + w.width / 2;
        if (wx < firstDayLeft) continue;
        const idx = findNearestIndex(wx, centers, colSpacing * 0.75);
        if (idx === -1) continue;
        if (!buckets.has(idx)) buckets.set(idx, []);
        buckets.get(idx)!.push(w);
      }

      buckets.forEach((cellWords, idx) => {
        const text = cellWords.map((w) => w.text).join(' ');
        const code = cleanSubjectCellText(text);
        if (!code) return;
        const day = dayColumns[idx].day;
        if (!colResult.has(day)) colResult.set(day, []);
        colResult.get(day)!.push({ time: rowTime, code });
      });
    }
  }
  const parsedCols = buildPasteOutput(colResult, 'columns');

  // ── Strategy 2: Days-as-Rows (Mon/Tue/Wed... in left column) ──
  let bestTimeCols: { time: string; xCenter: number }[] = [];
  let timeHeaderIdx = -1;
  for (let r = 0; r < Math.min(rows.length, 6); r += 1) {
    const tc = extractTimeColumnsFromRow(rows[r]);
    if (tc.length >= 2 && tc.length > bestTimeCols.length) {
      bestTimeCols = tc;
      timeHeaderIdx = r;
    }
  }

  const rowResult = new Map<DayOfWeek, { time?: string; code: string }[]>();
  const startRow = timeHeaderIdx >= 0 ? timeHeaderIdx + 1 : 0;
  const medGap = Math.max(18, median(words.map((w) => w.height)) * 1.45);

  for (let r = startRow; r < rows.length; r += 1) {
    const row = rows[r];
    // Find day token near start of row (first 3 words)
    let day: DayOfWeek | null = null;
    let dayWordIdx = -1;
    for (let i = 0; i < Math.min(3, row.length); i += 1) {
      const d = matchDayToken(row[i].text);
      if (d && !rowResult.has(d)) {
        day = d;
        dayWordIdx = i;
        break;
      }
    }
    if (!day) continue;

    const rest = row.slice(dayWordIdx + 1);
    if (rest.length === 0) continue;

    const entries: { time?: string; code: string }[] = [];
    if (bestTimeCols.length >= 2) {
      const centers = bestTimeCols.map((c) => c.xCenter);
      const colSpacing = median(centers.slice(1).map((c, i) => c - centers[i]));
      const buckets = new Map<number, OcrWord[]>();

      for (const w of rest) {
        const wx = w.left + w.width / 2;
        const idx = findNearestIndex(wx, centers, colSpacing * 0.8);
        if (idx === -1) continue;
        if (!buckets.has(idx)) buckets.set(idx, []);
        buckets.get(idx)!.push(w);
      }

      const sortedKeys = Array.from(buckets.keys()).sort((a, b) => a - b);
      for (const idx of sortedKeys) {
        const cellText = buckets
          .get(idx)!
          .map((w) => w.text)
          .join(' ');
        const code = cleanSubjectCellText(cellText);
        if (!code) continue;
        entries.push({ time: bestTimeCols[idx].time, code });
      }
    } else {
      // Group words into cells by horizontal whitespace gaps
      const groups: OcrWord[][] = [];
      for (const w of rest) {
        const last = groups[groups.length - 1];
        if (!last) {
          groups.push([w]);
        } else {
          const prev = last[last.length - 1];
          const gap = w.left - (prev.left + prev.width);
          if (gap > medGap) groups.push([w]);
          else last.push(w);
        }
      }
      for (const g of groups) {
        const text = g.map((w) => w.text).join(' ');
        const code = cleanSubjectCellText(text);
        if (!code) continue;
        entries.push({ code });
      }
    }

    if (entries.length > 0) rowResult.set(day, entries);
  }
  const parsedRows = buildPasteOutput(rowResult, 'rows');

  return parsedCols.detectedClasses > parsedRows.detectedClasses ? parsedCols : parsedRows;
}

/**
 * Fallback parser that works directly on plain OCR text (supports BOTH
 * Days-as-Rows and Days-as-Columns formats).
 */
export function parseOcrTextToPasteLines(rawText: string): ParsedTimetableOcr {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/[|_[\]{}()~`]+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2);

  // Extract header time ranges from first 6 lines
  let headerTimes: string[] = [];
  for (const line of lines.slice(0, 6)) {
    const found = extractTimeRanges(line);
    if (found.length > headerTimes.length) headerTimes = found;
  }

  // Try Days-as-Columns text table (e.g. "Time Mon Tue Wed Thu Fri")
  const colResult = new Map<DayOfWeek, { time?: string; code: string }[]>();
  for (let i = 0; i < Math.min(lines.length, 6); i += 1) {
    const tokens = lines[i].split(/\s+/);
    const dayCols: DayOfWeek[] = [];
    const seen = new Set<DayOfWeek>();
    for (const t of tokens) {
      const d = matchDayToken(t);
      if (d && !seen.has(d)) {
        seen.add(d);
        dayCols.push(d);
      }
    }
    if (dayCols.length >= 3) {
      for (let r = i + 1; r < lines.length; r += 1) {
        const rowTimes = extractTimeRanges(lines[r]);
        const rowTime = rowTimes[0];
        const stripped = lines[r].replace(new RegExp(TIME_RANGE_GLOBAL_RE.source, 'gi'), ' ');
        const cells = stripped
          .split(/\s+/)
          .filter((t) => !isNoiseWord(t) && !SINGLE_TIME_RE.test(t));
        for (let c = 0; c < Math.min(cells.length, dayCols.length); c += 1) {
          const code = cleanSubjectCellText(cells[c]);
          if (!code) continue;
          const day = dayCols[c];
          if (!colResult.has(day)) colResult.set(day, []);
          colResult.get(day)!.push({ time: rowTime, code });
        }
      }
      break;
    }
  }
  const parsedCols = buildPasteOutput(colResult, 'columns');

  // Try Days-as-Rows text table (e.g. "Mon: SUB1, SUB2, SUB3" or "Monday | DBMS | OS | CN")
  const rowResult = new Map<DayOfWeek, { time?: string; code: string }[]>();
  for (const line of lines) {
    const tokens = line.split(/[\s:,;]+/).filter(Boolean);
    let day: DayOfWeek | null = null;
    let dayIdx = -1;
    for (let i = 0; i < Math.min(2, tokens.length); i += 1) {
      const d = matchDayToken(tokens[i]);
      if (d && !rowResult.has(d)) {
        day = d;
        dayIdx = i;
        break;
      }
    }
    if (!day) continue;

    const rest = tokens.slice(dayIdx + 1).join(' ');
    const cleanedLine = rest.replace(new RegExp(TIME_RANGE_GLOBAL_RE.source, 'gi'), ' ');
    const rawItems = cleanedLine
      .split(/\s+/)
      .map((t) => cleanSubjectCellText(t))
      .filter((t): t is string => Boolean(t));

    if (rawItems.length === 0) continue;
    const entries = rawItems.map((code, idx) => ({
      time: headerTimes[idx],
      code,
    }));
    rowResult.set(day, entries);
  }
  const parsedRows = buildPasteOutput(rowResult, 'rows');

  return parsedCols.detectedClasses > parsedRows.detectedClasses ? parsedCols : parsedRows;
}

/**
 * Prepares a timetable image for maximum OCR accuracy:
 * - Upscales small screenshots (min width 1800px, max 2600px)
 * - Auto-inverts dark mode screenshots
 * - Converts to grayscale + percentile contrast stretch (clears pastel cell fills)
 * - Erases long solid table border lines that confuse Tesseract
 */
async function preprocessImageForOcr(imageDataUrl: string): Promise<HTMLCanvasElement> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode timetable image.'));
    el.src = imageDataUrl;
  });

  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  // Sweet spot for Tesseract speed vs accuracy: 1100–1450px wide (~3x faster than 2600px!)
  let scale = 1;
  if (srcW < 1100) scale = Math.min(2, 1100 / Math.max(1, srcW));
  if (srcW * scale > 1450) scale = 1450 / Math.max(1, srcW);

  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  // Fill pure white first so transparent PNGs don't turn black
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const pixelCount = w * h;
  const lum = new Uint8Array(pixelCount);

  let sumLum = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const y = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    lum[p] = y;
    sumLum += y;
  }

  // Auto-invert dark mode screenshots so text is dark on white paper
  const isDark = sumLum / Math.max(1, pixelCount) < 125;
  const hist = new Uint32Array(256);
  for (let p = 0; p < pixelCount; p += 1) {
    const v = isDark ? 255 - lum[p] : lum[p];
    lum[p] = v;
    hist[v] += 1;
  }

  // Percentile contrast stretch (push colored/light cell fills to crisp white)
  const lowTarget = Math.floor(pixelCount * 0.04);
  const highTarget = Math.floor(pixelCount * 0.80);
  let acc = 0;
  let low = 0;
  let high = 255;
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v];
    if (acc >= lowTarget) {
      low = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v];
    if (acc >= highTarget) {
      high = v;
      break;
    }
  }
  if (high <= low + 10) {
    low = 0;
    high = 255;
  }
  const span = high - low;

  for (let p = 0; p < pixelCount; p += 1) {
    const stretched = ((lum[p] - low) * 255) / span;
    const clamped = Math.max(0, Math.min(255, Math.round(stretched)));
    // Softly push light pastel backgrounds straight to white
    lum[p] = clamped > 195 ? 255 : clamped < 85 ? 0 : clamped;
  }

  // Remove long horizontal table border lines (> 55% width dark pixels)
  const hThresh = Math.floor(w * 0.55);
  for (let y = 0; y < h; y += 1) {
    let darkCount = 0;
    const rowOff = y * w;
    for (let x = 0; x < w; x += 1) {
      if (lum[rowOff + x] < 140) darkCount += 1;
    }
    if (darkCount > hThresh) {
      for (let x = 0; x < w; x += 1) lum[rowOff + x] = 255;
    }
  }

  // Remove long vertical table border lines (> 50% height dark pixels)
  const vThresh = Math.floor(h * 0.5);
  for (let x = 0; x < w; x += 1) {
    let darkCount = 0;
    for (let y = 0; y < h; y += 1) {
      if (lum[y * w + x] < 140) darkCount += 1;
    }
    if (darkCount > vThresh) {
      for (let y = 0; y < h; y += 1) lum[y * w + x] = 255;
    }
  }

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const v = lum[p];
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function pickBestResult(a: ParsedTimetableOcr, b: ParsedTimetableOcr): ParsedTimetableOcr {
  if (b.detectedClasses > a.detectedClasses) return b;
  if (b.detectedClasses === a.detectedClasses && b.detectedDays > a.detectedDays) return b;
  return a;
}

let cachedWorkerPromise: Promise<import('tesseract.js').Worker> | null = null;
let cachedProgressCb: ((pct: number, status: string) => void) | null = null;

async function getReusableWorker(
  Tesseract: typeof import('tesseract.js'),
  onProgress?: (pct: number, status: string) => void
) {
  cachedProgressCb = onProgress ?? null;
  if (!cachedWorkerPromise) {
    cachedWorkerPromise = Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
      logger: (m) => {
        if (cachedProgressCb && typeof m.progress === 'number') {
          const pct = Math.round(m.progress * 100);
          const label =
            m.status === 'recognizing text'
              ? `Reading timetable (${pct}%)...`
              : m.status === 'loading language traineddata'
                ? `Loading OCR engine (${pct}%)...`
                : `Preparing OCR engine (${pct}%)...`;
          cachedProgressCb(pct, label);
        }
      },
    }).catch((err) => {
      cachedWorkerPromise = null;
      throw err;
    });
  }
  return cachedWorkerPromise;
}

/**
 * Runs 100% free, private, fast on-device OCR using a cached Tesseract.js worker:
 *  - Optimized 1100–1450px canvas upscaling, dark-mode inversion, contrast stretch & grid removal
 *  - Coordinate-aware TSV grid parsing (both Days-as-Rows & Days-as-Columns)
 *  - Single fast PSM.SINGLE_BLOCK pass (retries SPARSE_TEXT only if 0 classes found)
 */
export async function runOnDeviceTimetableOcr(
  imageDataUrl: string,
  onProgress?: (pct: number, status: string) => void
): Promise<ParsedTimetableOcr & { rawText: string }> {
  onProgress?.(5, 'Enhancing timetable image...');
  const canvas = await preprocessImageForOcr(imageDataUrl);

  const Tesseract = await import('tesseract.js');
  const worker = await getReusableWorker(Tesseract, onProgress);

  try {
    await worker.setParameters({
      tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK,
      preserve_interword_spaces: '1',
      user_defined_dpi: '150',
    });

    // rotateAuto: false skips the slow extra orientation-detection pass!
    const pass1 = await worker.recognize(canvas, { rotateAuto: false }, { text: true, tsv: true });
    let rawText = pass1.data.text ?? '';
    let best = pickBestResult(
      parseOcrWordsToTimetable(parseTsvWords(pass1.data.tsv ?? '')),
      parseOcrTextToPasteLines(rawText)
    );

    // Only run second pass if first pass found ZERO classes
    if (best.detectedClasses === 0) {
      onProgress?.(60, 'Retrying table scan...');
      await worker.setParameters({
        tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT,
      });
      const pass2 = await worker.recognize(canvas, { rotateAuto: false }, { text: true, tsv: true });
      const raw2 = pass2.data.text ?? '';
      const cand2 = pickBestResult(
        parseOcrWordsToTimetable(parseTsvWords(pass2.data.tsv ?? '')),
        parseOcrTextToPasteLines(raw2)
      );
      if (cand2.detectedClasses > best.detectedClasses) {
        best = cand2;
        rawText = raw2 || rawText;
      }
    }

    return { rawText, ...best };
  } catch (err) {
    // Evict cached worker if recognition crashed so next scan starts cleanly
    cachedWorkerPromise = null;
    try {
      await worker.terminate();
    } catch {
      // ignore cleanup error
    }
    throw err;
  } finally {
    cachedProgressCb = null;
  }
}
