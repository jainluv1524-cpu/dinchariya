import crypto from 'node:crypto';

const SCRYPT_KEYLEN = 64;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const SESSION_COOKIE_NAME = 'dc_session';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function hashSessionToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function getSessionExpiry() {
  return Date.now() + SESSION_TTL_MS;
}

export function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

export function buildSessionCookie(rawToken, maxAgeSec = 7 * 24 * 60 * 60) {
  const isCrossOrigin = process.env.COOKIE_SAMESITE === 'none';
  const sameSite = isCrossOrigin ? 'None' : 'Lax';
  const secure = isCrossOrigin || process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(
    rawToken
  )}; HttpOnly; SameSite=${sameSite}; Path=/; Max-Age=${maxAgeSec}${secure}`;
}

export function buildClearSessionCookie() {
  const isCrossOrigin = process.env.COOKIE_SAMESITE === 'none';
  const sameSite = isCrossOrigin ? 'None' : 'Lax';
  const secure = isCrossOrigin || process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=${sameSite}; Path=/; Max-Age=0${secure}`;
}

export function sanitizeEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Sliding-window in-memory rate limiter for auth routes
const rateBuckets = new Map();

export function checkRateLimit(key, maxAttempts = 10, windowMs = 60 * 1000) {
  const now = Date.now();
  const hits = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
  if (hits.length >= maxAttempts) {
    rateBuckets.set(key, hits);
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - hits[0])) / 1000));
    return { allowed: false, retryAfterSec };
  }
  hits.push(now);
  rateBuckets.set(key, hits);
  // Periodic pruning
  if (rateBuckets.size > 2000) {
    for (const [k, arr] of rateBuckets.entries()) {
      const fresh = arr.filter((ts) => now - ts < windowMs);
      if (fresh.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, fresh);
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function resetRateLimits() {
  rateBuckets.clear();
}

export function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

/**
 * CSRF protection for cookie-authenticated mutations:
 * If Origin or Referer is present, ensure its host matches the request Host
 * (or an explicitly allowed CORS origin).
 */
export function isSafeOrigin(req, allowedOrigins = new Set()) {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;

  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const host = req.headers['x-forwarded-host'] || req.headers.host;

  if (!origin && !referer) return true; // Non-browser / same-process CLI clients

  const candidate = origin || referer;
  try {
    const parsed = new URL(candidate);
    if (origin && allowedOrigins.has(origin)) return true;
    if (!host) return true;
    const hostVal = String(host).split(',')[0].trim();
    if (parsed.host === hostVal) return true;
    // Allow loopback dev proxy mismatches (localhost vs 127.0.0.1) outside production
    if (process.env.NODE_ENV !== 'production') {
      const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);
      const reqHostOnly = hostVal.split(':')[0];
      if (loopback.has(parsed.hostname) && loopback.has(reqHostOnly)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export const GOOGLE_OAUTH_SENTINEL = '!google-oauth-only!';

/**
 * Verifies a Google Identity Services ID token (JWT) via Google's tokeninfo endpoint.
 * Checks audience, issuer, email_verified, and expiration strictly on the server.
 */
export async function verifyGoogleIdToken(idToken, expectedClientId) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Google credential token.');
  }
  if (!expectedClientId) {
    const err = new Error('Google Sign-In is not configured on the server.');
    err.status = 503;
    throw err;
  }

  const res = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
  );
  if (!res.ok) {
    const err = new Error('Invalid or expired Google token.');
    err.status = 401;
    throw err;
  }

  const payload = await res.json();
  const validIssuer =
    payload.iss === 'https://accounts.google.com' || payload.iss === 'accounts.google.com';
  const emailVerified =
    payload.email_verified === true || payload.email_verified === 'true';
  const expMs = Number(payload.exp) * 1000;

  if (!validIssuer || payload.aud !== expectedClientId || !emailVerified || !expMs || expMs <= Date.now()) {
    const err = new Error('Google token verification failed.');
    err.status = 401;
    throw err;
  }

  const email = sanitizeEmail(payload.email);
  const sub = String(payload.sub || '').trim();
  const name = String(payload.name || payload.given_name || email.split('@')[0] || 'Student').trim().slice(0, 80);

  if (!email || !sub) {
    const err = new Error('Google token missing required profile fields.');
    err.status = 401;
    throw err;
  }

  return { sub, email, name };
}
