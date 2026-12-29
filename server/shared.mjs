export const VALID_STATUSES = new Set(['present', 'absent', 'cancelled']);
export const VALID_COLORS = new Set(['sky', 'peach', 'mint', 'lavender', 'coral', 'highlight']);
export const VALID_SUBJECT_TYPES = new Set(['Lecture', 'Lab', 'Tutorial']);
export const VALID_DAYS = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);

export const TIMETABLE_OCR_PROMPT = `Extract the weekly college class timetable from this image.
Return ONLY valid JSON (no markdown fences) matching this schema:
{
  "slots": [{ "start": "09:00", "end": "10:00" }],
  "schedule": { "Mon": ["SUB1", "SUB2", null], "Tue": [], "Wed": [], "Thu": [], "Fri": [], "Sat": [] }
}
Use short subject codes (max 8 chars, uppercase). Use null for free periods.`;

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
