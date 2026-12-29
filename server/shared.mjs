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

export async function sendPasswordResetEmail({ to, resetUrl }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    const err = new Error(
      'Email reset is not configured yet (RESEND_API_KEY / EMAIL_FROM missing). If you use Google Sign-In, sign in with Google instead.'
    );
    err.status = 503;
    throw err;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: 'Reset your DinChariya password',
      html: `
        <div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:2px solid #1d1f21;border-radius:12px;background:#fffef9;">
          <h2 style="margin:0 0 8px;">Reset your DinChariya password</h2>
          <p style="color:#5c6066;font-size:14px;">Click the button below to choose a new password. This link expires in 1 hour.</p>
          <p style="margin:20px 0;">
            <a href="${resetUrl}" style="display:inline-block;padding:10px 18px;background:#f7d84a;border:2px solid #1d1f21;border-radius:8px;color:#1d1f21;font-weight:700;text-decoration:none;">Reset Password</a>
          </p>
          <p style="color:#5c6066;font-size:12px;">If you did not request this, you can safely ignore this email.</p>
        </div>
      `,
    }),
  });

  if (!res.ok) {
    const err = new Error('Could not send reset email. Please try again later.');
    err.status = 502;
    throw err;
  }
}
