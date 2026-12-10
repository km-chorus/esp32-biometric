'use strict';

require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { resetDatabase, truncate } = require('../helpers/database');
const { createUser, signIn } = require('../helpers/users');
const { closePool, getPool } = require('../../src/config/database');
const { config } = require('../../src/config/environment');
const { createSessionMiddleware } = require('../../src/config/session');
const { createApp } = require('../../src/app');
const { zonedDayRange } = require('../../src/utils/time');
const dashboardService = require('../../src/modules/dashboard/dashboard.service');

let app;
let sessionStore;
let adminId;
let agent;

const DATA_TABLES = [
  'attendance_records', 'device_events', 'session_roster', 'attendance_sessions',
  'devices', 'student_classes', 'students', 'classes',
];

const ENDPOINTS = [
  '/api/v1/dashboard/overview',
  '/api/v1/dashboard/recent-attendance',
  '/api/v1/dashboard/attendance-trend',
  '/api/v1/dashboard/devices',
  '/api/v1/dashboard/notifications',
];

test.before(async () => {
  await resetDatabase();
  const session = createSessionMiddleware();
  sessionStore = session.sessionStore;
  app = createApp({ sessionMiddleware: session.sessionMiddleware });
  adminId = await createUser({ email: 'admin@example.test' });
  agent = request.agent(app);
  await signIn(agent, 'admin@example.test');
});

test.beforeEach(async () => {
  await truncate(...DATA_TABLES);
});

test.after(async () => {
  await sessionStore.close();
  await closePool();
});

const MINUTE = 60 * 1000;

async function insertSession(pool, { title, classId, startsAt, checkinClosesAt, status }) {
  const [result] = await pool.query(
    `INSERT INTO attendance_sessions
       (session_type, title, class_id, starts_at, ends_at, checkin_opens_at, checkin_closes_at, status, created_by)
     VALUES ('class', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [title, classId, startsAt, new Date(startsAt.getTime() + 60 * MINUTE),
      new Date(startsAt.getTime() - 15 * MINUTE), checkinClosesAt, status, adminId]
  );
  return result.insertId;
}

async function record(pool, sessionId, studentId, status, recordedAt) {
  await pool.query(
    `INSERT INTO attendance_records (session_id, student_id, status, recorded_at, source, recorded_by)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [sessionId, studentId, status, recordedAt, status === 'absent' ? 'system' : 'manual', status === 'absent' ? null : adminId]
  );
}

/**
 * Today:
 *   A (check-in closed): roster 4 → 1 present, 1 late, 2 never scanned (absent)
 *   B (check-in open):   roster 3 → 1 present, 2 still to check in (not absent)
 *   C cancelled:         ignored
 * Three days ago:
 *   D (closed):          roster 2 → 1 present, 1 recorded absent
 */
async function seedScenario() {
  const pool = getPool();
  const now = new Date();
  const today = zonedDayRange(now, config.app.timezone);

  const [classA] = await pool.query("INSERT INTO classes (code, name, academic_year) VALUES ('F1A', 'Form 1A', '2026/2027')");
  const [classB] = await pool.query("INSERT INTO classes (code, name, academic_year) VALUES ('F2B', 'Form 2B', '2026/2027')");
  await pool.query("INSERT INTO classes (code, name, academic_year, is_active) VALUES ('OLD', 'Old', '2019/2020', 0)");

  const students = [];
  for (let i = 0; i < 9; i += 1) {
    const [s] = await pool.query('INSERT INTO students (admission_number, first_name, last_name) VALUES (?, ?, ?)',
      [`ADM${100 + i}`, `First${i}`, `Last${i}`]);
    students.push(s.insertId);
    await pool.query('INSERT INTO student_classes (student_id, class_id) VALUES (?, ?)', [s.insertId, i < 4 ? classA.insertId : classB.insertId]);
  }
  await pool.query("INSERT INTO students (admission_number, first_name, last_name, status) VALUES ('GONE', 'In', 'Active', 'inactive')");

  const startToday = new Date(today.start.getTime() + 1000);
  const a = await insertSession(pool, { title: 'Session A', classId: classA.insertId, startsAt: startToday, checkinClosesAt: new Date(now.getTime() - 1000), status: 'open' });
  const b = await insertSession(pool, { title: 'Session B', classId: classB.insertId, startsAt: startToday, checkinClosesAt: new Date(now.getTime() + 30 * MINUTE), status: 'open' });
  const c = await insertSession(pool, { title: 'Session C', classId: classA.insertId, startsAt: startToday, checkinClosesAt: new Date(now.getTime() - 1000), status: 'cancelled' });
  const threeDaysAgo = new Date(today.start.getTime() - 3 * 24 * 60 * MINUTE + 9 * 60 * MINUTE);
  const d = await insertSession(pool, { title: 'Session D', classId: classA.insertId, startsAt: threeDaysAgo, checkinClosesAt: new Date(threeDaysAgo.getTime() + 30 * MINUTE), status: 'closed' });

  const roster = async (sessionId, ids) => {
    for (const id of ids) await pool.query('INSERT INTO session_roster (session_id, student_id) VALUES (?, ?)', [sessionId, id]);
  };
  await roster(a, students.slice(0, 4));
  await roster(b, students.slice(4, 7));
  await roster(c, students.slice(0, 4));
  await roster(d, students.slice(0, 2));

  await record(pool, a, students[0], 'present', new Date(now.getTime() - 3 * MINUTE));
  await record(pool, a, students[1], 'late', new Date(now.getTime() - 2 * MINUTE));
  await record(pool, b, students[4], 'present', new Date(now.getTime() - 1 * MINUTE));
  await record(pool, c, students[2], 'present', new Date(now.getTime() - 4 * MINUTE)); // cancelled session
  await record(pool, d, students[0], 'present', threeDaysAgo);
  await record(pool, d, students[1], 'absent', new Date(threeDaysAgo.getTime() + 60 * MINUTE));

  return { classA: classA.insertId, students };
}

async function seedDevices() {
  const pool = getPool();
  await pool.query(`INSERT INTO devices (device_uid, name, location, registration_status, token_hash, last_seen_at, firmware_version) VALUES
    ('ESP32-ON',   'Main gate',  'Block A', 'active', REPEAT('a', 64), UTC_TIMESTAMP(), '0.1.0'),
    ('ESP32-OFF',  'Exam hall',  'Hall 2',  'active', REPEAT('b', 64), UTC_TIMESTAMP() - INTERVAL 1 HOUR, '0.1.0'),
    ('ESP32-NEW',  'Library',    NULL,      'active', REPEAT('c', 64), NULL, NULL)`);
  await pool.query("INSERT INTO devices (device_uid, registration_status, last_seen_at) VALUES ('ESP32-PENDING', 'unregistered', UTC_TIMESTAMP())");
  await pool.query("INSERT INTO devices (device_uid, name, registration_status) VALUES ('ESP32-DIS', 'Old reader', 'disabled')");
  await pool.query(`INSERT INTO device_events (event_uid, reported_device_uid, event_type, sensor_template_id, outcome) VALUES
    (UUID(), 'ESP32-ON', 'attendance_scan', 5, 'unknown_fingerprint'),
    (UUID(), 'ESP32-ON', 'attendance_scan', 6, 'unknown_fingerprint'),
    (UUID(), 'ESP32-ON', 'attendance_scan', 7, 'recorded')`);
}

// ---- Access ----

test('every dashboard endpoint requires a signed-in user', async () => {
  for (const url of ENDPOINTS) {
    const res = await request(app).get(url);
    assert.equal(res.status, 401, url);
    assert.equal(res.body.error.code, 'UNAUTHENTICATED', url);
  }
});

test('the overview page renders the shell with breadcrumbs-capable top bar and panels', async () => {
  const res = await agent.get('/');
  assert.equal(res.status, 200);
  assert.match(res.text, /<h1 class="app-page-title">Overview<\/h1>/);
  assert.match(res.text, /aria-label="Notifications"/);
  for (const name of ['overview', 'trend', 'devices', 'recent']) {
    assert.match(res.text, new RegExp(`data-panel="${name}"`), name);
  }
  assert.match(res.text, /\/static\/js\/charts\.js/);
});

// ---- Empty database ----

test('an empty database gives zeros, nulls and empty lists', async () => {
  const overview = (await agent.get('/api/v1/dashboard/overview')).body.data;
  assert.deepEqual(overview.totals, { students: 0, classes: 0 });
  assert.equal(overview.today.sessions, 0);
  assert.equal(overview.today.attendanceRate, null, 'no data is not 0%');

  const trend = (await agent.get('/api/v1/dashboard/attendance-trend')).body.data;
  assert.equal(trend.days, 14);
  assert.equal(trend.points.length, 14);
  assert.equal(trend.daysWithSessions, 0);
  assert.equal(trend.attendanceRate, null);
  assert.ok(trend.points.every((p) => p.attendanceRate === null));

  const devices = (await agent.get('/api/v1/dashboard/devices')).body.data;
  assert.deepEqual(devices.items, []);
  assert.equal(devices.counts.total, 0);

  assert.deepEqual((await agent.get('/api/v1/dashboard/recent-attendance')).body.data.items, []);
  const notifications = (await agent.get('/api/v1/dashboard/notifications')).body.data;
  assert.equal(notifications.count, 0);
  assert.deepEqual(notifications.items, []);
});

// ---- Statistics ----

test('overview applies the counting rules', async () => {
  await seedScenario();
  const res = await agent.get('/api/v1/dashboard/overview');
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  const data = res.body.data;

  assert.deepEqual(data.totals, { students: 9, classes: 2 }, 'inactive students and classes excluded');
  assert.equal(data.today.sessions, 2, 'cancelled session excluded');
  assert.equal(data.today.present, 2);
  assert.equal(data.today.late, 1);
  assert.equal(data.today.absent, 2, 'unscanned students count as absent once check-in has closed');
  assert.equal(data.today.awaiting, 2, 'students whose check-in is still open are not absent');
  assert.equal(data.today.attendanceRate, 60, '(2 + 1) / (2 + 1 + 2)');
});

test('the trend buckets sessions by day and leaves days without sessions empty', async () => {
  await seedScenario();
  const data = (await agent.get('/api/v1/dashboard/attendance-trend?days=7')).body.data;
  assert.equal(data.points.length, 7);
  assert.equal(data.daysWithSessions, 2);

  const today = data.points[6];
  assert.deepEqual(
    { sessions: today.sessions, present: today.present, late: today.late, absent: today.absent, rate: today.attendanceRate },
    { sessions: 2, present: 2, late: 1, absent: 2, rate: 60 }
  );
  const earlier = data.points[3];
  assert.deepEqual(
    { sessions: earlier.sessions, present: earlier.present, absent: earlier.absent, rate: earlier.attendanceRate },
    { sessions: 1, present: 1, absent: 1, rate: 50 }
  );
  assert.equal(data.points[0].attendanceRate, null);
  assert.equal(data.attendanceRate, 57.1, '(3 + 1) / 7, one decimal');
});

test('the trend range is validated', async () => {
  for (const days of ['10', '0', 'abc', '365']) {
    const res = await agent.get(`/api/v1/dashboard/attendance-trend?days=${days}`);
    assert.equal(res.status, 400, days);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  }
  assert.equal((await agent.get('/api/v1/dashboard/attendance-trend?days=30')).body.data.points.length, 30);
});

// ---- Recent attendance ----

test('recent attendance lists the newest records with student, class and session', async () => {
  await seedScenario();
  const data = (await agent.get('/api/v1/dashboard/recent-attendance?limit=3')).body.data;
  assert.equal(data.items.length, 3);
  const [newest] = data.items;
  assert.equal(newest.status, 'present');
  assert.deepEqual(newest.student, { id: newest.student.id, name: 'First4 Last4', admissionNumber: 'ADM104' });
  assert.equal(newest.className, 'Form 2B');
  assert.equal(newest.session.title, 'Session B');
  const times = data.items.map((i) => new Date(i.recordedAt).getTime());
  assert.deepEqual(times, [...times].sort((x, y) => y - x), 'newest first');
});

test('the recent attendance limit is validated', async () => {
  for (const limit of ['0', '51', 'x']) {
    assert.equal((await agent.get(`/api/v1/dashboard/recent-attendance?limit=${limit}`)).status, 400, limit);
  }
});

// ---- Devices and notifications ----

test('device status is derived from registration and last communication', async () => {
  await seedDevices();
  const data = (await agent.get('/api/v1/dashboard/devices')).body.data;
  assert.deepEqual(data.counts, { total: 5, active: 3, online: 1, offline: 1, neverSeen: 1, pending: 1, disabled: 1 });

  const status = Object.fromEntries(data.items.map((d) => [d.uid, d.status]));
  assert.deepEqual(status, {
    'ESP32-ON': 'online', 'ESP32-OFF': 'offline', 'ESP32-NEW': 'never_seen', 'ESP32-PENDING': 'pending', 'ESP32-DIS': 'disabled',
  });
  assert.equal(data.items[0].registration, undefined, 'no internal fields leak');
  assert.ok(data.items.slice(0, 3).every((d) => ['online', 'offline', 'never_seen'].includes(d.status)), 'active devices first');
  const online = data.items.find((d) => d.uid === 'ESP32-ON');
  assert.equal(online.statusLabel, 'Online');
  assert.ok(online.lastSeenAt);
  assert.equal(data.items.find((d) => d.uid === 'ESP32-NEW').lastSeenAt, null);
  assert.ok(!JSON.stringify(data).includes('token'), 'device tokens are never exposed');
});

test('notifications report offline devices, pending registrations and rejected scans', async () => {
  await seedDevices();
  const data = (await agent.get('/api/v1/dashboard/notifications')).body.data;
  const byId = Object.fromEntries(data.items.map((i) => [i.id, i]));
  assert.equal(data.count, 4);
  assert.equal(byId['devices-offline'].severity, 'critical');
  assert.equal(byId['devices-offline'].title, '1 device offline');
  assert.equal(byId['devices-never-seen'].severity, 'warning');
  assert.equal(byId['devices-pending'].severity, 'info');
  assert.equal(byId['scans-rejected'].title, '2 scans rejected in the last 24 hours');
  assert.match(byId['scans-rejected'].detail, /2 unknown fingerprint/);
});

// ---- Pure counting rule ----

test('sessionFigures: absent only after the check-in window closes', () => {
  const now = new Date('2026-12-10T10:00:00Z');
  const row = { present_count: 3, late_count: 1, absent_count: 0, roster_count: 10 };
  assert.deepEqual(
    dashboardService.sessionFigures({ ...row, checkin_closes_at: new Date('2026-12-10T10:30:00Z') }, now),
    { present: 3, late: 1, absent: 0, awaiting: 6 }
  );
  assert.deepEqual(
    dashboardService.sessionFigures({ ...row, checkin_closes_at: new Date('2026-12-10T09:30:00Z') }, now),
    { present: 3, late: 1, absent: 6, awaiting: 0 }
  );
  // Absences already written at close are not double-counted.
  assert.deepEqual(
    dashboardService.sessionFigures({ ...row, absent_count: 6, checkin_closes_at: new Date('2026-12-10T09:30:00Z') }, now),
    { present: 3, late: 1, absent: 6, awaiting: 0 }
  );
});
