import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { initDatabase, newId } from './db.mjs';
import {
  VALID_COLORS,
  VALID_DAYS,
  VALID_STATUSES,
  VALID_SUBJECT_TYPES,
  clampTargetPercent,
  clampWeight,
  formatTimeLabel,
  generateShareCode,
  matchPath,
  normalizeShareCode,
  runGeminiTimetableOcr,
  sanitizeReason,
} from './shared.mjs';
import {
  GOOGLE_OAUTH_SENTINEL,
  SESSION_COOKIE_NAME,
  buildClearSessionCookie,
  buildSessionCookie,
  generateSessionToken,
  getClientIp,
  getSessionExpiry,
  hashPassword,
  hashSessionToken,
  isSafeOrigin,
  isValidEmail,
  parseCookies,
  sanitizeEmail,
  verifyGoogleIdToken,
  verifyPassword,
} from './auth.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

function getCorsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    Vary: 'Origin',
  };
}

function tryServeStatic(res, pathname) {
  if (!fs.existsSync(DIST_DIR)) return false;
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  if (!filePath.startsWith(DIST_DIR)) return false;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA fallback for client routes
    if (path.extname(safePath)) return false;
    filePath = path.join(DIST_DIR, 'index.html');
    if (!fs.existsSync(filePath)) return false;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
  });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    Pragma: 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 6 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

export function createAppServer({ dbPath } = {}) {
  const db = initDatabase(dbPath);

function getDbRateLimit(bucketKey, maxAttempts, windowMs) {
    const now = Date.now();
    const row = db
      .prepare('SELECT count, reset_at FROM rate_limits WHERE bucket_key = ?')
      .get(bucketKey);
    if (!row || row.reset_at <= now) {
      db.prepare(
        `INSERT INTO rate_limits (bucket_key, count, reset_at)
         VALUES (?, 1, ?)
         ON CONFLICT(bucket_key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`
      ).run(bucketKey, now + windowMs);
      return { allowed: true, retryAfterSec: 0 };
    }
    if (row.count >= maxAttempts) {
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((row.reset_at - now) / 1000)) };
    }
    db.prepare('UPDATE rate_limits SET count = count + 1 WHERE bucket_key = ?').run(bucketKey);
    return { allowed: true, retryAfterSec: 0 };
  }

  function getSanitizedUser(userId) {
    const u = db
      .prepare(
        `SELECT id, email, password_hash, full_name, roll_number, class_name, branch, semester,
                target_percent, auth_provider, created_at
         FROM users WHERE id = ?`
      )
      .get(userId);
    if (!u) return null;
    const hasPassword = u.password_hash !== GOOGLE_OAUTH_SENTINEL;
    return {
      id: u.id,
      email: u.email,
      fullName: u.full_name,
      rollNumber: u.roll_number,
      className: u.class_name,
      branch: u.branch,
      semester: u.semester,
      targetPercent: u.target_percent,
      authProvider: u.auth_provider || 'password',
      hasPassword,
      needsOnboarding: !u.roll_number || !u.class_name,
      createdAt: u.created_at,
    };
  }

  function getAuthUser(req) {
    const cookies = parseCookies(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];
    if (!rawToken) return null;

    const tokenHash = hashSessionToken(rawToken);
    const session = db
      .prepare('SELECT id, user_id, expires_at FROM sessions WHERE id = ?')
      .get(tokenHash);

    if (!session) return null;
    if (session.expires_at < Date.now()) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(tokenHash);
      return null;
    }

    const user = getSanitizedUser(session.user_id);
    if (!user) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(tokenHash);
      return null;
    }
    return { user, sessionHash: tokenHash };
  }

  function requireAuth(req, res) {
    const auth = getAuthUser(req);
    if (!auth) {
      sendJson(res, 401, { error: 'Authentication required. Please sign in.' });
      return null;
    }
    return auth;
  }

  function buildDashboardPayload(userId) {
    const user = getSanitizedUser(userId);
    if (!user) return null;

    const subjects = db
      .prepare(
        `SELECT id, code, name, type, color,
                present_count AS present, total_count AS total,
                target_override AS targetOverride,
                weight
         FROM subjects WHERE user_id = ? ORDER BY code ASC`
      )
      .all(userId)
      .map((s) => ({
        ...s,
        targetOverride: s.targetOverride ?? undefined,
        weight: clampWeight(s.weight, 1),
      }));

    const timeSlots = db
      .prepare(
        `SELECT id, start_time AS start, end_time AS end, label
         FROM time_slots WHERE user_id = ? ORDER BY start_time ASC`
      )
      .all(userId);

    const timetable = db
      .prepare(
        `SELECT id, day, slot_id AS slotId, subject_id AS subjectId,
                start_time AS start, end_time AS end, label
         FROM timetable_entries WHERE user_id = ?
         ORDER BY start_time ASC`
      )
      .all(userId);

    const logs = db
      .prepare(
        `SELECT id, date, slot_id AS slotId, subject_id AS subjectId,
                status, note, reason, units, timestamp
         FROM attendance_logs WHERE user_id = ?
         ORDER BY timestamp DESC LIMIT 500`
      )
      .all(userId)
      .map((l) => ({
        ...l,
        reason: l.reason ?? undefined,
        units: clampWeight(l.units, 1),
      }));

    const holidays = db
      .prepare(
        `SELECT id, date, label FROM holidays WHERE user_id = ? ORDER BY date ASC`
      )
      .all(userId);

    return {
      user,
      subjects,
      timeSlots,
      timetable,
      logs,
      holidays,
      settings: {
        studentName: user.fullName,
        targetPercent: user.targetPercent,
        notificationsEnabled: false,
        includeSaturdayInTrip: false,
      },
    };
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = (req.method || 'GET').toUpperCase();
    const corsHeaders = getCorsHeaders(req);

    if (method === 'OPTIONS' && pathname.startsWith('/api/')) {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }

    // CSRF protection for state-changing API requests
    if (pathname.startsWith('/api/') && !isSafeOrigin(req, ALLOWED_ORIGINS)) {
      return sendJson(res, 403, { error: 'Forbidden: invalid request origin.' });
    }

    // Wrap sendJson locally via response header attachment when CORS applies
    if (Object.keys(corsHeaders).length > 0) {
      for (const [k, v] of Object.entries(corsHeaders)) res.setHeader(k, v);
    }

    // Serve built frontend static files when not hitting /api/*
    if ((method === 'GET' || method === 'HEAD') && !pathname.startsWith('/api/')) {
      if (tryServeStatic(res, pathname)) return;
    }

    try {
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, service: 'dinchariya-student-api' });
      }

      if (method === 'GET' && pathname === '/api/auth/config') {
        return sendJson(res, 200, {
          googleClientId: process.env.GOOGLE_CLIENT_ID || '',
          aiScanEnabled: Boolean(process.env.GEMINI_API_KEY),
        });
      }

      // Google Sign-In / Sign-Up (verified server-side!)
      if (method === 'POST' && pathname === '/api/auth/google') {
        const gLimit = getDbRateLimit(`google:${getClientIp(req)}`, 15, 60 * 1000);
        if (!gLimit.allowed) {
          return sendJson(
            res,
            429,
            { error: `Too many sign-in attempts. Please wait ${gLimit.retryAfterSec}s.` },
            { 'Retry-After': String(gLimit.retryAfterSec) }
          );
        }

        const clientId = process.env.GOOGLE_CLIENT_ID || '';
        const body = await readJsonBody(req);
        let profile;
        try {
          profile = await verifyGoogleIdToken(body.credential, clientId);
        } catch (err) {
          return sendJson(res, err.status || 401, { error: err.message });
        }

        let userRow = db
          .prepare('SELECT id FROM users WHERE google_sub = ?')
          .get(profile.sub);

        if (!userRow) {
          const byEmail = db
            .prepare('SELECT id, google_sub FROM users WHERE email = ?')
            .get(profile.email);
          if (byEmail) {
            if (byEmail.google_sub && byEmail.google_sub !== profile.sub) {
              return sendJson(res, 409, {
                error: 'This email is already linked to a different Google account.',
              });
            }
            db.prepare('UPDATE users SET google_sub = ? WHERE id = ?').run(
              profile.sub,
              byEmail.id
            );
            userRow = { id: byEmail.id };
          } else {
            const userId = newId('usr-stu');
            db.prepare(
              `INSERT INTO users
                (id, email, password_hash, full_name, roll_number, class_name, branch, semester,
                 target_percent, google_sub, auth_provider, created_at)
               VALUES (?, ?, ?, ?, '', '', '', 1, 75, ?, 'google', ?)`
            ).run(userId, profile.email, GOOGLE_OAUTH_SENTINEL, profile.name, profile.sub, Date.now());
            userRow = { id: userId };
          }
        }

        const rawToken = generateSessionToken();
        db.prepare(
          'INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
        ).run(hashSessionToken(rawToken), userRow.id, getSessionExpiry(), Date.now());

        return sendJson(
          res,
          200,
          { user: getSanitizedUser(userRow.id) },
          { 'Set-Cookie': buildSessionCookie(rawToken) }
        );
      }

      // ================================================================
      // AUTH ENDPOINTS
      // ================================================================
      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const email = sanitizeEmail(body.email);
        const password = String(body.password ?? '');

        const ipLimit = getDbRateLimit(`login:${getClientIp(req)}:${email}`, 12, 60 * 1000);
        if (!ipLimit.allowed) {
          return sendJson(
            res,
            429,
            { error: `Too many login attempts. Please wait ${ipLimit.retryAfterSec}s and try again.` },
            { 'Retry-After': String(ipLimit.retryAfterSec) }
          );
        }

        if (!email || !password) {
          return sendJson(res, 400, { error: 'Email and password are required.' });
        }

        const userRow = db
          .prepare('SELECT id, password_hash FROM users WHERE email = ?')
          .get(email);

        if (!userRow || !verifyPassword(password, userRow.password_hash)) {
          return sendJson(res, 401, { error: 'Invalid email or password.' });
        }

        const rawToken = generateSessionToken();
        db.prepare(
          'INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
        ).run(hashSessionToken(rawToken), userRow.id, getSessionExpiry(), Date.now());

        return sendJson(
          res,
          200,
          { user: getSanitizedUser(userRow.id) },
          { 'Set-Cookie': buildSessionCookie(rawToken) }
        );
      }

      if (method === 'POST' && pathname === '/api/auth/register') {
        const regLimit = getDbRateLimit(`register:${getClientIp(req)}`, 10, 60 * 1000);
        if (!regLimit.allowed) {
          return sendJson(
            res,
            429,
            { error: `Too many signup attempts. Please wait ${regLimit.retryAfterSec}s.` },
            { 'Retry-After': String(regLimit.retryAfterSec) }
          );
        }

        const body = await readJsonBody(req);
        const fullName = String(body.fullName ?? '').trim();
        const email = sanitizeEmail(body.email);
        const password = String(body.password ?? '');
        const rollNumber = String(body.rollNumber ?? '').trim().toUpperCase();
        const className = String(body.className ?? '').trim();
        const branch = String(body.branch ?? '').trim().toUpperCase();
        const semester = Math.min(12, Math.max(1, Number(body.semester) || 1));

        if (!fullName || !email || !password || !rollNumber || !className) {
          return sendJson(res, 400, {
            error: 'Full name, email, password, roll number, and class name are required.',
          });
        }
        if (!isValidEmail(email)) {
          return sendJson(res, 400, { error: 'Please enter a valid email address.' });
        }
        if (password.length < 8) {
          return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
        }
        if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
          return sendJson(res, 409, { error: 'An account with this email already exists.' });
        }

        const userId = newId('usr-stu');
        db.exec('BEGIN');
        try {
          db.prepare(
            `INSERT INTO users
              (id, email, password_hash, full_name, roll_number, class_name, branch, semester, target_percent, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 75, ?)`
          ).run(
            userId,
            email,
            hashPassword(password),
            fullName,
            rollNumber,
            className.slice(0, 40),
            branch.slice(0, 20),
            semester,
            Date.now()
          );
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }

        const rawToken = generateSessionToken();
        db.prepare(
          'INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
        ).run(hashSessionToken(rawToken), userId, getSessionExpiry(), Date.now());

        return sendJson(
          res,
          201,
          { user: getSanitizedUser(userId) },
          { 'Set-Cookie': buildSessionCookie(rawToken) }
        );
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        const cookies = parseCookies(req.headers.cookie);
        const rawToken = cookies[SESSION_COOKIE_NAME];
        if (rawToken) {
          db.prepare('DELETE FROM sessions WHERE id = ?').run(hashSessionToken(rawToken));
        }
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie() });
      }

      if (method === 'GET' && pathname === '/api/auth/me') {
        const auth = requireAuth(req, res);
        if (!auth) return;
        return sendJson(res, 200, { user: auth.user });
      }

      // Explicit anti-IDOR route for student-id URL tampering
      const studentAttMatch = matchPath('/api/students/:studentId/attendance', pathname);
      if (method === 'GET' && studentAttMatch) {
        const auth = requireAuth(req, res);
        if (!auth) return;
        if (studentAttMatch.studentId !== auth.user.id) {
          return sendJson(res, 403, {
            error: 'Forbidden: you can only view your own private attendance records.',
          });
        }
        return sendJson(res, 200, buildDashboardPayload(auth.user.id));
      }

      // ================================================================
      // STUDENT PRIVATE SELF-SERVICE ENDPOINTS (ALL SCOPED TO auth.user.id)
      // ================================================================
      const sharedPreviewMatch = matchPath('/api/shared-timetable/:code', pathname);
      if (sharedPreviewMatch && method === 'GET') {
        const auth = requireAuth(req, res);
        if (!auth) return;
        const code = normalizeShareCode(sharedPreviewMatch.code);
        if (code.length < 4) {
          return sendJson(res, 400, { error: 'Enter a valid section share code.' });
        }
        const row = db
          .prepare(
            'SELECT code, title, payload_json, join_count, updated_at FROM shared_timetables WHERE code = ?'
          )
          .get(code);
        if (!row) {
          return sendJson(res, 404, { error: 'No section timetable found with that code.' });
        }
        const payload = JSON.parse(row.payload_json);
        return sendJson(res, 200, {
          preview: {
            code: row.code,
            title: row.title,
            joinCount: row.join_count,
            updatedAt: row.updated_at,
            subjectCount: payload.subjects.length,
            classCount: payload.timetable.length,
            subjects: payload.subjects,
            timetable: payload.timetable,
          },
        });
      }

      if (pathname.startsWith('/api/me')) {
        const auth = requireAuth(req, res);
        if (!auth) return;
        const userId = auth.user.id;

        if (method === 'GET' && pathname === '/api/me/dashboard') {
          const qsStudentId = url.searchParams.get('studentId') || url.searchParams.get('userId');
          if (qsStudentId && qsStudentId !== userId) {
            return sendJson(res, 403, {
              error: 'Forbidden: you cannot access another student\'s attendance.',
            });
          }
          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        if (method === 'PATCH' && pathname === '/api/me/settings') {
          const body = await readJsonBody(req);
          const current = getSanitizedUser(userId);
          const fullName =
            typeof body.fullName === 'string' && body.fullName.trim()
              ? body.fullName.trim().slice(0, 80)
              : current.fullName;
          const rollNumber =
            typeof body.rollNumber === 'string' && body.rollNumber.trim()
              ? body.rollNumber.trim().toUpperCase().slice(0, 30)
              : current.rollNumber;
          const className =
            typeof body.className === 'string' && body.className.trim()
              ? body.className.trim().slice(0, 40)
              : current.className;
          const branch =
            typeof body.branch === 'string'
              ? body.branch.trim().toUpperCase().slice(0, 20)
              : current.branch;
          const semester =
            body.semester !== undefined
              ? Math.min(12, Math.max(1, Number(body.semester) || current.semester))
              : current.semester;
          const targetPercent =
            body.targetPercent !== undefined
              ? clampTargetPercent(body.targetPercent, current.targetPercent)
              : current.targetPercent;

          db.prepare(
            `UPDATE users
             SET full_name = ?, roll_number = ?, class_name = ?, branch = ?, semester = ?, target_percent = ?
             WHERE id = ?`
          ).run(fullName, rollNumber, className, branch, semester, targetPercent, userId);

          return sendJson(res, 200, { user: getSanitizedUser(userId) });
        }

        // SUBJECTS CRUD (strictly owned by userId)
        if (method === 'POST' && pathname === '/api/me/subjects') {
          const body = await readJsonBody(req);
          const code = String(body.code ?? '').trim().toUpperCase().slice(0, 8);
          const name = String(body.name ?? code).trim().slice(0, 80);
          const type = VALID_SUBJECT_TYPES.has(body.type) ? body.type : 'Lecture';
          const color = VALID_COLORS.has(body.color) ? body.color : 'sky';
          const present = Math.max(0, Math.floor(Number(body.present) || 0));
          const total = Math.max(present, Math.floor(Number(body.total) || 0));
          const targetOverride =
            body.targetOverride !== undefined && body.targetOverride !== null && body.targetOverride !== ''
              ? Math.min(99, Math.max(1, Math.round(Number(body.targetOverride))))
              : null;

          const weight = clampWeight(body.weight, 1);

          if (!code) return sendJson(res, 400, { error: 'Subject code is required.' });

          const id = newId('sub');
          db.prepare(
            `INSERT INTO subjects (id, user_id, code, name, type, color, present_count, total_count, target_override, weight)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(id, userId, code, name || code, type, color, present, total, targetOverride, weight);

          return sendJson(res, 201, {
            subject: {
              id,
              code,
              name: name || code,
              type,
              color,
              present,
              total,
              targetOverride: targetOverride ?? undefined,
              weight,
            },
          });
        }

        const subMatch = matchPath('/api/me/subjects/:subjectId', pathname);
        if (subMatch && method === 'PATCH') {
          const existing = db
            .prepare('SELECT * FROM subjects WHERE id = ? AND user_id = ?')
            .get(subMatch.subjectId, userId);
          if (!existing) {
            return sendJson(res, 404, { error: 'Subject not found in your account.' });
          }
          const body = await readJsonBody(req);
          const code =
            typeof body.code === 'string' && body.code.trim()
              ? body.code.trim().toUpperCase().slice(0, 8)
              : existing.code;
          const name =
            typeof body.name === 'string' && body.name.trim()
              ? body.name.trim().slice(0, 80)
              : existing.name;
          const type = VALID_SUBJECT_TYPES.has(body.type) ? body.type : existing.type;
          const color = VALID_COLORS.has(body.color) ? body.color : existing.color;
          const present =
            body.present !== undefined ? Math.max(0, Math.floor(Number(body.present) || 0)) : existing.present_count;
          const total =
            body.total !== undefined
              ? Math.max(present, Math.floor(Number(body.total) || 0))
              : Math.max(present, existing.total_count);
          const targetOverride =
            body.targetOverride === undefined
              ? existing.target_override
              : body.targetOverride === null || body.targetOverride === ''
                ? null
                : Math.min(99, Math.max(1, Math.round(Number(body.targetOverride))));

          const weight = body.weight !== undefined ? clampWeight(body.weight, 1) : clampWeight(existing.weight, 1);

          db.prepare(
            `UPDATE subjects
             SET code = ?, name = ?, type = ?, color = ?, present_count = ?, total_count = ?, target_override = ?, weight = ?
             WHERE id = ? AND user_id = ?`
          ).run(code, name, type, color, present, total, targetOverride, weight, subMatch.subjectId, userId);

          return sendJson(res, 200, {
            subject: {
              id: subMatch.subjectId,
              code,
              name,
              type,
              color,
              present,
              total,
              targetOverride: targetOverride ?? undefined,
              weight,
            },
          });
        }

        if (subMatch && method === 'DELETE') {
          const info = db
            .prepare('DELETE FROM subjects WHERE id = ? AND user_id = ?')
            .run(subMatch.subjectId, userId);
          if (info.changes === 0) {
            return sendJson(res, 404, { error: 'Subject not found in your account.' });
          }
          return sendJson(res, 200, { ok: true });
        }

        // ATTENDANCE LOGGING (strictly own subjects)
        if (method === 'POST' && pathname === '/api/me/attendance') {
          const body = await readJsonBody(req);
          const subjectId = String(body.subjectId ?? '');
          const slotId = String(body.slotId ?? '');
          const date = String(body.date ?? '');
          const status = String(body.status ?? '');

          if (!subjectId || !slotId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !VALID_STATUSES.has(status)) {
            return sendJson(res, 400, { error: 'Valid subjectId, slotId, date, and status are required.' });
          }

          const subject = db
            .prepare('SELECT id, present_count, total_count, weight FROM subjects WHERE id = ? AND user_id = ?')
            .get(subjectId, userId);
          if (!subject) {
            return sendJson(res, 403, { error: 'Forbidden: subject does not belong to your account.' });
          }

          const units = clampWeight(subject.weight, 1);
          const reason = status === 'absent' ? sanitizeReason(body.reason) : null;

          const existing = slotId.startsWith('extra-')
            ? null
            : db
                .prepare('SELECT * FROM attendance_logs WHERE user_id = ? AND date = ? AND slot_id = ?')
                .get(userId, date, slotId);

          const logId = newId('log');
          db.exec('BEGIN');
          try {
            if (existing) {
              const prevUnits = clampWeight(existing.units, 1);
              if (existing.status === 'present') {
                db.prepare(
                  'UPDATE subjects SET present_count = MAX(0, present_count - ?), total_count = MAX(0, total_count - ?) WHERE id = ? AND user_id = ?'
                ).run(prevUnits, prevUnits, existing.subject_id, userId);
              } else if (existing.status === 'absent') {
                db.prepare(
                  'UPDATE subjects SET total_count = MAX(0, total_count - ?) WHERE id = ? AND user_id = ?'
                ).run(prevUnits, existing.subject_id, userId);
              }
              db.prepare('DELETE FROM attendance_logs WHERE id = ? AND user_id = ?').run(existing.id, userId);
            }

            if (status === 'present') {
              db.prepare(
                'UPDATE subjects SET present_count = present_count + ?, total_count = total_count + ? WHERE id = ? AND user_id = ?'
              ).run(units, units, subjectId, userId);
            } else if (status === 'absent') {
              db.prepare(
                'UPDATE subjects SET total_count = total_count + ? WHERE id = ? AND user_id = ?'
              ).run(units, subjectId, userId);
            }

            db.prepare(
              'INSERT INTO attendance_logs (id, user_id, subject_id, date, slot_id, status, note, reason, units, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).run(logId, userId, subjectId, date, slotId, status, body.note ? String(body.note).slice(0, 120) : null, reason, units, Date.now());

            db.exec('COMMIT');
          } catch (err) {
            db.exec('ROLLBACK');
            throw err;
          }

          return sendJson(res, 200, { ...buildDashboardPayload(userId), logId });
        }

        // BULK MARK ALL CLASSES FOR A DATE (atomic + IDOR-safe)
        if (method === 'POST' && pathname === '/api/me/attendance/bulk') {
          const body = await readJsonBody(req);
          const date = String(body.date ?? '');
          const status = String(body.status ?? '');
          const entries = Array.isArray(body.entries) ? body.entries : [];

          if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !VALID_STATUSES.has(status) || entries.length === 0 || entries.length > 30) {
            return sendJson(res, 400, { error: 'Valid date, status, and 1-30 class entries are required.' });
          }

          const cleanEntries = [];
          const seenSlots = new Set();
          for (const raw of entries) {
            const subjectId = String(raw?.subjectId ?? '');
            const slotId = String(raw?.slotId ?? '');
            if (!subjectId || !slotId || seenSlots.has(slotId)) continue;
            seenSlots.add(slotId);
            const subRow = db.prepare('SELECT id, weight FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId);
            if (!subRow) {
              return sendJson(res, 403, { error: 'Forbidden: subject does not belong to your account.' });
            }
            cleanEntries.push({ subjectId, slotId, units: clampWeight(subRow.weight, 1) });
          }
          if (cleanEntries.length === 0) {
            return sendJson(res, 400, { error: 'No valid class entries provided.' });
          }

          const now = Date.now();
          db.exec('BEGIN');
          try {
            for (const { subjectId, slotId, units } of cleanEntries) {
              const existing = db
                .prepare('SELECT * FROM attendance_logs WHERE user_id = ? AND date = ? AND slot_id = ?')
                .get(userId, date, slotId);
              if (existing) {
                const prevUnits = clampWeight(existing.units, 1);
                if (existing.status === 'present') {
                  db.prepare(
                    'UPDATE subjects SET present_count = MAX(0, present_count - ?), total_count = MAX(0, total_count - ?) WHERE id = ? AND user_id = ?'
                  ).run(prevUnits, prevUnits, existing.subject_id, userId);
                } else if (existing.status === 'absent') {
                  db.prepare(
                    'UPDATE subjects SET total_count = MAX(0, total_count - ?) WHERE id = ? AND user_id = ?'
                  ).run(prevUnits, existing.subject_id, userId);
                }
                db.prepare('DELETE FROM attendance_logs WHERE id = ? AND user_id = ?').run(existing.id, userId);
              }

              if (status === 'present') {
                db.prepare(
                  'UPDATE subjects SET present_count = present_count + ?, total_count = total_count + ? WHERE id = ? AND user_id = ?'
                ).run(units, units, subjectId, userId);
              } else if (status === 'absent') {
                db.prepare(
                  'UPDATE subjects SET total_count = total_count + ? WHERE id = ? AND user_id = ?'
                ).run(units, subjectId, userId);
              }

              db.prepare(
                'INSERT INTO attendance_logs (id, user_id, subject_id, date, slot_id, status, note, reason, units, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
              ).run(newId('log'), userId, subjectId, date, slotId, status, null, null, units, now);
            }
            db.exec('COMMIT');
          } catch (err) {
            db.exec('ROLLBACK');
            throw err;
          }

          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        // CLEAR ALL ATTENDANCE MARKS FOR A DATE (atomic + IDOR-safe)
        if (method === 'POST' && pathname === '/api/me/attendance/clear-day') {
          const body = await readJsonBody(req);
          const date = String(body.date ?? '');
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return sendJson(res, 400, { error: 'Valid date (YYYY-MM-DD) is required.' });
          }
          const slotFilter = Array.isArray(body.slotIds) && body.slotIds.length > 0
            ? new Set(body.slotIds.map((s) => String(s)))
            : null;

          const dayLogs = db
            .prepare('SELECT * FROM attendance_logs WHERE user_id = ? AND date = ?')
            .all(userId, date)
            .filter((l) => !slotFilter || slotFilter.has(l.slot_id));

          if (dayLogs.length > 0) {
            db.exec('BEGIN');
            try {
              for (const existing of dayLogs) {
                const prevUnits = clampWeight(existing.units, 1);
                if (existing.status === 'present') {
                  db.prepare(
                    'UPDATE subjects SET present_count = MAX(0, present_count - ?), total_count = MAX(0, total_count - ?) WHERE id = ? AND user_id = ?'
                  ).run(prevUnits, prevUnits, existing.subject_id, userId);
                } else if (existing.status === 'absent') {
                  db.prepare(
                    'UPDATE subjects SET total_count = MAX(0, total_count - ?) WHERE id = ? AND user_id = ?'
                  ).run(prevUnits, existing.subject_id, userId);
                }
                db.prepare('DELETE FROM attendance_logs WHERE id = ? AND user_id = ?').run(existing.id, userId);
              }
              db.exec('COMMIT');
            } catch (err) {
              db.exec('ROLLBACK');
              throw err;
            }
          }

          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        const logMatch = matchPath('/api/me/attendance/:logId', pathname);
        if (logMatch && method === 'DELETE') {
          const existing = db
            .prepare('SELECT * FROM attendance_logs WHERE id = ? AND user_id = ?')
            .get(logMatch.logId, userId);
          if (!existing) {
            return sendJson(res, 404, { error: 'Attendance log not found in your account.' });
          }

          db.exec('BEGIN');
          try {
            const prevUnits = clampWeight(existing.units, 1);
            if (existing.status === 'present') {
              db.prepare(
                'UPDATE subjects SET present_count = MAX(0, present_count - ?), total_count = MAX(0, total_count - ?) WHERE id = ? AND user_id = ?'
              ).run(prevUnits, prevUnits, existing.subject_id, userId);
            } else if (existing.status === 'absent') {
              db.prepare(
                'UPDATE subjects SET total_count = MAX(0, total_count - ?) WHERE id = ? AND user_id = ?'
              ).run(prevUnits, existing.subject_id, userId);
            }
            db.prepare('DELETE FROM attendance_logs WHERE id = ? AND user_id = ?').run(existing.id, userId);
            db.exec('COMMIT');
          } catch (err) {
            db.exec('ROLLBACK');
            throw err;
          }
          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        // DAY-WISE TIMETABLE CRUD (independent classes & timings per day!)
        if (method === 'POST' && pathname === '/api/me/timetable/day-class') {
          const body = await readJsonBody(req);
          const day = String(body.day ?? '');
          const subjectId = String(body.subjectId ?? '');
          const start = String(body.start ?? '').trim();
          const end = String(body.end ?? '').trim();

          if (!VALID_DAYS.has(day) || !subjectId || !start || !end) {
            return sendJson(res, 400, { error: 'Valid day, subjectId, start, and end time are required.' });
          }
          if (!db.prepare('SELECT 1 FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId)) {
            return sendJson(res, 403, { error: 'Forbidden: subject does not belong to your account.' });
          }

          const entryId = newId('tt');
          const slotId = newId('slot');
          db.prepare(
            `INSERT INTO timetable_entries (id, user_id, day, slot_id, subject_id, start_time, end_time, label)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(entryId, userId, day, slotId, subjectId, start, end, formatTimeLabel(start));

          return sendJson(res, 201, buildDashboardPayload(userId));
        }

        const dayClassMatch = matchPath('/api/me/timetable/day-class/:entryId', pathname);
        if (dayClassMatch && method === 'PATCH') {
          const existing = db
            .prepare('SELECT * FROM timetable_entries WHERE id = ? AND user_id = ?')
            .get(dayClassMatch.entryId, userId);
          if (!existing) {
            return sendJson(res, 404, { error: 'Timetable class not found in your account.' });
          }

          const body = await readJsonBody(req);
          const day = body.day && VALID_DAYS.has(body.day) ? String(body.day) : existing.day;
          const subjectId = body.subjectId ? String(body.subjectId) : existing.subject_id;
          const start = typeof body.start === 'string' && body.start.trim() ? body.start.trim() : existing.start_time;
          const end = typeof body.end === 'string' && body.end.trim() ? body.end.trim() : existing.end_time;

          if (!db.prepare('SELECT 1 FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId)) {
            return sendJson(res, 403, { error: 'Forbidden: subject does not belong to your account.' });
          }

          db.prepare(
            `UPDATE timetable_entries
             SET day = ?, subject_id = ?, start_time = ?, end_time = ?, label = ?
             WHERE id = ? AND user_id = ?`
          ).run(day, subjectId, start, end, formatTimeLabel(start), dayClassMatch.entryId, userId);

          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        if (dayClassMatch && method === 'DELETE') {
          const info = db
            .prepare('DELETE FROM timetable_entries WHERE id = ? AND user_id = ?')
            .run(dayClassMatch.entryId, userId);
          if (info.changes === 0) {
            return sendJson(res, 404, { error: 'Timetable class not found in your account.' });
          }
          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        if (method === 'POST' && pathname === '/api/me/timetable/copy-day') {
          const body = await readJsonBody(req);
          const sourceDay = String(body.sourceDay ?? '');
          const targetDays = Array.isArray(body.targetDays) ? body.targetDays.filter((d) => VALID_DAYS.has(d) && d !== sourceDay) : [];
          const replace = body.replace !== false;

          if (!VALID_DAYS.has(sourceDay) || targetDays.length === 0) {
            return sendJson(res, 400, { error: 'Valid sourceDay and targetDays are required.' });
          }

          const srcRows = db
            .prepare('SELECT subject_id, start_time, end_time, label FROM timetable_entries WHERE user_id = ? AND day = ? ORDER BY start_time ASC')
            .all(userId, sourceDay);

          db.exec('BEGIN');
          try {
            const ins = db.prepare(
              `INSERT INTO timetable_entries (id, user_id, day, slot_id, subject_id, start_time, end_time, label)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            );
            for (const td of targetDays) {
              if (replace) {
                db.prepare('DELETE FROM timetable_entries WHERE user_id = ? AND day = ?').run(userId, td);
              }
              for (const row of srcRows) {
                ins.run(newId('tt'), userId, td, newId('slot'), row.subject_id, row.start_time, row.end_time, row.label);
              }
            }
            db.exec('COMMIT');
          } catch (err) {
            db.exec('ROLLBACK');
            throw err;
          }

          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        // TIMETABLE CRUD (strictly own slots & subjects)
        if (method === 'PUT' && pathname === '/api/me/timetable/cell') {
          const body = await readJsonBody(req);
          const day = String(body.day ?? '');
          const slotId = String(body.slotId ?? '');
          const subjectId = body.subjectId ? String(body.subjectId) : null;

          if (!VALID_DAYS.has(day) || !slotId) {
            return sendJson(res, 400, { error: 'Valid day and slotId are required.' });
          }
          if (!db.prepare('SELECT 1 FROM time_slots WHERE id = ? AND user_id = ?').get(slotId, userId)) {
            return sendJson(res, 404, { error: 'Time slot not found in your account.' });
          }

          db.prepare('DELETE FROM timetable_entries WHERE user_id = ? AND day = ? AND slot_id = ?').run(
            userId,
            day,
            slotId
          );

          if (subjectId) {
            if (!db.prepare('SELECT 1 FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId)) {
              return sendJson(res, 403, { error: 'Forbidden: subject does not belong to your account.' });
            }
            db.prepare(
              'INSERT INTO timetable_entries (id, user_id, day, slot_id, subject_id) VALUES (?, ?, ?, ?, ?)'
            ).run(newId('tt'), userId, day, slotId, subjectId);
          }

          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        if (method === 'POST' && pathname === '/api/me/timetable/slots') {
          const body = await readJsonBody(req);
          const start = String(body.start ?? '').trim();
          const end = String(body.end ?? '').trim();
          if (!start || !end) return sendJson(res, 400, { error: 'start and end times are required.' });

          const id = newId('slot');
          db.prepare(
            'INSERT INTO time_slots (id, user_id, start_time, end_time, label) VALUES (?, ?, ?, ?, ?)'
          ).run(id, userId, start, end, formatTimeLabel(start));

          return sendJson(res, 201, buildDashboardPayload(userId));
        }

        if (method === 'POST' && pathname === '/api/me/timetable/slots/batch') {
          const body = await readJsonBody(req);
          const slots = Array.isArray(body.slots) ? body.slots : [];
          const replaceExisting = Boolean(body.replaceExisting);

          if (slots.length === 0 || slots.length > 20) {
            return sendJson(res, 400, { error: 'Provide between 1 and 20 time slots.' });
          }

          db.exec('BEGIN');
          try {
            if (replaceExisting) {
              db.prepare('DELETE FROM timetable_entries WHERE user_id = ?').run(userId);
              db.prepare('DELETE FROM time_slots WHERE user_id = ?').run(userId);
            }
            const ins = db.prepare(
              'INSERT INTO time_slots (id, user_id, start_time, end_time, label) VALUES (?, ?, ?, ?, ?)'
            );
            for (const sl of slots) {
              const start = String(sl.start ?? '').trim();
              const end = String(sl.end ?? '').trim();
              if (!start || !end) continue;
              ins.run(newId('slot'), userId, start, end, formatTimeLabel(start));
            }
            db.exec('COMMIT');
          } catch (err) {
            db.exec('ROLLBACK');
            throw err;
          }
          return sendJson(res, 201, buildDashboardPayload(userId));
        }

        const slotMatch = matchPath('/api/me/timetable/slots/:slotId', pathname);
        if (slotMatch && method === 'DELETE') {
          const info = db
            .prepare('DELETE FROM time_slots WHERE id = ? AND user_id = ?')
            .run(slotMatch.slotId, userId);
          if (info.changes === 0) {
            return sendJson(res, 404, { error: 'Time slot not found in your account.' });
          }
          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        if (method === 'POST' && pathname === '/api/me/timetable/bulk') {
          const body = await readJsonBody(req);
          const incomingSubjects = Array.isArray(body.subjects) ? body.subjects : [];
          const incomingSlots = Array.isArray(body.timeSlots) ? body.timeSlots : [];
          const incomingTT = Array.isArray(body.timetable) ? body.timetable : [];

          db.exec('BEGIN');
          try {
            const existingSubs = db
              .prepare('SELECT id, code FROM subjects WHERE user_id = ?')
              .all(userId);
            const subByClientId = new Map();
            const subByCode = new Map(existingSubs.map((s) => [s.code.toUpperCase(), s.id]));

            for (const s of incomingSubjects) {
              const code = String(s.code ?? '').trim().toUpperCase().slice(0, 8);
              if (!code) continue;
              let realId = subByCode.get(code);
              if (!realId) {
                realId = newId('sub');
                db.prepare(
                  `INSERT INTO subjects (id, user_id, code, name, type, color, present_count, total_count, target_override)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, null)`
                ).run(
                  realId,
                  userId,
                  code,
                  String(s.name ?? code).slice(0, 80),
                  VALID_SUBJECT_TYPES.has(s.type) ? s.type : 'Lecture',
                  VALID_COLORS.has(s.color) ? s.color : 'sky',
                  Math.max(0, Math.floor(Number(s.present) || 0)),
                  Math.max(0, Math.floor(Number(s.total) || 0))
                );
                subByCode.set(code, realId);
              }
              subByClientId.set(s.id, realId);
            }

            db.prepare('DELETE FROM timetable_entries WHERE user_id = ?').run(userId);
            db.prepare('DELETE FROM time_slots WHERE user_id = ?').run(userId);

            const slotIdMap = new Map();
            for (const sl of incomingSlots) {
              const realSlotId = newId('slot');
              const start = String(sl.start ?? '09:00');
              const end = String(sl.end ?? '10:00');
              db.prepare(
                'INSERT INTO time_slots (id, user_id, start_time, end_time, label) VALUES (?, ?, ?, ?, ?)'
              ).run(realSlotId, userId, start, end, sl.label || formatTimeLabel(start));
              slotIdMap.set(sl.id, realSlotId);
            }

            const slotMap = new Map();
            for (const entry of incomingTT) {
              if (!VALID_DAYS.has(entry.day)) continue;
              const realSlotId = slotIdMap.get(entry.slotId);
              const realSubId = subByClientId.get(entry.subjectId);
              if (!realSlotId || !realSubId) continue;
              const slRow = slotMap.get(entry.slotId) || incomingSlots.find((sl) => sl.id === entry.slotId);
              const start = String(entry.start ?? slRow?.start ?? '09:00');
              const end = String(entry.end ?? slRow?.end ?? '10:00');
              const label = String(entry.label ?? slRow?.label ?? formatTimeLabel(start));
              db.prepare(
                `INSERT INTO timetable_entries (id, user_id, day, slot_id, subject_id, start_time, end_time, label)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
              ).run(newId('tt'), userId, entry.day, realSlotId, realSubId, start, end, label);
            }
            db.exec('COMMIT');
          } catch (err) {
            db.exec('ROLLBACK');
            throw err;
          }

          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        // HOLIDAYS CRUD
        if (method === 'POST' && pathname === '/api/me/holidays') {
          const body = await readJsonBody(req);
          const date = String(body.date ?? '').trim();
          const label = String(body.label ?? 'Holiday').trim().slice(0, 60) || 'Holiday';
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return sendJson(res, 400, { error: 'Valid date (YYYY-MM-DD) is required.' });
          }
          db.prepare(
            `INSERT INTO holidays (id, user_id, date, label)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(user_id, date) DO UPDATE SET label = excluded.label`
          ).run(newId('hol'), userId, date, label);
          return sendJson(res, 201, buildDashboardPayload(userId));
        }

        const holidayMatch = matchPath('/api/me/holidays/:holidayId', pathname);
        if (holidayMatch && method === 'DELETE') {
          const info = db
            .prepare('DELETE FROM holidays WHERE id = ? AND user_id = ?')
            .run(holidayMatch.holidayId, userId);
          if (info.changes === 0) {
            return sendJson(res, 404, { error: 'Holiday not found in your account.' });
          }
          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        // CHANGE PASSWORD (verifies current password & revokes other sessions)
        if (method === 'POST' && pathname === '/api/me/change-password') {
          const body = await readJsonBody(req);
          const currentPassword = String(body.currentPassword ?? '');
          const newPassword = String(body.newPassword ?? '');
          if (!currentPassword || newPassword.length < 8) {
            return sendJson(res, 400, {
              error: 'Current password and a new password (min 8 characters) are required.',
            });
          }
          const userRow = db
            .prepare('SELECT password_hash FROM users WHERE id = ?')
            .get(userId);
          if (!userRow || !verifyPassword(currentPassword, userRow.password_hash)) {
            return sendJson(res, 401, { error: 'Current password is incorrect.' });
          }
          db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
            hashPassword(newPassword),
            userId
          );
          db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(
            userId,
            auth.sessionHash
          );
          return sendJson(res, 200, { ok: true });
        }

        // DELETE ACCOUNT (requires password confirmation, cascades all records)
        if (method === 'DELETE' && pathname === '/api/me/account') {
          const body = await readJsonBody(req);
          const password = String(body.password ?? '');
          const userRow = db
            .prepare('SELECT password_hash FROM users WHERE id = ?')
            .get(userId);
          if (!userRow) return sendJson(res, 404, { error: 'User not found.' });
          if (userRow.password_hash === GOOGLE_OAUTH_SENTINEL) {
            if (String(body.confirmText ?? '').trim().toUpperCase() !== 'DELETE') {
              return sendJson(res, 400, { error: 'Type DELETE to confirm account deletion.' });
            }
          } else if (!verifyPassword(password, userRow.password_hash)) {
            return sendJson(res, 401, { error: 'Password is incorrect. Account was not deleted.' });
          }
          db.prepare('DELETE FROM users WHERE id = ?').run(userId);
          return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie() });
        }

        // SERVER-SIDE OPTIONAL OCR (uses server GEMINI_API_KEY env var if configured)
        if (method === 'POST' && pathname === '/api/me/scan-timetable') {
          const serverKey = process.env.GEMINI_API_KEY;
          if (!serverKey) {
            return sendJson(res, 503, {
              error: 'Server OCR key not configured. Add your own optional Gemini API key in Settings.',
            });
          }
          const body = await readJsonBody(req);
          const base64 = String(body.base64 ?? '');
          const mimeType = String(body.mimeType ?? 'image/jpeg');
          if (!base64) return sendJson(res, 400, { error: 'Image data is required.' });

          const parsed = await runGeminiTimetableOcr({ apiKey: serverKey, base64, mimeType });
          return sendJson(res, 200, parsed);
        }

        // SHARED SECTION TIMETABLE (strictly metadata only — zero attendance/profile leakage!)
        if (method === 'GET' && pathname === '/api/me/shared-timetable') {
          const row = db
            .prepare(
              'SELECT code, title, join_count, updated_at, payload_json FROM shared_timetables WHERE owner_user_id = ?'
            )
            .get(userId);
          if (!row) return sendJson(res, 200, { shared: null });
          let subjectCount = 0;
          let classCount = 0;
          try {
            const p = JSON.parse(row.payload_json);
            subjectCount = Array.isArray(p.subjects) ? p.subjects.length : 0;
            classCount = Array.isArray(p.timetable) ? p.timetable.length : 0;
          } catch {
            // ignore
          }
          return sendJson(res, 200, {
            shared: {
              code: row.code,
              title: row.title,
              joinCount: row.join_count,
              subjectCount,
              classCount,
              updatedAt: row.updated_at,
            },
          });
        }

        if (method === 'POST' && pathname === '/api/me/shared-timetable') {
          const shareLimit = getDbRateLimit(`share:${userId}`, 15, 60 * 1000);
          if (!shareLimit.allowed) {
            return sendJson(
              res,
              429,
              { error: `Too many requests. Wait ${shareLimit.retryAfterSec}s.` },
              { 'Retry-After': String(shareLimit.retryAfterSec) }
            );
          }

          const body = await readJsonBody(req);
          const subs = db
            .prepare('SELECT id, code, name, type, color FROM subjects WHERE user_id = ? ORDER BY code ASC')
            .all(userId);
          const tts = db
            .prepare(
              `SELECT te.day, te.start_time, te.end_time, te.label, ts.start_time AS slot_start, ts.end_time AS slot_end, s.code AS subject_code
               FROM timetable_entries te
               JOIN subjects s ON s.id = te.subject_id AND s.user_id = te.user_id
               LEFT JOIN time_slots ts ON ts.id = te.slot_id AND ts.user_id = te.user_id
               WHERE te.user_id = ?`
            )
            .all(userId);

          if (subs.length === 0 || tts.length === 0) {
            return sendJson(res, 400, {
              error: 'Add at least one subject and one timetable class before sharing your section.',
            });
          }

          const userRow = db
            .prepare('SELECT class_name, branch, semester FROM users WHERE id = ?')
            .get(userId);
          const defaultTitle = [
            userRow?.class_name || 'Section Timetable',
            userRow?.branch && userRow?.semester ? `${userRow.branch} Sem ${userRow.semester}` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          const title = String(body.title || defaultTitle).trim().slice(0, 60) || 'Section Timetable';

          // Strictly strip ALL attendance counts, logs, userId, email, rollNumber!
          const usedCodes = new Set(tts.map((t) => String(t.subject_code).toUpperCase()));
          const payload = {
            subjects: subs
              .filter((s) => usedCodes.has(String(s.code).toUpperCase()))
              .map((s) => ({
                code: String(s.code).toUpperCase().slice(0, 8),
                name: String(s.name).slice(0, 60),
                type: VALID_SUBJECT_TYPES.has(s.type) ? s.type : 'Lecture',
                color: VALID_COLORS.has(s.color) ? s.color : 'sky',
              })),
            timetable: tts
              .filter((t) => VALID_DAYS.has(t.day))
              .map((t) => {
                const start = t.start_time || t.slot_start || '09:00';
                const end = t.end_time || t.slot_end || '10:00';
                return {
                  day: t.day,
                  start,
                  end,
                  label: t.label || formatTimeLabel(start),
                  subjectCode: String(t.subject_code).toUpperCase().slice(0, 8),
                };
              }),
          };

          const existing = db
            .prepare('SELECT code, join_count FROM shared_timetables WHERE owner_user_id = ?')
            .get(userId);
          const now = Date.now();
          let code = existing?.code;
          if (!code) {
            for (let i = 0; i < 8; i += 1) {
              const cand = generateShareCode();
              if (!db.prepare('SELECT 1 FROM shared_timetables WHERE code = ?').get(cand)) {
                code = cand;
                break;
              }
            }
          }
          if (!code) return sendJson(res, 500, { error: 'Could not generate unique code.' });

          if (existing) {
            db.prepare(
              'UPDATE shared_timetables SET title = ?, payload_json = ?, updated_at = ? WHERE owner_user_id = ?'
            ).run(title, JSON.stringify(payload), now, userId);
          } else {
            db.prepare(
              `INSERT INTO shared_timetables (code, owner_user_id, title, payload_json, join_count, created_at, updated_at)
               VALUES (?, ?, ?, ?, 0, ?, ?)`
            ).run(code, userId, title, JSON.stringify(payload), now, now);
          }

          return sendJson(res, existing ? 200 : 201, {
            shared: {
              code,
              title,
              joinCount: existing?.join_count || 0,
              subjectCount: payload.subjects.length,
              classCount: payload.timetable.length,
              updatedAt: now,
            },
          });
        }

        if (method === 'DELETE' && pathname === '/api/me/shared-timetable') {
          db.prepare('DELETE FROM shared_timetables WHERE owner_user_id = ?').run(userId);
          return sendJson(res, 200, { ok: true });
        }

        if (method === 'POST' && pathname === '/api/me/shared-timetable/join') {
          const body = await readJsonBody(req);
          const code = normalizeShareCode(body.code);
          const replaceExisting = body.replaceExisting !== false;
          if (code.length < 4) {
            return sendJson(res, 400, { error: 'Enter a valid section share code.' });
          }
          const row = db
            .prepare('SELECT code, owner_user_id, payload_json FROM shared_timetables WHERE code = ?')
            .get(code);
          if (!row) {
            return sendJson(res, 404, { error: 'No section timetable found with that code.' });
          }

          const payload = JSON.parse(row.payload_json);
          db.exec('BEGIN');
          try {
            if (replaceExisting) {
              db.prepare('DELETE FROM timetable_entries WHERE user_id = ?').run(userId);
              db.prepare('DELETE FROM time_slots WHERE user_id = ?').run(userId);
            }

            // Preserve classmate's own existing attendance counts if subject code already exists; new ones start at 0/0!
            const ownSubs = db
              .prepare('SELECT id, code FROM subjects WHERE user_id = ?')
              .all(userId);
            const subIdByCode = new Map(ownSubs.map((s) => [String(s.code).toUpperCase(), s.id]));

            for (const s of payload.subjects) {
              const cleanCode = String(s.code).toUpperCase().slice(0, 8);
              if (!subIdByCode.has(cleanCode)) {
                const subId = newId('sub');
                db.prepare(
                  `INSERT INTO subjects (id, user_id, code, name, type, color, present_count, total_count, target_override)
                   VALUES (?, ?, ?, ?, ?, ?, 0, 0, NULL)`
                ).run(
                  subId,
                  userId,
                  cleanCode,
                  String(s.name).slice(0, 60),
                  VALID_SUBJECT_TYPES.has(s.type) ? s.type : 'Lecture',
                  VALID_COLORS.has(s.color) ? s.color : 'sky'
                );
                subIdByCode.set(cleanCode, subId);
              }
            }

            for (const entry of payload.timetable) {
              if (!VALID_DAYS.has(entry.day)) continue;
              const subId = subIdByCode.get(String(entry.subjectCode).toUpperCase());
              if (!subId) continue;
              const start = String(entry.start || '09:00');
              const end = String(entry.end || '10:00');
              db.prepare(
                `INSERT INTO timetable_entries (id, user_id, day, slot_id, subject_id, start_time, end_time, label)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
              ).run(newId('tt'), userId, entry.day, newId('slot'), subId, start, end, entry.label || formatTimeLabel(start));
            }

            if (row.owner_user_id !== userId) {
              db.prepare('UPDATE shared_timetables SET join_count = join_count + 1 WHERE code = ?').run(code);
            }
            db.exec('COMMIT');
          } catch (err) {
            db.exec('ROLLBACK');
            throw err;
          }

          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        if (method === 'POST' && pathname === '/api/me/reset') {
          db.prepare('DELETE FROM attendance_logs WHERE user_id = ?').run(userId);
          db.prepare('DELETE FROM timetable_entries WHERE user_id = ?').run(userId);
          db.prepare('DELETE FROM subjects WHERE user_id = ?').run(userId);
          db.prepare('DELETE FROM time_slots WHERE user_id = ?').run(userId);
          db.prepare('DELETE FROM holidays WHERE user_id = ?').run(userId);
          return sendJson(res, 200, buildDashboardPayload(userId));
        }

        return sendJson(res, 404, { error: 'Endpoint not found.' });
      }

      return sendJson(res, 404, { error: 'API endpoint not found.' });
    } catch (err) {
      if (err && typeof err.message === 'string' && err.message.includes('UNIQUE constraint failed')) {
        return sendJson(res, 409, { error: 'A record with that value already exists.' });
      }
      if (err && err.message === 'Payload too large') {
        return sendJson(res, 413, { error: 'Image is too large. Please upload a smaller photo.' });
      }
      if (err && err.message === 'Invalid JSON body') {
        return sendJson(res, 400, { error: 'Invalid JSON request body.' });
      }
      if (err && typeof err.status === 'number' && err.status >= 400 && err.status < 600) {
        return sendJson(res, err.status, { error: err.message || 'Request failed.' });
      }
      console.error('[API Error]', err);
      return sendJson(res, 500, { error: 'Internal server error.' });
    }
  });

  server.db = db;
  return server;
}

if (process.argv[1] && process.argv[1].endsWith('index.mjs')) {
  const port = Number(process.env.PORT || 3001);
  const host = process.env.HOST || '0.0.0.0';
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`DinChariya Student API listening on http://${host}:${port}`);
  });
}
