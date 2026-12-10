'use strict';

require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const { resetDatabase, truncate } = require('../helpers/database');
const { createUser } = require('../helpers/users');
const { closePool, getPool } = require('../../src/config/database');
const { config } = require('../../src/config/environment');
const { createSessionMiddleware } = require('../../src/config/session');
const { createApp } = require('../../src/app');
const { generateDeviceToken, hashDeviceToken } = require('../../src/modules/devices/deviceToken');
const { resolveEffectiveTime } = require('../../src/modules/attendance/scanEvents.service');

const MINUTE = 60 * 1000;
const DATA_TABLES = [
  'audit_logs', 'attendance_records', 'device_events', 'session_roster', 'fingerprint_enrollments',
  'attendance_sessions', 'devices', 'student_classes', 'students', 'classes',
];

let app;
let sessionStore;
let adminId;
let device;   // { id, uid, token }
let students; // [{ id, slot }]

test.before(async () => {
  await resetDatabase();
  const session = createSessionMiddleware();
  sessionStore = session.sessionStore;
  app = createApp({ sessionMiddleware: session.sessionMiddleware });
  adminId = await createUser({ email: 'admin@example.test' });
});

test.after(async () => {
  await sessionStore.close();
  await closePool();
});

async function insertDevice(pool, { uid, status = 'active', simulated = true }) {
  const token = generateDeviceToken();
  const [result] = await pool.query(
    `INSERT INTO devices (device_uid, name, registration_status, token_hash, is_simulated)
     VALUES (?, ?, ?, ?, ?)`,
    [uid, `Device ${uid}`, status, status === 'unregistered' ? null : hashDeviceToken(token), simulated ? 1 : 0]
  );
  return { id: result.insertId, uid, token };
}

async function insertStudent(pool, n, status = 'active') {
  const [result] = await pool.query(
    'INSERT INTO students (admission_number, first_name, last_name, status) VALUES (?, ?, ?, ?)',
    [`ADM-${n}`, `First${n}`, `Last${n}`, status]
  );
  return result.insertId;
}

async function enroll(pool, { studentId, deviceId, slot }) {
  await pool.query(
    `INSERT INTO fingerprint_enrollments
       (student_id, device_id, sensor_template_id, finger, status, is_simulated, enrolled_at)
     VALUES (?, ?, ?, 'right_index', 'active', 1, NOW())`,
    [studentId, deviceId, slot]
  );
}

/** An open session whose window spans now (by default), with the given roster. */
async function openSession(pool, { roster, startsAt = new Date(Date.now() - 10 * MINUTE), opensAt, closesAt, lateAfter = null, status = 'open' }) {
  const [classResult] = await pool.query(
    `INSERT INTO classes (code, name, academic_year) VALUES (?, ?, '2026/2027')`,
    [`C${crypto.randomInt(1e9)}`, `Class ${crypto.randomInt(1e9)}`]
  );
  const [result] = await pool.query(
    `INSERT INTO attendance_sessions
       (session_type, title, class_id, starts_at, ends_at, checkin_opens_at, checkin_closes_at,
        late_after_minutes, status, created_by)
     VALUES ('class', 'Test session', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [classResult.insertId, startsAt, new Date(startsAt.getTime() + 120 * MINUTE),
      opensAt || new Date(startsAt.getTime() - 15 * MINUTE),
      closesAt || new Date(startsAt.getTime() + 60 * MINUTE), lateAfter, status, adminId]
  );
  for (const studentId of roster) {
    await pool.query('INSERT INTO session_roster (session_id, student_id) VALUES (?, ?)', [result.insertId, studentId]);
  }
  return result.insertId;
}

test.beforeEach(async () => {
  await truncate(...DATA_TABLES);
  const pool = getPool();
  device = await insertDevice(pool, { uid: 'WOKWI-ESP32-01' });
  students = [];
  for (const slot of [1, 2, 3]) {
    const id = await insertStudent(pool, slot);
    await enroll(pool, { studentId: id, deviceId: device.id, slot });
    students.push({ id, slot });
  }
});

function post(path, body, creds = device) {
  const req = request(app).post(`/api/v1/device${path}`).set('Content-Type', 'application/json');
  if (creds) req.set('X-Device-Id', creds.uid).set('Authorization', `Bearer ${creds.token}`);
  return req.send(body);
}

function scan(slot, extra = {}) {
  return { eventId: crypto.randomUUID(), sensorTemplateId: slot, matchScore: 120, scannedAt: new Date().toISOString(), firmwareVersion: '0.1.0', ...extra };
}

async function countRows(table) {
  const [rows] = await getPool().query(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(rows[0].n);
}

// --- Authentication ---------------------------------------------------------

test('device API rejects missing, unknown and wrong credentials with the same 401', async () => {
  const missing = await post('/heartbeat', {}, null);
  const unknown = await post('/heartbeat', {}, { uid: 'NOPE-0001', token: device.token });
  const wrong = await post('/heartbeat', {}, { uid: device.uid, token: generateDeviceToken() });
  const idOnly = await request(app).post('/api/v1/device/heartbeat').set('X-Device-Id', device.uid).send({});

  for (const res of [missing, unknown, wrong, idOnly]) {
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'DEVICE_UNAUTHENTICATED');
  }
  assert.deepEqual(unknown.body, wrong.body, 'unknown id and wrong token must be indistinguishable');
});

test('a disabled device is refused even with its valid token', async () => {
  await getPool().query(`UPDATE devices SET registration_status = 'disabled' WHERE id = ?`, [device.id]);
  const res = await post('/heartbeat', {});
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'DEVICE_DISABLED');
});

test('device routes need no session cookie or CSRF token', async () => {
  const res = await post('/heartbeat', {});
  assert.equal(res.status, 200);
  assert.equal(res.headers['set-cookie'], undefined, 'device API must not create staff sessions');
});

// --- Heartbeat ----------------------------------------------------------------

test('heartbeat marks the device seen and returns server time', async () => {
  const before = Date.now();
  const res = await post('/heartbeat', { firmwareVersion: '0.1.0', uptimeSeconds: 42, wifiRssi: -60, queuedEvents: 0 });
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.ok(res.body.data.serverEpochMs >= before);
  assert.ok(res.body.data.heartbeatIntervalSeconds > 0);
  assert.ok(res.body.data.heartbeatIntervalSeconds < config.devices.onlineTimeoutSeconds);
  assert.equal(res.body.data.device.uid, device.uid);

  const [rows] = await getPool().query('SELECT last_seen_at, firmware_version, last_ip FROM devices WHERE id = ?', [device.id]);
  assert.ok(rows[0].last_seen_at, 'last_seen_at set');
  assert.equal(rows[0].firmware_version, '0.1.0');
  assert.ok(rows[0].last_ip);
});

test('heartbeat validates its body', async () => {
  const res = await post('/heartbeat', { wifiRssi: 30 });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
});

// --- Attendance events ----------------------------------------------------------

test('a valid scan in an open session is recorded once (201)', async () => {
  const sessionId = await openSession(getPool(), { roster: students.map((s) => s.id) });
  const event = scan(1);
  const res = await post('/attendance-events', event);

  assert.equal(res.status, 201);
  assert.equal(res.body.data.outcome, 'recorded');
  assert.equal(res.body.data.eventId, event.eventId);
  assert.equal(res.body.data.student.id, students[0].id);
  assert.equal(res.body.data.session.id, sessionId);
  assert.equal(res.body.data.attendance.status, 'present');
  assert.equal(res.body.data.timeSource, 'device');

  const [records] = await getPool().query('SELECT status, source, device_id, device_event_id FROM attendance_records');
  assert.equal(records.length, 1);
  assert.equal(records[0].source, 'simulation', 'a simulated device records simulation-sourced attendance');
  const [events] = await getPool().query('SELECT id, outcome, student_id, session_id, is_simulated FROM device_events');
  assert.equal(events[0].outcome, 'recorded');
  assert.equal(records[0].device_event_id, events[0].id);
  assert.equal(events[0].is_simulated, 1);
});

test('re-sending the same event id is a safe retry: 200 duplicate_event, nothing new stored', async () => {
  await openSession(getPool(), { roster: students.map((s) => s.id) });
  const event = scan(2);
  const first = await post('/attendance-events', event);
  const retry = await post('/attendance-events', event);

  assert.equal(first.status, 201);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.data.outcome, 'duplicate_event');
  assert.equal(retry.body.data.originalOutcome, 'recorded');
  assert.equal(retry.body.data.student.id, students[1].id);
  assert.equal(retry.body.data.attendance.status, 'present');
  assert.equal(await countRows('attendance_records'), 1);
  assert.equal(await countRows('device_events'), 1);
});

test('concurrent submissions of one event id create exactly one record', async () => {
  await openSession(getPool(), { roster: students.map((s) => s.id) });
  const event = scan(1);
  const results = await Promise.all(Array.from({ length: 6 }, () => post('/attendance-events', event)));
  const outcomes = results.map((r) => r.body.data.outcome).sort();

  assert.deepEqual(outcomes.filter((o) => o === 'recorded'), ['recorded']);
  assert.equal(outcomes.filter((o) => o === 'duplicate_event').length, 5);
  assert.equal(await countRows('attendance_records'), 1);
  assert.equal(await countRows('device_events'), 1);
});

test('a second scan by the same student (new event id) is already_recorded', async () => {
  await openSession(getPool(), { roster: students.map((s) => s.id) });
  await post('/attendance-events', scan(3));
  const again = await post('/attendance-events', scan(3));

  assert.equal(again.status, 200);
  assert.equal(again.body.data.outcome, 'already_recorded');
  assert.equal(again.body.data.attendance.status, 'present');
  assert.equal(await countRows('attendance_records'), 1);
  assert.equal(await countRows('device_events'), 2, 'every scan is logged');
});

test('a scan after the late threshold is recorded as late', async () => {
  await openSession(getPool(), { roster: [students[0].id], startsAt: new Date(Date.now() - 30 * MINUTE), lateAfter: 10 });
  const res = await post('/attendance-events', scan(1));
  assert.equal(res.status, 201);
  assert.equal(res.body.data.attendance.status, 'late');
});

test('a buffered scan keeps its original time', async () => {
  await openSession(getPool(), { roster: [students[0].id], startsAt: new Date(Date.now() - 40 * MINUTE), lateAfter: 15 });
  const scannedAt = new Date(Date.now() - 35 * MINUTE); // scanned on time, delivered 35 minutes later
  const res = await post('/attendance-events', scan(1, { scannedAt: scannedAt.toISOString() }));

  assert.equal(res.status, 201);
  assert.equal(res.body.data.attendance.status, 'present', 'judged by when it was scanned, not when it arrived');
  const [rows] = await getPool().query('SELECT recorded_at FROM attendance_records');
  assert.equal(Math.floor(rows[0].recorded_at.getTime() / 1000), Math.floor(scannedAt.getTime() / 1000));
});

test('without a device clock the server receive time is used', async () => {
  await openSession(getPool(), { roster: [students[0].id] });
  const res = await post('/attendance-events', scan(1, { scannedAt: null }));
  assert.equal(res.status, 201);
  assert.equal(res.body.data.timeSource, 'server');
});

test('business rejections are stored and answered with 422 and their outcome', async () => {
  const pool = getPool();
  const cases = [];

  // Unknown slot.
  cases.push(['unknown_fingerprint', await post('/attendance-events', scan(99))]);
  // No session open at all.
  cases.push(['no_active_session', await post('/attendance-events', scan(1))]);
  // An open session exists, but this student is not on its roster.
  await openSession(pool, { roster: [students[0].id] });
  cases.push(['not_eligible', await post('/attendance-events', scan(2))]);
  // The student's session exists but the scan is before its check-in window.
  cases.push(['outside_window', await post('/attendance-events', scan(1, { scannedAt: new Date(Date.now() - 60 * MINUTE).toISOString() }))]);

  for (const [expected, res] of cases) {
    assert.equal(res.status, 422, expected);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, expected.toUpperCase());
    assert.equal(res.body.error.details.outcome, expected);
  }
  const [events] = await pool.query('SELECT outcome FROM device_events ORDER BY id');
  assert.deepEqual(events.map((e) => e.outcome), cases.map(([expected]) => expected));
  assert.equal(await countRows('attendance_records'), 0);
});

test('a retried rejection returns the stored outcome instead of re-deciding', async () => {
  const event = scan(1);
  const first = await post('/attendance-events', event); // no session yet
  await openSession(getPool(), { roster: [students[0].id] });
  const retry = await post('/attendance-events', event);

  assert.equal(first.status, 422);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.data.outcome, 'duplicate_event');
  assert.equal(retry.body.data.originalOutcome, 'no_active_session');
  assert.equal(await countRows('attendance_records'), 0);
});

test('an inactive student is rejected', async () => {
  await getPool().query(`UPDATE students SET status = 'inactive' WHERE id = ?`, [students[0].id]);
  await openSession(getPool(), { roster: [students[0].id] });
  const res = await post('/attendance-events', scan(1));
  assert.equal(res.status, 422);
  assert.equal(res.body.data, undefined);
  assert.equal(res.body.error.details.outcome, 'inactive_student');
});

test('two sessions accepting the same student at once are ambiguous', async () => {
  await openSession(getPool(), { roster: [students[0].id] });
  await openSession(getPool(), { roster: [students[0].id] });
  const res = await post('/attendance-events', scan(1));
  assert.equal(res.status, 422);
  assert.equal(res.body.error.details.outcome, 'ambiguous_session');
});

test('a device bound to a session only records for that session', async () => {
  const pool = getPool();
  const other = await openSession(pool, { roster: [students[0].id] });
  const bound = await openSession(pool, { roster: [students[1].id] });
  await pool.query('UPDATE devices SET current_session_id = ? WHERE id = ?', [bound, device.id]);

  const onBound = await post('/attendance-events', scan(2));
  const offBound = await post('/attendance-events', scan(1));
  assert.equal(onBound.status, 201);
  assert.equal(onBound.body.data.session.id, bound);
  assert.equal(offBound.status, 422);
  assert.equal(offBound.body.error.details.outcome, 'not_eligible');
  assert.equal(offBound.body.error.details.session.id, bound, 'judged against the bound session, not session ' + other);
});

test('scans older than the maximum age are not counted', async () => {
  await openSession(getPool(), { roster: [students[0].id] });
  const old = new Date(Date.now() - (config.devices.maxEventAgeHours + 1) * 3600 * 1000);
  const res = await post('/attendance-events', scan(1, { scannedAt: old.toISOString() }));
  assert.equal(res.status, 422);
  assert.equal(res.body.error.details.outcome, 'outside_window');
  assert.equal(await countRows('attendance_records'), 0);
});

test('malformed events are rejected with 400 and not stored', async () => {
  const bad = [
    { sensorTemplateId: 1 },                                   // no event id
    { eventId: 'not-a-uuid', sensorTemplateId: 1 },
    { eventId: crypto.randomUUID(), sensorTemplateId: -1 },
    { eventId: crypto.randomUUID(), sensorTemplateId: 1, scannedAt: 'yesterday' },
  ];
  for (const body of bad) {
    const res = await post('/attendance-events', body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  }
  assert.equal(await countRows('device_events'), 0);
});

test('event ids are scoped per device', async () => {
  const pool = getPool();
  const second = await insertDevice(pool, { uid: 'WOKWI-ESP32-02' });
  await enroll(pool, { studentId: students[0].id, deviceId: second.id, slot: 7 });
  await openSession(pool, { roster: [students[0].id, students[1].id] });

  const eventId = crypto.randomUUID();
  const a = await post('/attendance-events', scan(2, { eventId }));
  const b = await post('/attendance-events', scan(7, { eventId }), second);
  assert.equal(a.body.data.outcome, 'recorded');
  assert.equal(b.body.data.outcome, 'recorded');
});

// --- Effective time rules (unit) ---------------------------------------------------

test('resolveEffectiveTime clamps future device clocks to the receive time', () => {
  const received = new Date('2026-12-10T08:00:00Z');
  const slightlyAhead = resolveEffectiveTime(new Date('2026-12-10T08:00:30Z'), received);
  const farAhead = resolveEffectiveTime(new Date('2026-12-10T09:00:00Z'), received);
  const behind = resolveEffectiveTime(new Date('2026-12-10T07:59:00Z'), received);

  assert.equal(slightlyAhead.at.getTime(), received.getTime());
  assert.equal(farAhead.at.getTime(), received.getTime());
  assert.equal(farAhead.source, 'server');
  assert.equal(behind.at.toISOString(), '2026-12-10T07:59:00.000Z');
  assert.equal(behind.source, 'device');
});
