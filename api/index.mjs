import crypto from 'node:crypto';
import { neon } from '@neondatabase/serverless';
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
} from '../server/auth.mjs';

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
} from '../server/shared.mjs';

let schemaReadyPromise = null;

function newId(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function checkDbRateLimit(sql, bucketKey, maxAttempts, windowMs) {
  const now = Date.now();
  const rows = await sql`
    SELECT count, reset_at FROM rate_limits WHERE bucket_key = ${bucketKey}
  `;
  const row = rows[0];
  if (!row || Number(row.reset_at) <= now) {
    await sql`
      INSERT INTO rate_limits (bucket_key, count, reset_at)
      VALUES (${bucketKey}, 1, ${now + windowMs})
      ON CONFLICT (bucket_key) DO UPDATE SET count = 1, reset_at = EXCLUDED.reset_at
    `;
    return { allowed: true, retryAfterSec: 0 };
  }
  if (Number(row.count) >= maxAttempts) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((Number(row.reset_at) - now) / 1000)),
    };
  }
  await sql`UPDATE rate_limits SET count = count + 1 WHERE bucket_key = ${bucketKey}`;
  return { allowed: true, retryAfterSec: 0 };
}

function getSql() {
  const connStr = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!connStr) return null;
  return neon(connStr);
}

async function ensureSchema(sql) {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          full_name TEXT NOT NULL,
          roll_number TEXT NOT NULL,
          class_name TEXT NOT NULL,
          branch TEXT NOT NULL DEFAULT '',
          semester INTEGER NOT NULL DEFAULT 1,
          target_percent INTEGER NOT NULL DEFAULT 75,
          google_sub TEXT,
          auth_provider TEXT NOT NULL DEFAULT 'password',
          created_at BIGINT NOT NULL
        )
      `;
      await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT`;
      await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'password'`;
      await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL`;
      await sql`
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at BIGINT NOT NULL,
          created_at BIGINT NOT NULL
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS subjects (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          code TEXT NOT NULL,
          name TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('Lecture', 'Lab', 'Tutorial')),
          color TEXT NOT NULL DEFAULT 'sky',
          present_count INTEGER NOT NULL DEFAULT 0,
          total_count INTEGER NOT NULL DEFAULT 0,
          target_override INTEGER,
          weight INTEGER NOT NULL DEFAULT 1
        )
      `;
      await sql`ALTER TABLE subjects ADD COLUMN IF NOT EXISTS weight INTEGER NOT NULL DEFAULT 1`;
      await sql`
        CREATE TABLE IF NOT EXISTS time_slots (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          start_time TEXT NOT NULL,
          end_time TEXT NOT NULL,
          label TEXT NOT NULL
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS timetable_entries (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          day TEXT NOT NULL,
          slot_id TEXT NOT NULL,
          subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
          start_time TEXT NOT NULL DEFAULT '09:00',
          end_time TEXT NOT NULL DEFAULT '10:00',
          label TEXT NOT NULL DEFAULT '9:00 AM'
        )
      `;
      await sql`ALTER TABLE timetable_entries ADD COLUMN IF NOT EXISTS start_time TEXT NOT NULL DEFAULT '09:00'`;
      await sql`ALTER TABLE timetable_entries ADD COLUMN IF NOT EXISTS end_time TEXT NOT NULL DEFAULT '10:00'`;
      await sql`ALTER TABLE timetable_entries ADD COLUMN IF NOT EXISTS label TEXT NOT NULL DEFAULT '9:00 AM'`;
      await sql`ALTER TABLE timetable_entries DROP CONSTRAINT IF EXISTS timetable_entries_slot_id_fkey`;
      await sql`ALTER TABLE timetable_entries DROP CONSTRAINT IF EXISTS timetable_entries_user_id_day_slot_id_key`;
      await sql`
        CREATE TABLE IF NOT EXISTS attendance_logs (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
          date TEXT NOT NULL,
          slot_id TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'cancelled')),
          note TEXT,
          reason TEXT,
          units INTEGER NOT NULL DEFAULT 1,
          timestamp BIGINT NOT NULL
        )
      `;
      await sql`ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS reason TEXT`;
      await sql`ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS units INTEGER NOT NULL DEFAULT 1`;
      await sql`
        CREATE TABLE IF NOT EXISTS holidays (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          date TEXT NOT NULL,
          label TEXT NOT NULL,
          UNIQUE(user_id, date)
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS rate_limits (
          bucket_key TEXT PRIMARY KEY,
          count INTEGER NOT NULL,
          reset_at BIGINT NOT NULL
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS shared_timetables (
          code TEXT PRIMARY KEY,
          owner_user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          join_count INTEGER NOT NULL DEFAULT 0,
          created_at BIGINT NOT NULL,
          updated_at BIGINT NOT NULL
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_subjects_user ON subjects(user_id)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_slots_user ON time_slots(user_id)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_timetable_user ON timetable_entries(user_id)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_logs_user ON attendance_logs(user_id)`;
      await sql`CREATE INDEX IF NOT EXISTS idx_holidays_user ON holidays(user_id)`;
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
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

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    return req.body.trim() ? JSON.parse(req.body) : {};
  }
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

function formatUserRow(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    fullName: u.full_name,
    rollNumber: u.roll_number,
    className: u.class_name,
    branch: u.branch,
    semester: Number(u.semester),
    targetPercent: Number(u.target_percent),
    authProvider: u.auth_provider || 'password',
    hasPassword: u.password_hash !== GOOGLE_OAUTH_SENTINEL,
    needsOnboarding: !u.roll_number || !u.class_name,
    createdAt: Number(u.created_at),
  };
}

async function getSanitizedUser(sql, userId) {
  const rows = await sql`
    SELECT id, email, password_hash, full_name, roll_number, class_name, branch, semester,
           target_percent, auth_provider, created_at
    FROM users WHERE id = ${userId}
  `;
  return formatUserRow(rows[0]);
}

async function getAuthUser(sql, req) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  const rows = await sql`
    SELECT id, user_id, expires_at FROM sessions WHERE id = ${tokenHash}
  `;
  const session = rows[0];
  if (!session) return null;

  if (Number(session.expires_at) < Date.now()) {
    await sql`DELETE FROM sessions WHERE id = ${tokenHash}`;
    return null;
  }

  const user = await getSanitizedUser(sql, session.user_id);
  if (!user) {
    await sql`DELETE FROM sessions WHERE id = ${tokenHash}`;
    return null;
  }
  return { user, sessionHash: tokenHash };
}

async function requireAuth(sql, req, res) {
  const auth = await getAuthUser(sql, req);
  if (!auth) {
    sendJson(res, 401, { error: 'Authentication required. Please sign in.' });
    return null;
  }
  return auth;
}

async function buildDashboardPayload(sql, userId) {
  const user = await getSanitizedUser(sql, userId);
  if (!user) return null;

  const [subjectRows, timeSlots, timetable, logRows, holidays] = await Promise.all([
    sql`
      SELECT id, code, name, type, color,
             present_count AS present, total_count AS total,
             target_override AS "targetOverride",
             weight
      FROM subjects WHERE user_id = ${userId} ORDER BY code ASC
    `,
    sql`
      SELECT id, start_time AS start, end_time AS end, label
      FROM time_slots WHERE user_id = ${userId} ORDER BY start_time ASC
    `,
    sql`
      SELECT id, day, slot_id AS "slotId", subject_id AS "subjectId",
             start_time AS start, end_time AS end, label
      FROM timetable_entries WHERE user_id = ${userId}
      ORDER BY start_time ASC
    `,
    sql`
      SELECT id, date, slot_id AS "slotId", subject_id AS "subjectId",
             status, note, reason, units, timestamp
      FROM attendance_logs WHERE user_id = ${userId}
      ORDER BY timestamp DESC LIMIT 500
    `,
    sql`
      SELECT id, date, label FROM holidays WHERE user_id = ${userId} ORDER BY date ASC
    `,
  ]);

  return {
    user,
    subjects: subjectRows.map((s) => ({
      ...s,
      present: Number(s.present),
      total: Number(s.total),
      weight: clampWeight(s.weight, 1),
      targetOverride: s.targetOverride ?? undefined,
    })),
    timeSlots,
    timetable,
    logs: logRows.map((l) => ({
      ...l,
      timestamp: Number(l.timestamp),
    })),
    holidays,
    settings: {
      studentName: user.fullName,
      targetPercent: user.targetPercent,
      notificationsEnabled: false,
      includeSaturdayInTrip: false,
    },
  };
}

export default async function handler(req, res) {
  const sql = getSql();
  if (!sql) {
    return sendJson(res, 503, {
      error:
        'Database not connected. In Vercel go to Storage -> Create Neon Postgres database and connect it to this project, then redeploy.',
    });
  }

  const url = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
  const rewrittenPath = url.searchParams.get('__path');
  const pathname = rewrittenPath ? (rewrittenPath.startsWith('/') ? rewrittenPath : `/${rewrittenPath}`) : url.pathname;
  const method = (req.method || 'GET').toUpperCase();

  // CSRF protection for state-changing API requests
  if (pathname.startsWith('/api/') && !isSafeOrigin(req)) {
    return sendJson(res, 403, { error: 'Forbidden: invalid request origin.' });
  }

  try {
    await ensureSchema(sql);

    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, service: 'dinchariya-vercel-neon' });
    }

    if (method === 'GET' && pathname === '/api/auth/config') {
      return sendJson(res, 200, {
        googleClientId: process.env.GOOGLE_CLIENT_ID || '',
        aiScanEnabled: Boolean(process.env.GEMINI_API_KEY),
      });
    }

    if (method === 'POST' && pathname === '/api/auth/google') {
      const gLimit = await checkDbRateLimit(sql, `google:${getClientIp(req)}`, 15, 60 * 1000);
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

      const bySub = await sql`SELECT id FROM users WHERE google_sub = ${profile.sub}`;
      let userId = bySub[0]?.id;

      if (!userId) {
        const byEmail = await sql`SELECT id, google_sub FROM users WHERE email = ${profile.email}`;
        if (byEmail[0]) {
          if (byEmail[0].google_sub && byEmail[0].google_sub !== profile.sub) {
            return sendJson(res, 409, {
              error: 'This email is already linked to a different Google account.',
            });
          }
          await sql`UPDATE users SET google_sub = ${profile.sub} WHERE id = ${byEmail[0].id}`;
          userId = byEmail[0].id;
        } else {
          userId = newId('usr-stu');
          await sql`
            INSERT INTO users
              (id, email, password_hash, full_name, roll_number, class_name, branch, semester,
               target_percent, google_sub, auth_provider, created_at)
            VALUES (
              ${userId}, ${profile.email}, ${GOOGLE_OAUTH_SENTINEL}, ${profile.name},
              '', '', '', 1, 75, ${profile.sub}, 'google', ${Date.now()}
            )
          `;
        }
      }

      const rawToken = generateSessionToken();
      await sql`
        INSERT INTO sessions (id, user_id, expires_at, created_at)
        VALUES (${hashSessionToken(rawToken)}, ${userId}, ${getSessionExpiry()}, ${Date.now()})
      `;

      return sendJson(
        res,
        200,
        { user: await getSanitizedUser(sql, userId) },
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

      const ipLimit = await checkDbRateLimit(sql, `login:${getClientIp(req)}:${email}`, 12, 60 * 1000);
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

      const rows = await sql`SELECT id, password_hash FROM users WHERE email = ${email}`;
      const userRow = rows[0];
      if (!userRow || !verifyPassword(password, userRow.password_hash)) {
        return sendJson(res, 401, { error: 'Invalid email or password.' });
      }

      const rawToken = generateSessionToken();
      await sql`
        INSERT INTO sessions (id, user_id, expires_at, created_at)
        VALUES (${hashSessionToken(rawToken)}, ${userRow.id}, ${getSessionExpiry()}, ${Date.now()})
      `;

      return sendJson(
        res,
        200,
        { user: await getSanitizedUser(sql, userRow.id) },
        { 'Set-Cookie': buildSessionCookie(rawToken) }
      );
    }

    if (method === 'POST' && pathname === '/api/auth/register') {
      const regLimit = await checkDbRateLimit(sql, `register:${getClientIp(req)}`, 10, 60 * 1000);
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

      const existing = await sql`SELECT 1 FROM users WHERE email = ${email}`;
      if (existing.length > 0) {
        return sendJson(res, 409, { error: 'An account with this email already exists.' });
      }

      const userId = newId('usr-stu');
      const now = Date.now();
      await sql`
        INSERT INTO users
          (id, email, password_hash, full_name, roll_number, class_name, branch, semester, target_percent, created_at)
        VALUES (
          ${userId}, ${email}, ${hashPassword(password)}, ${fullName},
          ${rollNumber}, ${className.slice(0, 40)}, ${branch.slice(0, 20)},
          ${semester}, 75, ${now}
        )
      `;

      const rawToken = generateSessionToken();
      await sql`
        INSERT INTO sessions (id, user_id, expires_at, created_at)
        VALUES (${hashSessionToken(rawToken)}, ${userId}, ${getSessionExpiry()}, ${now})
      `;

      return sendJson(
        res,
        201,
        { user: await getSanitizedUser(sql, userId) },
        { 'Set-Cookie': buildSessionCookie(rawToken) }
      );
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      const cookies = parseCookies(req.headers.cookie);
      const rawToken = cookies[SESSION_COOKIE_NAME];
      if (rawToken) {
        await sql`DELETE FROM sessions WHERE id = ${hashSessionToken(rawToken)}`;
      }
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie() });
    }

    if (method === 'GET' && pathname === '/api/auth/me') {
      const auth = await requireAuth(sql, req, res);
      if (!auth) return;
      return sendJson(res, 200, { user: auth.user });
    }

    // Explicit anti-IDOR route
    const studentAttMatch = matchPath('/api/students/:studentId/attendance', pathname);
    if (method === 'GET' && studentAttMatch) {
      const auth = await requireAuth(sql, req, res);
      if (!auth) return;
      if (studentAttMatch.studentId !== auth.user.id) {
        return sendJson(res, 403, {
          error: 'Forbidden: you can only view your own private attendance records.',
        });
      }
      return sendJson(res, 200, await buildDashboardPayload(sql, auth.user.id));
    }

    // ================================================================
    // STUDENT PRIVATE SELF-SERVICE ENDPOINTS
    // ================================================================
    const sharedPreviewMatch = matchPath('/api/shared-timetable/:code', pathname);
    if (sharedPreviewMatch && method === 'GET') {
      const auth = await requireAuth(sql, req, res);
      if (!auth) return;
      const code = normalizeShareCode(sharedPreviewMatch.code);
      if (code.length < 4) {
        return sendJson(res, 400, { error: 'Enter a valid section share code.' });
      }
      const rows = await sql`
        SELECT code, title, payload_json, join_count, updated_at
        FROM shared_timetables WHERE code = ${code}
      `;
      const row = rows[0];
      if (!row) {
        return sendJson(res, 404, { error: 'No section timetable found with that code.' });
      }
      const payload = JSON.parse(row.payload_json);
      return sendJson(res, 200, {
        preview: {
          code: row.code,
          title: row.title,
          joinCount: Number(row.join_count),
          updatedAt: Number(row.updated_at),
          subjectCount: payload.subjects.length,
          classCount: payload.timetable.length,
          subjects: payload.subjects,
          timetable: payload.timetable,
        },
      });
    }

    if (pathname.startsWith('/api/me')) {
      const auth = await requireAuth(sql, req, res);
      if (!auth) return;
      const userId = auth.user.id;

      if (method === 'GET' && pathname === '/api/me/dashboard') {
        const qsStudentId = url.searchParams.get('studentId') || url.searchParams.get('userId');
        if (qsStudentId && qsStudentId !== userId) {
          return sendJson(res, 403, {
            error: "Forbidden: you cannot access another student's attendance.",
          });
        }
        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
      }

      if (method === 'PATCH' && pathname === '/api/me/settings') {
        const body = await readJsonBody(req);
        const current = await getSanitizedUser(sql, userId);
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

        await sql`
          UPDATE users
          SET full_name = ${fullName}, roll_number = ${rollNumber}, class_name = ${className},
              branch = ${branch}, semester = ${semester}, target_percent = ${targetPercent}
          WHERE id = ${userId}
        `;
        return sendJson(res, 200, { user: await getSanitizedUser(sql, userId) });
      }

      // SUBJECTS CRUD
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
        await sql`
          INSERT INTO subjects (id, user_id, code, name, type, color, present_count, total_count, target_override, weight)
          VALUES (${id}, ${userId}, ${code}, ${name || code}, ${type}, ${color}, ${present}, ${total}, ${targetOverride}, ${weight})
        `;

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
        const existingRows = await sql`
          SELECT * FROM subjects WHERE id = ${subMatch.subjectId} AND user_id = ${userId}
        `;
        const existing = existingRows[0];
        if (!existing) return sendJson(res, 404, { error: 'Subject not found in your account.' });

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
          body.present !== undefined ? Math.max(0, Math.floor(Number(body.present) || 0)) : Number(existing.present_count);
        const total =
          body.total !== undefined
            ? Math.max(present, Math.floor(Number(body.total) || 0))
            : Math.max(present, Number(existing.total_count));
        const targetOverride =
          body.targetOverride === undefined
            ? existing.target_override
            : body.targetOverride === null || body.targetOverride === ''
              ? null
              : Math.min(99, Math.max(1, Math.round(Number(body.targetOverride))));

        const weight = body.weight !== undefined ? clampWeight(body.weight, 1) : clampWeight(existing.weight, 1);

        await sql`
          UPDATE subjects
          SET code = ${code}, name = ${name}, type = ${type}, color = ${color},
              present_count = ${present}, total_count = ${total}, target_override = ${targetOverride}, weight = ${weight}
          WHERE id = ${subMatch.subjectId} AND user_id = ${userId}
        `;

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
        const deleted = await sql`
          DELETE FROM subjects WHERE id = ${subMatch.subjectId} AND user_id = ${userId} RETURNING id
        `;
        if (deleted.length === 0) return sendJson(res, 404, { error: 'Subject not found in your account.' });
        return sendJson(res, 200, { ok: true });
      }

      // ATTENDANCE MARKING & UNDO
      if (method === 'POST' && pathname === '/api/me/attendance') {
        const body = await readJsonBody(req);
        const subjectId = String(body.subjectId ?? '');
        const slotId = String(body.slotId ?? '');
        const date = String(body.date ?? '');
        const status = String(body.status ?? '');

        if (!subjectId || !slotId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !VALID_STATUSES.has(status)) {
          return sendJson(res, 400, { error: 'Valid subjectId, slotId, date, and status are required.' });
        }

        const subRows = await sql`
          SELECT id, weight FROM subjects WHERE id = ${subjectId} AND user_id = ${userId}
        `;
        if (subRows.length === 0) {
          return sendJson(res, 403, { error: 'Forbidden: subject does not belong to your account.' });
        }
        const units = clampWeight(subRows[0].weight, 1);
        const reason = status === 'absent' ? sanitizeReason(body.reason) : null;

        const existingRows = slotId.startsWith('extra-')
          ? []
          : await sql`
              SELECT * FROM attendance_logs WHERE user_id = ${userId} AND date = ${date} AND slot_id = ${slotId}
            `;
        const existing = existingRows[0];

        const logId = newId('log');
        const tx = [];
        if (existing) {
          const prevUnits = clampWeight(existing.units, 1);
          if (existing.status === 'present') {
            tx.push(sql`
              UPDATE subjects
              SET present_count = GREATEST(0, present_count - ${prevUnits}),
                  total_count = GREATEST(0, total_count - ${prevUnits})
              WHERE id = ${existing.subject_id} AND user_id = ${userId}
            `);
          } else if (existing.status === 'absent') {
            tx.push(sql`
              UPDATE subjects SET total_count = GREATEST(0, total_count - ${prevUnits})
              WHERE id = ${existing.subject_id} AND user_id = ${userId}
            `);
          }
          tx.push(sql`DELETE FROM attendance_logs WHERE id = ${existing.id} AND user_id = ${userId}`);
        }

        if (status === 'present') {
          tx.push(sql`
            UPDATE subjects SET present_count = present_count + ${units}, total_count = total_count + ${units}
            WHERE id = ${subjectId} AND user_id = ${userId}
          `);
        } else if (status === 'absent') {
          tx.push(sql`
            UPDATE subjects SET total_count = total_count + ${units}
            WHERE id = ${subjectId} AND user_id = ${userId}
          `);
        }

        tx.push(sql`
          INSERT INTO attendance_logs (id, user_id, subject_id, date, slot_id, status, note, reason, units, timestamp)
          VALUES (${logId}, ${userId}, ${subjectId}, ${date}, ${slotId}, ${status}, ${
          body.note ? String(body.note).slice(0, 120) : null
        }, ${reason}, ${units}, ${Date.now()})
        `);

        await sql.transaction(tx);

        return sendJson(res, 200, { ...(await buildDashboardPayload(sql, userId)), logId });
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

        const ownSubs = await sql`SELECT id, weight FROM subjects WHERE user_id = ${userId}`;
        const ownSubWeights = new Map(ownSubs.map((r) => [r.id, clampWeight(r.weight, 1)]));

        const cleanEntries = [];
        const seenSlots = new Set();
        for (const raw of entries) {
          const subjectId = String(raw?.subjectId ?? '');
          const slotId = String(raw?.slotId ?? '');
          if (!subjectId || !slotId || seenSlots.has(slotId)) continue;
          seenSlots.add(slotId);
          if (!ownSubWeights.has(subjectId)) {
            return sendJson(res, 403, { error: 'Forbidden: subject does not belong to your account.' });
          }
          cleanEntries.push({ subjectId, slotId, units: ownSubWeights.get(subjectId) });
        }
        if (cleanEntries.length === 0) {
          return sendJson(res, 400, { error: 'No valid class entries provided.' });
        }

        const existingLogs = await sql`
          SELECT * FROM attendance_logs WHERE user_id = ${userId} AND date = ${date}
        `;
        const existingBySlot = new Map(existingLogs.map((l) => [l.slot_id, l]));

        const now = Date.now();
        const tx = [];
        for (const { subjectId, slotId, units } of cleanEntries) {
          const existing = existingBySlot.get(slotId);
          if (existing) {
            const prevUnits = clampWeight(existing.units, 1);
            if (existing.status === 'present') {
              tx.push(sql`
                UPDATE subjects
                SET present_count = GREATEST(0, present_count - ${prevUnits}),
                    total_count = GREATEST(0, total_count - ${prevUnits})
                WHERE id = ${existing.subject_id} AND user_id = ${userId}
              `);
            } else if (existing.status === 'absent') {
              tx.push(sql`
                UPDATE subjects SET total_count = GREATEST(0, total_count - ${prevUnits})
                WHERE id = ${existing.subject_id} AND user_id = ${userId}
              `);
            }
            tx.push(sql`DELETE FROM attendance_logs WHERE id = ${existing.id} AND user_id = ${userId}`);
          }

          if (status === 'present') {
            tx.push(sql`
              UPDATE subjects SET present_count = present_count + ${units}, total_count = total_count + ${units}
              WHERE id = ${subjectId} AND user_id = ${userId}
            `);
          } else if (status === 'absent') {
            tx.push(sql`
              UPDATE subjects SET total_count = total_count + ${units}
              WHERE id = ${subjectId} AND user_id = ${userId}
            `);
          }

          tx.push(sql`
            INSERT INTO attendance_logs (id, user_id, subject_id, date, slot_id, status, note, reason, units, timestamp)
            VALUES (${newId('log')}, ${userId}, ${subjectId}, ${date}, ${slotId}, ${status}, ${null}, ${null}, ${units}, ${now})
          `);
        }

        await sql.transaction(tx);
        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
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

        const rows = await sql`
          SELECT * FROM attendance_logs WHERE user_id = ${userId} AND date = ${date}
        `;
        const dayLogs = rows.filter((l) => !slotFilter || slotFilter.has(l.slot_id));

        if (dayLogs.length > 0) {
          const tx = [];
          for (const existing of dayLogs) {
            const prevUnits = clampWeight(existing.units, 1);
            if (existing.status === 'present') {
              tx.push(sql`
                UPDATE subjects
                SET present_count = GREATEST(0, present_count - ${prevUnits}),
                    total_count = GREATEST(0, total_count - ${prevUnits})
                WHERE id = ${existing.subject_id} AND user_id = ${userId}
              `);
            } else if (existing.status === 'absent') {
              tx.push(sql`
                UPDATE subjects SET total_count = GREATEST(0, total_count - ${prevUnits})
                WHERE id = ${existing.subject_id} AND user_id = ${userId}
              `);
            }
            tx.push(sql`DELETE FROM attendance_logs WHERE id = ${existing.id} AND user_id = ${userId}`);
          }
          await sql.transaction(tx);
        }

        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
      }

      const logMatch = matchPath('/api/me/attendance/:logId', pathname);
      if (logMatch && method === 'DELETE') {
        const rows = await sql`
          SELECT * FROM attendance_logs WHERE id = ${logMatch.logId} AND user_id = ${userId}
        `;
        const existing = rows[0];
        if (!existing) return sendJson(res, 404, { error: 'Attendance log not found in your account.' });

        const tx = [];
        const prevUnits = clampWeight(existing.units, 1);
        if (existing.status === 'present') {
          tx.push(sql`
            UPDATE subjects
            SET present_count = GREATEST(0, present_count - ${prevUnits}),
                total_count = GREATEST(0, total_count - ${prevUnits})
            WHERE id = ${existing.subject_id} AND user_id = ${userId}
          `);
        } else if (existing.status === 'absent') {
          tx.push(sql`
            UPDATE subjects SET total_count = GREATEST(0, total_count - ${prevUnits})
            WHERE id = ${existing.subject_id} AND user_id = ${userId}
          `);
        }
        tx.push(sql`DELETE FROM attendance_logs WHERE id = ${existing.id} AND user_id = ${userId}`);
        await sql.transaction(tx);
        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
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
        const subRows = await sql`SELECT 1 FROM subjects WHERE id = ${subjectId} AND user_id = ${userId}`;
        if (subRows.length === 0) {
          return sendJson(res, 403, { error: 'Forbidden: subject does not belong to your account.' });
        }

        await sql`
          INSERT INTO timetable_entries (id, user_id, day, slot_id, subject_id, start_time, end_time, label)
          VALUES (${newId('tt')}, ${userId}, ${day}, ${newId('slot')}, ${subjectId}, ${start}, ${end}, ${formatTimeLabel(start)})
        `;
        return sendJson(res, 201, await buildDashboardPayload(sql, userId));
      }

      const dayClassMatch = matchPath('/api/me/timetable/day-class/:entryId', pathname);
      if (dayClassMatch && method === 'PATCH') {
        const existingRows = await sql`
          SELECT * FROM timetable_entries WHERE id = ${dayClassMatch.entryId} AND user_id = ${userId}
        `;
        const existing = existingRows[0];
        if (!existing) return sendJson(res, 404, { error: 'Timetable class not found in your account.' });

        const body = await readJsonBody(req);
        const day = body.day && VALID_DAYS.has(body.day) ? String(body.day) : existing.day;
        const subjectId = body.subjectId ? String(body.subjectId) : existing.subject_id;
        const start = typeof body.start === 'string' && body.start.trim() ? body.start.trim() : existing.start_time;
        const end = typeof body.end === 'string' && body.end.trim() ? body.end.trim() : existing.end_time;

        const subRows = await sql`SELECT 1 FROM subjects WHERE id = ${subjectId} AND user_id = ${userId}`;
        if (subRows.length === 0) {
          return sendJson(res, 403, { error: 'Forbidden: subject does not belong to your account.' });
        }

        await sql`
          UPDATE timetable_entries
          SET day = ${day}, subject_id = ${subjectId}, start_time = ${start}, end_time = ${end}, label = ${formatTimeLabel(start)}
          WHERE id = ${dayClassMatch.entryId} AND user_id = ${userId}
        `;
        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
      }

      if (dayClassMatch && method === 'DELETE') {
        const deleted = await sql`
          DELETE FROM timetable_entries WHERE id = ${dayClassMatch.entryId} AND user_id = ${userId} RETURNING id
        `;
        if (deleted.length === 0) return sendJson(res, 404, { error: 'Timetable class not found in your account.' });
        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
      }

      if (method === 'POST' && pathname === '/api/me/timetable/copy-day') {
        const body = await readJsonBody(req);
        const sourceDay = String(body.sourceDay ?? '');
        const targetDays = Array.isArray(body.targetDays) ? body.targetDays.filter((d) => VALID_DAYS.has(d) && d !== sourceDay) : [];
        const replace = body.replace !== false;

        if (!VALID_DAYS.has(sourceDay) || targetDays.length === 0) {
          return sendJson(res, 400, { error: 'Valid sourceDay and targetDays are required.' });
        }

        const srcRows = await sql`
          SELECT subject_id, start_time, end_time, label
          FROM timetable_entries WHERE user_id = ${userId} AND day = ${sourceDay}
          ORDER BY start_time ASC
        `;
        for (const td of targetDays) {
          if (replace) {
            await sql`DELETE FROM timetable_entries WHERE user_id = ${userId} AND day = ${td}`;
          }
          for (const row of srcRows) {
            await sql`
              INSERT INTO timetable_entries (id, user_id, day, slot_id, subject_id, start_time, end_time, label)
              VALUES (${newId('tt')}, ${userId}, ${td}, ${newId('slot')}, ${row.subject_id}, ${row.start_time}, ${row.end_time}, ${row.label})
            `;
          }
        }
        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
      }

      // TIMETABLE CRUD
      if (method === 'PUT' && pathname === '/api/me/timetable/cell') {
        const body = await readJsonBody(req);
        const day = String(body.day ?? '');
        const slotId = String(body.slotId ?? '');
        const subjectId = body.subjectId ? String(body.subjectId) : null;

        if (!VALID_DAYS.has(day) || !slotId) {
          return sendJson(res, 400, { error: 'Valid day and slotId are required.' });
        }
        const slotRows = await sql`SELECT 1 FROM time_slots WHERE id = ${slotId} AND user_id = ${userId}`;
        if (slotRows.length === 0) {
          return sendJson(res, 404, { error: 'Time slot not found in your account.' });
        }

        await sql`DELETE FROM timetable_entries WHERE user_id = ${userId} AND day = ${day} AND slot_id = ${slotId}`;
        if (subjectId) {
          const subRows = await sql`SELECT 1 FROM subjects WHERE id = ${subjectId} AND user_id = ${userId}`;
          if (subRows.length === 0) {
            return sendJson(res, 403, { error: 'Forbidden: subject does not belong to your account.' });
          }
          await sql`
            INSERT INTO timetable_entries (id, user_id, day, slot_id, subject_id)
            VALUES (${newId('tt')}, ${userId}, ${day}, ${slotId}, ${subjectId})
          `;
        }
        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
      }

      if (method === 'POST' && pathname === '/api/me/timetable/slots') {
        const body = await readJsonBody(req);
        const start = String(body.start ?? '').trim();
        const end = String(body.end ?? '').trim();
        if (!start || !end) return sendJson(res, 400, { error: 'start and end times are required.' });

        await sql`
          INSERT INTO time_slots (id, user_id, start_time, end_time, label)
          VALUES (${newId('slot')}, ${userId}, ${start}, ${end}, ${formatTimeLabel(start)})
        `;
        return sendJson(res, 201, await buildDashboardPayload(sql, userId));
      }

      if (method === 'POST' && pathname === '/api/me/timetable/slots/batch') {
        const body = await readJsonBody(req);
        const slots = Array.isArray(body.slots) ? body.slots : [];
        const replaceExisting = Boolean(body.replaceExisting);

        if (slots.length === 0 || slots.length > 20) {
          return sendJson(res, 400, { error: 'Provide between 1 and 20 time slots.' });
        }

        if (replaceExisting) {
          await sql`DELETE FROM timetable_entries WHERE user_id = ${userId}`;
          await sql`DELETE FROM time_slots WHERE user_id = ${userId}`;
        }
        for (const sl of slots) {
          const start = String(sl.start ?? '').trim();
          const end = String(sl.end ?? '').trim();
          if (!start || !end) continue;
          await sql`
            INSERT INTO time_slots (id, user_id, start_time, end_time, label)
            VALUES (${newId('slot')}, ${userId}, ${start}, ${end}, ${formatTimeLabel(start)})
          `;
        }
        return sendJson(res, 201, await buildDashboardPayload(sql, userId));
      }

      const slotMatch = matchPath('/api/me/timetable/slots/:slotId', pathname);
      if (slotMatch && method === 'DELETE') {
        const deleted = await sql`
          DELETE FROM time_slots WHERE id = ${slotMatch.slotId} AND user_id = ${userId} RETURNING id
        `;
        if (deleted.length === 0) return sendJson(res, 404, { error: 'Time slot not found in your account.' });
        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
      }

      if (method === 'POST' && pathname === '/api/me/timetable/bulk') {
        const body = await readJsonBody(req);
        const incomingSubjects = Array.isArray(body.subjects) ? body.subjects : [];
        const incomingSlots = Array.isArray(body.timeSlots) ? body.timeSlots : [];
        const incomingTT = Array.isArray(body.timetable) ? body.timetable : [];

        const existingSubs = await sql`SELECT id, code FROM subjects WHERE user_id = ${userId}`;
        const subByClientId = new Map();
        const subByCode = new Map(existingSubs.map((s) => [s.code.toUpperCase(), s.id]));

        for (const s of incomingSubjects) {
          const code = String(s.code ?? '').trim().toUpperCase().slice(0, 8);
          if (!code) continue;
          let realId = subByCode.get(code);
          if (!realId) {
            realId = newId('sub');
            await sql`
              INSERT INTO subjects (id, user_id, code, name, type, color, present_count, total_count, target_override)
              VALUES (
                ${realId}, ${userId}, ${code}, ${String(s.name ?? code).slice(0, 80)},
                ${VALID_SUBJECT_TYPES.has(s.type) ? s.type : 'Lecture'},
                ${VALID_COLORS.has(s.color) ? s.color : 'sky'},
                ${Math.max(0, Math.floor(Number(s.present) || 0))},
                ${Math.max(0, Math.floor(Number(s.total) || 0))},
                NULL
              )
            `;
            subByCode.set(code, realId);
          }
          subByClientId.set(s.id, realId);
        }

        await sql`DELETE FROM timetable_entries WHERE user_id = ${userId}`;
        await sql`DELETE FROM time_slots WHERE user_id = ${userId}`;

        const slotIdMap = new Map();
        for (const sl of incomingSlots) {
          const realSlotId = newId('slot');
          const start = String(sl.start ?? '09:00');
          const end = String(sl.end ?? '10:00');
          await sql`
            INSERT INTO time_slots (id, user_id, start_time, end_time, label)
            VALUES (${realSlotId}, ${userId}, ${start}, ${end}, ${sl.label || formatTimeLabel(start)})
          `;
          slotIdMap.set(sl.id, realSlotId);
        }

        for (const entry of incomingTT) {
          if (!VALID_DAYS.has(entry.day)) continue;
          const realSlotId = slotIdMap.get(entry.slotId);
          const realSubId = subByClientId.get(entry.subjectId);
          if (!realSlotId || !realSubId) continue;
          const slRow = incomingSlots.find((sl) => sl.id === entry.slotId);
          const start = String(entry.start ?? slRow?.start ?? '09:00');
          const end = String(entry.end ?? slRow?.end ?? '10:00');
          const label = String(entry.label ?? slRow?.label ?? formatTimeLabel(start));
          await sql`
            INSERT INTO timetable_entries (id, user_id, day, slot_id, subject_id, start_time, end_time, label)
            VALUES (${newId('tt')}, ${userId}, ${entry.day}, ${realSlotId}, ${realSubId}, ${start}, ${end}, ${label})
          `;
        }

        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
      }

      // HOLIDAYS CRUD
      if (method === 'POST' && pathname === '/api/me/holidays') {
        const body = await readJsonBody(req);
        const date = String(body.date ?? '').trim();
        const label = String(body.label ?? 'Holiday').trim().slice(0, 60) || 'Holiday';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          return sendJson(res, 400, { error: 'Valid date (YYYY-MM-DD) is required.' });
        }
        await sql`
          INSERT INTO holidays (id, user_id, date, label)
          VALUES (${newId('hol')}, ${userId}, ${date}, ${label})
          ON CONFLICT (user_id, date) DO UPDATE SET label = EXCLUDED.label
        `;
        return sendJson(res, 201, await buildDashboardPayload(sql, userId));
      }

      const holidayMatch = matchPath('/api/me/holidays/:holidayId', pathname);
      if (holidayMatch && method === 'DELETE') {
        const deleted = await sql`
          DELETE FROM holidays WHERE id = ${holidayMatch.holidayId} AND user_id = ${userId} RETURNING id
        `;
        if (deleted.length === 0) {
          return sendJson(res, 404, { error: 'Holiday not found in your account.' });
        }
        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
      }

      // CHANGE PASSWORD
      if (method === 'POST' && pathname === '/api/me/change-password') {
        const body = await readJsonBody(req);
        const currentPassword = String(body.currentPassword ?? '');
        const newPassword = String(body.newPassword ?? '');
        if (!currentPassword || newPassword.length < 8) {
          return sendJson(res, 400, {
            error: 'Current password and a new password (min 8 characters) are required.',
          });
        }
        const rows = await sql`SELECT password_hash FROM users WHERE id = ${userId}`;
        if (!rows[0] || !verifyPassword(currentPassword, rows[0].password_hash)) {
          return sendJson(res, 401, { error: 'Current password is incorrect.' });
        }
        await sql`UPDATE users SET password_hash = ${hashPassword(newPassword)} WHERE id = ${userId}`;
        await sql`DELETE FROM sessions WHERE user_id = ${userId} AND id != ${auth.sessionHash}`;
        return sendJson(res, 200, { ok: true });
      }

      // DELETE ACCOUNT
      if (method === 'DELETE' && pathname === '/api/me/account') {
        const body = await readJsonBody(req);
        const password = String(body.password ?? '');
        const rows = await sql`SELECT password_hash FROM users WHERE id = ${userId}`;
        if (!rows[0]) return sendJson(res, 404, { error: 'User not found.' });
        if (rows[0].password_hash === GOOGLE_OAUTH_SENTINEL) {
          if (String(body.confirmText ?? '').trim().toUpperCase() !== 'DELETE') {
            return sendJson(res, 400, { error: 'Type DELETE to confirm account deletion.' });
          }
        } else if (!verifyPassword(password, rows[0].password_hash)) {
          return sendJson(res, 401, { error: 'Password is incorrect. Account was not deleted.' });
        }
        await sql`DELETE FROM users WHERE id = ${userId}`;
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie() });
      }

      // SERVER-SIDE OPTIONAL OCR (uses server GEMINI_API_KEY env var if set)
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
        const rows = await sql`
          SELECT code, title, join_count, updated_at, payload_json
          FROM shared_timetables WHERE owner_user_id = ${userId}
        `;
        const row = rows[0];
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
            joinCount: Number(row.join_count),
            subjectCount,
            classCount,
            updatedAt: Number(row.updated_at),
          },
        });
      }

      if (method === 'POST' && pathname === '/api/me/shared-timetable') {
        const shareLimit = await checkDbRateLimit(sql, `share:${userId}`, 15, 60 * 1000);
        if (!shareLimit.allowed) {
          return sendJson(
            res,
            429,
            { error: `Too many requests. Wait ${shareLimit.retryAfterSec}s.` },
            { 'Retry-After': String(shareLimit.retryAfterSec) }
          );
        }

        const body = await readJsonBody(req);
        const subs = await sql`
          SELECT id, code, name, type, color FROM subjects WHERE user_id = ${userId} ORDER BY code ASC
        `;
        const tts = await sql`
          SELECT te.day, te.start_time, te.end_time, te.label, ts.start_time AS slot_start, ts.end_time AS slot_end, s.code AS subject_code
          FROM timetable_entries te
          JOIN subjects s ON s.id = te.subject_id AND s.user_id = te.user_id
          LEFT JOIN time_slots ts ON ts.id = te.slot_id AND ts.user_id = te.user_id
          WHERE te.user_id = ${userId}
        `;

        if (subs.length === 0 || tts.length === 0) {
          return sendJson(res, 400, {
            error: 'Add at least one subject and one timetable class before sharing your section.',
          });
        }

        const uRows = await sql`SELECT class_name, branch, semester FROM users WHERE id = ${userId}`;
        const userRow = uRows[0];
        const defaultTitle = [
          userRow?.class_name || 'Section Timetable',
          userRow?.branch && userRow?.semester ? `${userRow.branch} Sem ${userRow.semester}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
        const title = String(body.title || defaultTitle).trim().slice(0, 60) || 'Section Timetable';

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

        const existingRows = await sql`
          SELECT code, join_count FROM shared_timetables WHERE owner_user_id = ${userId}
        `;
        const existing = existingRows[0];
        const now = Date.now();
        let code = existing?.code;
        if (!code) {
          for (let i = 0; i < 8; i += 1) {
            const cand = generateShareCode();
            const dup = await sql`SELECT 1 FROM shared_timetables WHERE code = ${cand}`;
            if (dup.length === 0) {
              code = cand;
              break;
            }
          }
        }
        if (!code) return sendJson(res, 500, { error: 'Could not generate unique code.' });

        if (existing) {
          await sql`
            UPDATE shared_timetables SET title = ${title}, payload_json = ${JSON.stringify(payload)}, updated_at = ${now}
            WHERE owner_user_id = ${userId}
          `;
        } else {
          await sql`
            INSERT INTO shared_timetables (code, owner_user_id, title, payload_json, join_count, created_at, updated_at)
            VALUES (${code}, ${userId}, ${title}, ${JSON.stringify(payload)}, 0, ${now}, ${now})
          `;
        }

        return sendJson(res, existing ? 200 : 201, {
          shared: {
            code,
            title,
            joinCount: Number(existing?.join_count || 0),
            subjectCount: payload.subjects.length,
            classCount: payload.timetable.length,
            updatedAt: now,
          },
        });
      }

      if (method === 'DELETE' && pathname === '/api/me/shared-timetable') {
        await sql`DELETE FROM shared_timetables WHERE owner_user_id = ${userId}`;
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'POST' && pathname === '/api/me/shared-timetable/join') {
        const body = await readJsonBody(req);
        const code = normalizeShareCode(body.code);
        const replaceExisting = body.replaceExisting !== false;
        if (code.length < 4) {
          return sendJson(res, 400, { error: 'Enter a valid section share code.' });
        }
        const rows = await sql`
          SELECT code, owner_user_id, payload_json FROM shared_timetables WHERE code = ${code}
        `;
        const row = rows[0];
        if (!row) {
          return sendJson(res, 404, { error: 'No section timetable found with that code.' });
        }

        const payload = JSON.parse(row.payload_json);
        const ownSubs = await sql`SELECT id, code FROM subjects WHERE user_id = ${userId}`;
        const subIdByCode = new Map(ownSubs.map((s) => [String(s.code).toUpperCase(), s.id]));
        const tx = [];

        if (replaceExisting) {
          tx.push(sql`DELETE FROM timetable_entries WHERE user_id = ${userId}`);
          tx.push(sql`DELETE FROM time_slots WHERE user_id = ${userId}`);
        }

        for (const s of payload.subjects) {
          const cleanCode = String(s.code).toUpperCase().slice(0, 8);
          if (!subIdByCode.has(cleanCode)) {
            const subId = newId('sub');
            tx.push(sql`
              INSERT INTO subjects (id, user_id, code, name, type, color, present_count, total_count, target_override)
              VALUES (${subId}, ${userId}, ${cleanCode}, ${String(s.name).slice(0, 60)},
                ${VALID_SUBJECT_TYPES.has(s.type) ? s.type : 'Lecture'},
                ${VALID_COLORS.has(s.color) ? s.color : 'sky'}, 0, 0, NULL)
            `);
            subIdByCode.set(cleanCode, subId);
          }
        }

        for (const entry of payload.timetable) {
          if (!VALID_DAYS.has(entry.day)) continue;
          const subId = subIdByCode.get(String(entry.subjectCode).toUpperCase());
          if (!subId) continue;
          const start = String(entry.start || '09:00');
          const end = String(entry.end || '10:00');
          tx.push(sql`
            INSERT INTO timetable_entries (id, user_id, day, slot_id, subject_id, start_time, end_time, label)
            VALUES (${newId('tt')}, ${userId}, ${entry.day}, ${newId('slot')}, ${subId}, ${start}, ${end}, ${entry.label || formatTimeLabel(start)})
          `);
        }

        if (row.owner_user_id !== userId) {
          tx.push(sql`UPDATE shared_timetables SET join_count = join_count + 1 WHERE code = ${code}`);
        }

        await sql.transaction(tx);
        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
      }

      if (method === 'POST' && pathname === '/api/me/reset') {
        await sql`DELETE FROM attendance_logs WHERE user_id = ${userId}`;
        await sql`DELETE FROM timetable_entries WHERE user_id = ${userId}`;
        await sql`DELETE FROM subjects WHERE user_id = ${userId}`;
        await sql`DELETE FROM time_slots WHERE user_id = ${userId}`;
        await sql`DELETE FROM holidays WHERE user_id = ${userId}`;
        return sendJson(res, 200, await buildDashboardPayload(sql, userId));
      }

      return sendJson(res, 404, { error: 'Endpoint not found.' });
    }

    return sendJson(res, 404, { error: 'API endpoint not found.' });
  } catch (err) {
    if (err && typeof err.message === 'string' && err.message.includes('duplicate key')) {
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
    console.error('[Vercel API Error]', err);
    return sendJson(res, 500, { error: 'Internal server error.' });
  }
}
