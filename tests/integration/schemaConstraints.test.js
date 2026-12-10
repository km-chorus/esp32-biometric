'use strict';

/**
 * The database is the last line of defence for data integrity. These tests
 * prove the constraints hold even if application code has a bug.
 */

require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const { resetDatabase, isCheckViolation } = require('../helpers/database');
const { getPool, closePool } = require('../../src/config/database');

let pool;
let userId;
let classId;
let otherClassId;
let deviceId;

async function insertStudent(admissionNumber) {
  const [result] = await pool.query(
    'INSERT INTO students (admission_number, first_name, last_name) VALUES (?, ?, ?)',
    [admissionNumber, 'Test', 'Student']
  );
  return result.insertId;
}

async function insertClassSession() {
  const [result] = await pool.query(
    `INSERT INTO attendance_sessions
       (session_type, title, class_id, starts_at, ends_at, checkin_opens_at, checkin_closes_at, created_by)
     VALUES ('class', 'Maths', ?, '2026-12-10 08:00:00', '2026-12-10 09:00:00',
             '2026-12-10 07:45:00', '2026-12-10 09:00:00', ?)`,
    [classId, userId]
  );
  return result.insertId;
}

test.before(async () => {
  await resetDatabase();
  pool = getPool();
  const [[role]] = await pool.query("SELECT id FROM roles WHERE name = 'administrator'");
  [{ insertId: userId }] = await pool.query(
    "INSERT INTO users (role_id, full_name, email, password_hash) VALUES (?, 'Admin', 'admin@example.test', 'x')",
    [role.id]
  );
  [{ insertId: classId }] = await pool.query(
    "INSERT INTO classes (code, name, academic_year) VALUES ('F1A', 'Form 1A', '2026/2027')"
  );
  [{ insertId: otherClassId }] = await pool.query(
    "INSERT INTO classes (code, name, academic_year) VALUES ('F1B', 'Form 1B', '2026/2027')"
  );
  [{ insertId: deviceId }] = await pool.query(
    "INSERT INTO devices (device_uid, registration_status, token_hash) VALUES ('ESP32-TEST', 'active', REPEAT('a', 64))"
  );
});

test.after(closePool);

test('student admission numbers are unique', async () => {
  await insertStudent('ADM-001');
  await assert.rejects(insertStudent('ADM-001'), { code: 'ER_DUP_ENTRY' });
});

test('a student has at most one current class, but keeps history', async () => {
  const studentId = await insertStudent('ADM-100');
  const assign = (cls) =>
    pool.query('INSERT INTO student_classes (student_id, class_id) VALUES (?, ?)', [studentId, cls]);

  await assign(classId);
  await assert.rejects(assign(otherClassId), { code: 'ER_DUP_ENTRY' });

  await pool.query('UPDATE student_classes SET ended_at = NOW() WHERE student_id = ?', [studentId]);
  await assign(otherClassId);

  const [rows] = await pool.query('SELECT COUNT(*) AS n FROM student_classes WHERE student_id = ?', [studentId]);
  assert.equal(rows[0].n, 2);
});

test('a student gets only one attendance record per session', async () => {
  const studentId = await insertStudent('ADM-200');
  const sessionId = await insertClassSession();
  const record = () =>
    pool.query(
      `INSERT INTO attendance_records (session_id, student_id, status, recorded_at, source, recorded_by)
       VALUES (?, ?, 'present', NOW(), 'manual', ?)`,
      [sessionId, studentId, userId]
    );
  await record();
  await assert.rejects(record(), { code: 'ER_DUP_ENTRY' });
});

test('the same device event cannot be stored twice', async () => {
  const insertEvent = () =>
    pool.query(
      `INSERT INTO device_events (event_uid, reported_device_uid, device_id, event_type)
       VALUES ('11111111-1111-4111-8111-111111111111', 'ESP32-TEST', ?, 'attendance_scan')`,
      [deviceId]
    );
  await insertEvent();
  await assert.rejects(insertEvent(), { code: 'ER_DUP_ENTRY' });
});

test('scan-sourced attendance must reference its device event', async () => {
  const studentId = await insertStudent('ADM-300');
  const sessionId = await insertClassSession();
  await assert.rejects(
    pool.query(
      `INSERT INTO attendance_records (session_id, student_id, status, recorded_at, source)
       VALUES (?, ?, 'present', NOW(), 'device')`,
      [sessionId, studentId]
    ),
    isCheckViolation
  );
});

test('a class session must reference a class', async () => {
  await assert.rejects(
    pool.query(
      `INSERT INTO attendance_sessions
         (session_type, title, starts_at, ends_at, checkin_opens_at, checkin_closes_at, created_by)
       VALUES ('class', 'No class', '2026-12-10 08:00:00', '2026-12-10 09:00:00',
               '2026-12-10 07:45:00', '2026-12-10 09:00:00', ?)`,
      [userId]
    ),
    isCheckViolation
  );
});

test('a session cannot end before it starts', async () => {
  await assert.rejects(
    pool.query(
      `INSERT INTO attendance_sessions
         (session_type, title, starts_at, ends_at, checkin_opens_at, checkin_closes_at, created_by)
       VALUES ('other', 'Backwards', '2026-12-10 09:00:00', '2026-12-10 08:00:00',
               '2026-12-10 07:45:00', '2026-12-10 09:00:00', ?)`,
      [userId]
    ),
    isCheckViolation
  );
});

test('an active sensor slot belongs to one enrollment; revoking frees it', async () => {
  const first = await insertStudent('ADM-400');
  const second = await insertStudent('ADM-401');
  const enroll = (studentId) =>
    pool.query(
      `INSERT INTO fingerprint_enrollments (student_id, device_id, sensor_template_id, finger, status, enrolled_at)
       VALUES (?, ?, 7, 'right_index', 'active', NOW())`,
      [studentId, deviceId]
    );

  const [{ insertId: enrollmentId }] = await enroll(first);
  await assert.rejects(enroll(second), { code: 'ER_DUP_ENTRY' });

  await pool.query(
    "UPDATE fingerprint_enrollments SET status = 'revoked', revoked_at = NOW() WHERE id = ?",
    [enrollmentId]
  );
  await enroll(second);
});

test('an active device must have a credential', async () => {
  await assert.rejects(
    pool.query("INSERT INTO devices (device_uid, registration_status) VALUES ('ESP32-NOTOKEN', 'active')"),
    isCheckViolation
  );
});

test('an attendance correction requires a reason and an actual change', async () => {
  const studentId = await insertStudent('ADM-500');
  const sessionId = await insertClassSession();
  const [{ insertId: recordId }] = await pool.query(
    `INSERT INTO attendance_records (session_id, student_id, status, recorded_at, source, recorded_by)
     VALUES (?, ?, 'absent', NOW(), 'manual', ?)`,
    [sessionId, studentId, userId]
  );
  const adjust = (from, to, reason) =>
    pool.query(
      `INSERT INTO attendance_adjustments (attendance_record_id, previous_status, new_status, reason, adjusted_by)
       VALUES (?, ?, ?, ?, ?)`,
      [recordId, from, to, reason, userId]
    );

  await assert.rejects(adjust('absent', 'absent', 'No change'), isCheckViolation);
  await assert.rejects(adjust('absent', 'present', '  '), isCheckViolation);
  await adjust('absent', 'present', 'Scanner fault confirmed by invigilator');
});
