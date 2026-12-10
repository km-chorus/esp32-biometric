'use strict';

/**
 * DEVELOPMENT ONLY. Prepares the data the Wokwi button simulation needs:
 * a demo class with three students enrolled in sensor slots 1, 2 and 3 of
 * the given device, and an open attendance session (with those students
 * on its roster) that accepts check-ins from now.
 *
 * Safe to re-run: existing demo students and enrollments are reused, and
 * earlier open demo sessions are closed before a fresh one is opened.
 * Student and session management screens come in later stages; this
 * script stands in for them.
 *
 * Usage: npm run seed:device-demo -- --device WOKWI-ESP32-01 [--minutes 120] [--late-after 15]
 */

const { parseArgs } = require('node:util');
const { getPool, withTransaction, closePool } = require('../config/database');
const { config } = require('../config/environment');
const devicesRepository = require('../modules/devices/devices.repository');

const CLASS = { code: 'SIM-LAB', name: 'Simulation Lab', academicYear: '2026/2027' };
const STUDENTS = [
  { slot: 1, admissionNumber: 'SIM-001', firstName: 'Amina', lastName: 'Otieno' },
  { slot: 2, admissionNumber: 'SIM-002', firstName: 'Brian', lastName: 'Mwangi' },
  { slot: 3, admissionNumber: 'SIM-003', firstName: 'Chloe', lastName: 'Wanjiru' },
];
const SESSION_TITLE = 'Wokwi simulation check-in';
const MINUTE = 60 * 1000;

async function idOf(tx, sql, params) {
  const [rows] = await tx.query(sql, params);
  return rows[0] ? rows[0].id : null;
}

async function ensureClass(tx) {
  const id = await idOf(tx, 'SELECT id FROM classes WHERE code = ?', [CLASS.code]);
  if (id) return id;
  const [result] = await tx.query(
    'INSERT INTO classes (code, name, academic_year, description) VALUES (?, ?, ?, ?)',
    [CLASS.code, CLASS.name, CLASS.academicYear, 'Demo class for the ESP32/Wokwi simulation.']
  );
  return result.insertId;
}

async function ensureStudent(tx, student, classId) {
  let id = await idOf(tx, 'SELECT id FROM students WHERE admission_number = ?', [student.admissionNumber]);
  if (!id) {
    const [result] = await tx.query(
      `INSERT INTO students (admission_number, first_name, last_name, status) VALUES (?, ?, ?, 'active')`,
      [student.admissionNumber, student.firstName, student.lastName]
    );
    id = result.insertId;
  } else {
    await tx.query(`UPDATE students SET status = 'active' WHERE id = ?`, [id]);
  }
  const current = await idOf(tx, 'SELECT id FROM student_classes WHERE student_id = ? AND ended_at IS NULL', [id]);
  if (!current) {
    await tx.query('INSERT INTO student_classes (student_id, class_id) VALUES (?, ?)', [id, classId]);
  }
  return id;
}

/** Makes `studentId` the only active enrollment in `slot` on the device. */
async function ensureEnrollment(tx, { deviceId, slot, studentId, adminId, now }) {
  const [rows] = await tx.query(
    `SELECT id, student_id FROM fingerprint_enrollments
      WHERE device_id = ? AND sensor_template_id = ? AND status = 'active'`,
    [deviceId, slot]
  );
  if (rows[0] && rows[0].student_id === studentId) return;
  if (rows[0]) {
    await tx.query(`UPDATE fingerprint_enrollments SET status = 'revoked', revoked_at = ? WHERE id = ?`, [now, rows[0].id]);
  }
  await tx.query(
    `UPDATE fingerprint_enrollments SET status = 'revoked', revoked_at = ?
      WHERE student_id = ? AND device_id = ? AND finger = 'right_index' AND status = 'active'`,
    [now, studentId, deviceId]
  );
  await tx.query(
    `INSERT INTO fingerprint_enrollments
       (student_id, device_id, sensor_template_id, finger, status, is_simulated, enrolled_by, enrolled_at)
     VALUES (?, ?, ?, 'right_index', 'active', 1, ?, ?)`,
    [studentId, deviceId, slot, adminId, now]
  );
}

async function main() {
  if (config.isProduction) throw new Error('Refusing to seed demo data in production.');

  const { values } = parseArgs({
    options: {
      device: { type: 'string' },
      minutes: { type: 'string', default: '120' },
      'late-after': { type: 'string', default: '15' },
    },
  });
  const minutes = Number(values.minutes);
  const lateAfter = Number(values['late-after']);
  if (!values.device) throw new Error('--device <uid> is required (register it first with npm run device:register).');
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 24 * 60) throw new Error('--minutes must be 5–1440.');
  if (!Number.isInteger(lateAfter) || lateAfter < 0) throw new Error('--late-after must be a whole number of minutes.');

  const pool = getPool();
  const device = await devicesRepository.findByUid(pool, values.device);
  if (!device) throw new Error(`No device ${values.device}. Register it first with npm run device:register.`);

  const [admins] = await pool.query(
    `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
      WHERE r.name = 'administrator' AND u.is_active = 1 ORDER BY u.id LIMIT 1`
  );
  if (!admins[0]) throw new Error('No active administrator. Run npm run create-admin first.');
  const adminId = admins[0].id;

  const summary = await withTransaction(async (tx) => {
    const now = new Date(Math.floor(Date.now() / MINUTE) * MINUTE);
    const classId = await ensureClass(tx);

    const students = [];
    for (const student of STUDENTS) {
      const id = await ensureStudent(tx, student, classId);
      await ensureEnrollment(tx, { deviceId: device.id, slot: student.slot, studentId: id, adminId, now });
      students.push({ ...student, id });
    }

    await tx.query(
      `UPDATE attendance_sessions SET status = 'closed', closed_at = ?
        WHERE title = ? AND status = 'open'`,
      [now, SESSION_TITLE]
    );
    const [session] = await tx.query(
      `INSERT INTO attendance_sessions
         (session_type, title, class_id, starts_at, ends_at, checkin_opens_at, checkin_closes_at,
          late_after_minutes, status, opened_at, created_by)
       VALUES ('class', ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
      [SESSION_TITLE, classId, now, new Date(now.getTime() + minutes * MINUTE),
        new Date(now.getTime() - 5 * MINUTE), new Date(now.getTime() + minutes * MINUTE),
        lateAfter, now, adminId]
    );
    for (const student of students) {
      await tx.query('INSERT INTO session_roster (session_id, student_id) VALUES (?, ?)', [session.insertId, student.id]);
    }
    return { sessionId: session.insertId, students, now, closes: new Date(now.getTime() + minutes * MINUTE) };
  });

  console.log(`Database ${config.database.name}, device ${device.device_uid} (id ${device.id})`);
  for (const s of summary.students) {
    console.log(`  Button ${s.slot} -> sensor slot ${s.slot} -> ${s.firstName} ${s.lastName} (${s.admissionNumber})`);
  }
  console.log(`Open session #${summary.sessionId} "${SESSION_TITLE}": check-in until ${summary.closes.toISOString()}, late after ${lateAfter} min.`);
}

main()
  .catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => closePool());
