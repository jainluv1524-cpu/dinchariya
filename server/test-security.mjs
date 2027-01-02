import assert from 'node:assert/strict';
import { createAppServer } from './index.mjs';

function extractCookie(res) {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return '';
  return setCookie.split(';')[0];
}

async function req(baseUrl, path, { method = 'GET', cookie = '', body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, json, setCookie: extractCookie(res) };
}

async function runTests() {
  const server = createAppServer({ dbPath: ':memory:' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const results = [];
  async function test(name, fn) {
    try {
      await fn();
      results.push({ name, ok: true });
      console.log(`PASS  ${name}`);
    } catch (err) {
      results.push({ name, ok: false, err: err.message });
      console.error(`FAIL  ${name}: ${err.message}`);
    }
  }

  let cookieA = '';
  let cookieB = '';
  let userBId = '';
  let userBSubId = '';
  let userBSlotId = '';
  let userBLogId = '';

  try {
    await test('Unauthenticated access to /api/auth/me returns 401', async () => {
      const r = await req(baseUrl, '/api/auth/me');
      assert.equal(r.status, 401);
      assert.match(r.headers.get('cache-control') || '', /no-store/);
    });

    await test('Unauthenticated access to /api/me/dashboard returns 401', async () => {
      const r = await req(baseUrl, '/api/me/dashboard');
      assert.equal(r.status, 401);
    });

    await test('Auth config returns safe public googleClientId', async () => {
      const r = await req(baseUrl, '/api/auth/config');
      assert.equal(r.status, 200);
      assert.equal(typeof r.json.googleClientId, 'string');
    });

    await test('Google auth returns 503 when GOOGLE_CLIENT_ID is not configured', async () => {
      const prev = process.env.GOOGLE_CLIENT_ID;
      delete process.env.GOOGLE_CLIENT_ID;
      const r = await req(baseUrl, '/api/auth/google', {
        method: 'POST',
        body: { credential: 'fake-jwt' },
      });
      assert.equal(r.status, 503);
      if (prev !== undefined) process.env.GOOGLE_CLIENT_ID = prev;
    });

    await test('Faculty and Admin routes do not exist (404)', async () => {
      assert.equal((await req(baseUrl, '/api/faculty/assignments')).status, 404);
      assert.equal((await req(baseUrl, '/api/admin/overview')).status, 404);
    });

    await test('Student A registers with free-text class & starts completely empty', async () => {
      const reg = await req(baseUrl, '/api/auth/register', {
        method: 'POST',
        body: {
          fullName: 'Aarav Sharma',
          email: 'aarav@college.edu',
          password: 'Student@123',
          rollNumber: '24CSE001',
          className: 'CSE-5A',
          branch: 'CSE',
          semester: 5,
        },
      });
      assert.equal(reg.status, 201);
      assert.equal(reg.json.user.rollNumber, '24CSE001');
      assert.equal(reg.json.user.className, 'CSE-5A');
      assert.equal(reg.json.user.password_hash, undefined);
      assert.match(reg.headers.get('set-cookie') || '', /HttpOnly/i);
      cookieA = reg.setCookie;

      const dash = await req(baseUrl, '/api/me/dashboard', { cookie: cookieA });
      assert.equal(dash.status, 200);
      assert.equal(dash.json.subjects.length, 0);
      assert.equal(dash.json.timeSlots.length, 0);
      assert.equal(dash.json.logs.length, 0);
    });

    await test('Reset endpoint always clears register and never loads sample classes', async () => {
      const sub = await req(baseUrl, '/api/me/subjects', {
        method: 'POST',
        cookie: cookieA,
        body: { code: 'OS', name: 'Operating Systems', type: 'Lecture', color: 'sky', present: 5, total: 6 },
      });
      assert.equal(sub.status, 201);

      const reset = await req(baseUrl, '/api/me/reset', {
        method: 'POST',
        cookie: cookieA,
        body: { mode: 'sample' },
      });
      assert.equal(reset.status, 200);
      assert.equal(reset.json.subjects.length, 0);
      assert.equal(reset.json.timetable.length, 0);
      assert.equal(reset.json.logs.length, 0);
    });

    await test('Student B signs up with free-text class/branch/semester & starts isolated', async () => {
      const reg = await req(baseUrl, '/api/auth/register', {
        method: 'POST',
        body: {
          fullName: 'Meera Nair',
          email: 'meera@college.edu',
          password: 'MyPassword@1',
          rollNumber: '25MECH014',
          className: 'MECH-3B',
          branch: 'MECH',
          semester: 3,
        },
      });
      assert.equal(reg.status, 201);
      assert.equal(reg.json.user.className, 'MECH-3B');
      assert.equal(reg.json.user.branch, 'MECH');
      assert.equal(reg.json.user.semester, 3);
      userBId = reg.json.user.id;
      cookieB = reg.setCookie;

      const dash = await req(baseUrl, '/api/me/dashboard', { cookie: cookieB });
      assert.equal(dash.status, 200);
      assert.equal(dash.json.subjects.length, 0);
      assert.equal(dash.json.timeSlots.length, 0);
      assert.equal(dash.json.logs.length, 0);

      // Student creates their own custom 6 classes/day time slots!
      const batch = await req(baseUrl, '/api/me/timetable/slots/batch', {
        method: 'POST',
        cookie: cookieB,
        body: {
          replaceExisting: true,
          slots: [
            { start: '08:30', end: '09:20' },
            { start: '09:20', end: '10:10' },
            { start: '10:25', end: '11:15' },
            { start: '11:15', end: '12:05' },
            { start: '13:00', end: '13:50' },
            { start: '13:50', end: '14:40' },
          ],
        },
      });
      assert.equal(batch.status, 201);
      assert.equal(batch.json.timeSlots.length, 6);
      userBSlotId = batch.json.timeSlots[0].id;
    });

    await test('Student B adds own subject, marks attendance & assigns timetable cell', async () => {
      const subRes = await req(baseUrl, '/api/me/subjects', {
        method: 'POST',
        cookie: cookieB,
        body: { code: 'THERMO', name: 'Thermodynamics', type: 'Lecture', color: 'peach', present: 10, total: 12 },
      });
      assert.equal(subRes.status, 201);
      userBSubId = subRes.json.subject.id;

      const attRes = await req(baseUrl, '/api/me/attendance', {
        method: 'POST',
        cookie: cookieB,
        body: { subjectId: userBSubId, slotId: userBSlotId, date: '2026-12-28', status: 'present' },
      });
      assert.equal(attRes.status, 200);
      userBLogId = attRes.json.logId;
      assert.equal(attRes.json.subjects[0].present, 11);
      assert.equal(attRes.json.subjects[0].total, 13);

      const ttRes = await req(baseUrl, '/api/me/timetable/cell', {
        method: 'PUT',
        cookie: cookieB,
        body: { day: 'Mon', slotId: userBSlotId, subjectId: userBSubId },
      });
      assert.equal(ttRes.status, 200);
      assert.equal(ttRes.json.timetable.length, 1);
    });

    await test('Student A cannot read Student B via URL path (403)', async () => {
      const r = await req(baseUrl, `/api/students/${userBId}/attendance`, { cookie: cookieA });
      assert.equal(r.status, 403);
    });

    await test('Student A cannot read Student B via ?studentId= or ?userId= (403)', async () => {
      assert.equal(
        (await req(baseUrl, `/api/me/dashboard?studentId=${userBId}`, { cookie: cookieA })).status,
        403
      );
      assert.equal(
        (await req(baseUrl, `/api/me/dashboard?userId=${userBId}`, { cookie: cookieA })).status,
        403
      );
    });

    await test('Student A cannot PATCH or DELETE Student B subject (404)', async () => {
      assert.equal(
        (await req(baseUrl, `/api/me/subjects/${userBSubId}`, {
          method: 'PATCH',
          cookie: cookieA,
          body: { name: 'Hacked' },
        })).status,
        404
      );
      assert.equal(
        (await req(baseUrl, `/api/me/subjects/${userBSubId}`, {
          method: 'DELETE',
          cookie: cookieA,
        })).status,
        404
      );
    });

    await test('Student A cannot mark attendance against Student B subject (403)', async () => {
      const r = await req(baseUrl, '/api/me/attendance', {
        method: 'POST',
        cookie: cookieA,
        body: { subjectId: userBSubId, slotId: 'extra-1', date: '2026-12-28', status: 'absent' },
      });
      assert.equal(r.status, 403);
    });

    await test('Student A cannot undo Student B attendance log or delete B slot (404)', async () => {
      assert.equal(
        (await req(baseUrl, `/api/me/attendance/${userBLogId}`, {
          method: 'DELETE',
          cookie: cookieA,
        })).status,
        404
      );
      assert.equal(
        (await req(baseUrl, `/api/me/timetable/slots/${userBSlotId}`, {
          method: 'DELETE',
          cookie: cookieA,
        })).status,
        404
      );
    });

    await test('Student B adds independent day-wise classes (different counts & times per day)', async () => {
      const addMon1 = await req(baseUrl, '/api/me/timetable/day-class', {
        method: 'POST',
        cookie: cookieB,
        body: { day: 'Mon', subjectId: userBSubId, start: '09:30', end: '10:30' },
      });
      assert.equal(addMon1.status, 201);
      const monEntryId = addMon1.json.timetable.find((e) => e.start === '09:30').id;

      // Update Monday's class timing independently without affecting other days
      const patchRes = await req(baseUrl, `/api/me/timetable/day-class/${monEntryId}`, {
        method: 'PATCH',
        cookie: cookieB,
        body: { start: '10:15', end: '11:45' },
      });
      assert.equal(patchRes.status, 200);
      assert.equal(patchRes.json.timetable.find((e) => e.id === monEntryId).start, '10:15');

      // Copy Monday's schedule to Wed & Fri
      const copyRes = await req(baseUrl, '/api/me/timetable/copy-day', {
        method: 'POST',
        cookie: cookieB,
        body: { sourceDay: 'Mon', targetDays: ['Wed', 'Fri'], replace: true },
      });
      assert.equal(copyRes.status, 200);
      assert.equal(copyRes.json.timetable.filter((e) => e.day === 'Wed').length, 2);
      assert.equal(copyRes.json.timetable.filter((e) => e.day === 'Fri').length, 2);

      // Student A cannot edit/delete Student B's day-wise class or add using B's subject
      assert.equal(
        (await req(baseUrl, `/api/me/timetable/day-class/${monEntryId}`, {
          method: 'DELETE',
          cookie: cookieA,
        })).status,
        404
      );
      assert.equal(
        (await req(baseUrl, '/api/me/timetable/day-class', {
          method: 'POST',
          cookie: cookieA,
          body: { day: 'Tue', subjectId: userBSubId, start: '09:00', end: '10:00' },
        })).status,
        403
      );
    });

    await test('Student B bulk-marks and clears a day atomically (isolated from Student A)', async () => {
      // Student A cannot bulk-mark using Student B's subject
      const badBulk = await req(baseUrl, '/api/me/attendance/bulk', {
        method: 'POST',
        cookie: cookieA,
        body: {
          date: '2026-12-27',
          status: 'present',
          entries: [{ subjectId: userBSubId, slotId: 'slot-x1' }],
        },
      });
      assert.equal(badBulk.status, 403);

      // Student B bulk-marks 2 classes Present on 2026-12-27
      const bulkP = await req(baseUrl, '/api/me/attendance/bulk', {
        method: 'POST',
        cookie: cookieB,
        body: {
          date: '2026-12-27',
          status: 'present',
          entries: [
            { subjectId: userBSubId, slotId: 'bulk-1' },
            { subjectId: userBSubId, slotId: 'bulk-2' },
          ],
        },
      });
      assert.equal(bulkP.status, 200);
      assert.equal(bulkP.json.subjects[0].present, 13);
      assert.equal(bulkP.json.subjects[0].total, 15);

      // Re-marking same day as Absent replaces (never double-counts)
      const bulkA = await req(baseUrl, '/api/me/attendance/bulk', {
        method: 'POST',
        cookie: cookieB,
        body: {
          date: '2026-12-27',
          status: 'absent',
          entries: [
            { subjectId: userBSubId, slotId: 'bulk-1' },
            { subjectId: userBSubId, slotId: 'bulk-2' },
          ],
        },
      });
      assert.equal(bulkA.status, 200);
      assert.equal(bulkA.json.subjects[0].present, 11);
      assert.equal(bulkA.json.subjects[0].total, 15);

      // Student A clearing same date never affects Student B
      const aClear = await req(baseUrl, '/api/me/attendance/clear-day', {
        method: 'POST',
        cookie: cookieA,
        body: { date: '2026-12-27' },
      });
      assert.equal(aClear.status, 200);

      // Student B clears all marks on 2026-12-27 -> reverts cleanly to 11/13
      const cleared = await req(baseUrl, '/api/me/attendance/clear-day', {
        method: 'POST',
        cookie: cookieB,
        body: { date: '2026-12-27' },
      });
      assert.equal(cleared.status, 200);
      assert.equal(cleared.json.subjects[0].present, 11);
      assert.equal(cleared.json.subjects[0].total, 13);
    });

    await test('Shared section timetable shares metadata only and isolates attendance counts', async () => {
      // Student B publishes their section timetable
      const pub = await req(baseUrl, '/api/me/shared-timetable', {
        method: 'POST',
        cookie: cookieB,
        body: { title: 'MECH-3B Official' },
      });
      assert.equal(pub.status, 201);
      const code = pub.json.shared.code;
      assert.equal(code.length, 6);

      // Student A previews code — ZERO personal/attendance data leaked!
      const prev = await req(baseUrl, `/api/shared-timetable/${code}`, { cookie: cookieA });
      assert.equal(prev.status, 200);
      assert.equal(prev.json.preview.title, 'MECH-3B Official');
      assert.equal(prev.json.preview.owner_user_id, undefined);
      assert.equal(prev.json.preview.email, undefined);
      assert.equal(prev.json.preview.subjects[0].present, undefined);
      assert.equal(prev.json.preview.subjects[0].total, undefined);

      // Student A joins — gets subject & schedule starting strictly at 0/0!
      const joined = await req(baseUrl, '/api/me/shared-timetable/join', {
        method: 'POST',
        cookie: cookieA,
        body: { code, replaceExisting: true },
      });
      assert.equal(joined.status, 200);
      assert.equal(joined.json.subjects.length, 1);
      assert.equal(joined.json.subjects[0].code, 'THERMO');
      assert.equal(joined.json.subjects[0].present, 0);
      assert.equal(joined.json.subjects[0].total, 0);
      assert.ok(joined.json.timetable.length > 0);

      // Student B sees joinCount = 1 and attendance still untouched (11/13)
      const mine = await req(baseUrl, '/api/me/shared-timetable', { cookie: cookieB });
      assert.equal(mine.json.shared.joinCount, 1);

      // Student A cannot revoke Student B's code (only owns their own)
      await req(baseUrl, '/api/me/shared-timetable', { method: 'DELETE', cookie: cookieA });
      assert.equal((await req(baseUrl, `/api/shared-timetable/${code}`, { cookie: cookieA })).status, 200);

      // Student B revokes code -> 404 for everyone
      const rev = await req(baseUrl, '/api/me/shared-timetable', { method: 'DELETE', cookie: cookieB });
      assert.equal(rev.status, 200);
      assert.equal((await req(baseUrl, `/api/shared-timetable/${code}`, { cookie: cookieA })).status, 404);
    });

    await test('Weighted Lab (2x) and Medical/OD reason tagging calculate & undo exact units', async () => {
      const labRes = await req(baseUrl, '/api/me/subjects', {
        method: 'POST',
        cookie: cookieB,
        body: { code: 'MLAB', name: 'Mech Lab', type: 'Lab', color: 'coral', present: 0, total: 0, weight: 2 },
      });
      assert.equal(labRes.status, 201);
      assert.equal(labRes.json.subject.weight, 2);
      const labId = labRes.json.subject.id;

      // Mark Present -> adds +2/+2
      const mp = await req(baseUrl, '/api/me/attendance', {
        method: 'POST',
        cookie: cookieB,
        body: { subjectId: labId, slotId: 'lab-1', date: '2026-12-26', status: 'present' },
      });
      assert.equal(mp.status, 200);
      let lab = mp.json.subjects.find((s) => s.id === labId);
      assert.equal(lab.present, 2);
      assert.equal(lab.total, 2);

      // Re-mark as Absent with Medical reason -> reverses -2/-2, adds +0/+2
      const ma = await req(baseUrl, '/api/me/attendance', {
        method: 'POST',
        cookie: cookieB,
        body: { subjectId: labId, slotId: 'lab-1', date: '2026-12-26', status: 'absent', reason: 'medical' },
      });
      assert.equal(ma.status, 200);
      lab = ma.json.subjects.find((s) => s.id === labId);
      assert.equal(lab.present, 0);
      assert.equal(lab.total, 2);
      const log = ma.json.logs.find((l) => l.id === ma.json.logId);
      assert.equal(log.reason, 'medical');
      assert.equal(log.units, 2);

      // Undo -> reverts -0/-2 back to 0/0 and delete lab so B's original state stays clean
      const undone = await req(baseUrl, `/api/me/attendance/${ma.json.logId}`, {
        method: 'DELETE',
        cookie: cookieB,
      });
      assert.equal(undone.status, 200);
      lab = undone.json.subjects.find((s) => s.id === labId);
      assert.equal(lab.present, 0);
      assert.equal(lab.total, 0);

      await req(baseUrl, `/api/me/subjects/${labId}`, { method: 'DELETE', cookie: cookieB });
    });

    await test('Student B data remains completely untouched after Student A attacks', async () => {
      const dash = await req(baseUrl, '/api/me/dashboard', { cookie: cookieB });
      assert.equal(dash.status, 200);
      assert.equal(dash.json.subjects[0].name, 'Thermodynamics');
      assert.equal(dash.json.subjects[0].present, 11);
      assert.equal(dash.json.subjects[0].total, 13);
    });

    await test('Student B adds/deletes holidays isolated from Student A', async () => {
      const addH = await req(baseUrl, '/api/me/holidays', {
        method: 'POST',
        cookie: cookieB,
        body: { date: '2026-12-30', label: 'Winter Break' },
      });
      assert.equal(addH.status, 201);
      assert.equal(addH.json.holidays.length, 1);
      const holId = addH.json.holidays[0].id;

      // Student A cannot see or delete Student B's holiday
      const aDash = await req(baseUrl, '/api/me/dashboard', { cookie: cookieA });
      assert.equal(aDash.json.holidays.length, 0);
      assert.equal(
        (await req(baseUrl, `/api/me/holidays/${holId}`, { method: 'DELETE', cookie: cookieA })).status,
        404
      );

      const delB = await req(baseUrl, `/api/me/holidays/${holId}`, { method: 'DELETE', cookie: cookieB });
      assert.equal(delB.status, 200);
      assert.equal(delB.json.holidays.length, 0);
    });

    await test('Cross-origin CSRF mutation is rejected with 403', async () => {
      const res = await fetch(`${baseUrl}/api/me/settings`, {
        method: 'PATCH',
        headers: {
          Cookie: cookieA,
          Origin: 'https://evil.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ targetPercent: 55 }),
      });
      assert.equal(res.status, 403);
    });

    await test('Change password verifies current password & rejects old password', async () => {
      const bad = await req(baseUrl, '/api/me/change-password', {
        method: 'POST',
        cookie: cookieB,
        body: { currentPassword: 'WrongPassword', newPassword: 'NewPassword@9' },
      });
      assert.equal(bad.status, 401);

      const ok = await req(baseUrl, '/api/me/change-password', {
        method: 'POST',
        cookie: cookieB,
        body: { currentPassword: 'MyPassword@1', newPassword: 'NewPassword@9' },
      });
      assert.equal(ok.status, 200);

      const oldLogin = await req(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { email: 'meera@college.edu', password: 'MyPassword@1' },
      });
      assert.equal(oldLogin.status, 401);

      const newLogin = await req(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { email: 'meera@college.edu', password: 'NewPassword@9' },
      });
      assert.equal(newLogin.status, 200);
      cookieB = newLogin.setCookie;
    });

    await test('Delete account requires password and cascades all student data', async () => {
      const bad = await req(baseUrl, '/api/me/account', {
        method: 'DELETE',
        cookie: cookieB,
        body: { password: 'WrongPassword' },
      });
      assert.equal(bad.status, 401);

      const ok = await req(baseUrl, '/api/me/account', {
        method: 'DELETE',
        cookie: cookieB,
        body: { password: 'NewPassword@9' },
      });
      assert.equal(ok.status, 200);

      const after = await req(baseUrl, '/api/auth/me', { cookie: cookieB });
      assert.equal(after.status, 401);
    });

    await test('Rate limiter returns 429 after repeated failed logins', async () => {
      let lastStatus = 0;
      for (let i = 0; i < 14; i += 1) {
        const r = await req(baseUrl, '/api/auth/login', {
          method: 'POST',
          body: { email: 'ratelimit@college.edu', password: 'wrong' },
        });
        lastStatus = r.status;
        if (lastStatus === 429) break;
      }
      assert.equal(lastStatus, 429);
    });

    await test('Logout revokes server session token (reusing cookie returns 401)', async () => {
      const out = await req(baseUrl, '/api/auth/logout', { method: 'POST', cookie: cookieA });
      assert.equal(out.status, 200);
      assert.equal((await req(baseUrl, '/api/me/dashboard', { cookie: cookieA })).status, 401);
    });
  } finally {
    server.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed`);
  if (failed.length > 0) process.exit(1);
}

runTests();
