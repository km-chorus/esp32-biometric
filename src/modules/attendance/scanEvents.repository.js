'use strict';

/**
 * SQL behind processScanEvent(): device events (the idempotency log),
 * enrollment lookup, session resolution and attendance records. No rules
 * here; the service decides what the rows mean.
 */

/**
 * Inserts the event with outcome 'processing'. Throws ER_DUP_ENTRY if this
 * device already submitted this event id (uq_device_events_uid).
 */
async function insertDeviceEvent(executor, event) {
  const [result] = await executor.query(
    `INSERT INTO device_events
       (event_uid, reported_device_uid, device_id, event_type, is_simulated,
        sensor_template_id, match_score, scanned_at, received_at, outcome, payload)
     VALUES (?, ?, ?, 'attendance_scan', ?, ?, ?, ?, ?, 'processing', ?)`,
    [
      event.eventUid, event.deviceUid, event.deviceId, event.isSimulated ? 1 : 0,
      event.sensorTemplateId, event.matchScore ?? null, event.scannedAt ?? null,
      event.receivedAt, JSON.stringify(event.payload),
    ]
  );
  return result.insertId;
}

/** The stored result of an earlier submission, with names for display. */
async function findDeviceEvent(executor, { deviceUid, eventUid }) {
  const [rows] = await executor.query(
    `SELECT e.id, e.event_uid, e.outcome, e.outcome_detail, e.received_at, e.effective_at,
            e.student_id, st.admission_number, st.first_name, st.last_name,
            e.session_id, se.title AS session_title,
            a.status AS attendance_status, a.recorded_at AS attendance_recorded_at
       FROM device_events e
       LEFT JOIN students st ON st.id = e.student_id
       LEFT JOIN attendance_sessions se ON se.id = e.session_id
       LEFT JOIN attendance_records a ON a.session_id = e.session_id AND a.student_id = e.student_id
      WHERE e.reported_device_uid = ? AND e.event_uid = ?`,
    [deviceUid, eventUid]
  );
  return rows[0] || null;
}

async function completeDeviceEvent(executor, id, { outcome, detail, effectiveAt, studentId, sessionId }) {
  await executor.query(
    `UPDATE device_events
        SET outcome = ?, outcome_detail = ?, effective_at = ?, student_id = ?, session_id = ?
      WHERE id = ?`,
    [outcome, detail ? String(detail).slice(0, 255) : null, effectiveAt ?? null, studentId ?? null, sessionId ?? null, id]
  );
}

/** The student enrolled in this sensor slot on this device, if any. */
async function findActiveEnrollment(executor, { deviceId, sensorTemplateId }) {
  const [rows] = await executor.query(
    `SELECT e.id AS enrollment_id, s.id AS student_id, s.admission_number,
            s.first_name, s.last_name, s.status AS student_status
       FROM fingerprint_enrollments e
       JOIN students s ON s.id = e.student_id
      WHERE e.device_id = ? AND e.sensor_template_id = ? AND e.status = 'active'`,
    [deviceId, sensorTemplateId]
  );
  return rows[0] || null;
}

const SESSION_COLUMNS = `s.id, s.title, s.status, s.starts_at, s.checkin_opens_at, s.checkin_closes_at,
       s.late_after_minutes`;

async function findSession(executor, sessionId, studentId) {
  const [rows] = await executor.query(
    `SELECT ${SESSION_COLUMNS},
            EXISTS (SELECT 1 FROM session_roster r WHERE r.session_id = s.id AND r.student_id = ?) AS on_roster
       FROM attendance_sessions s
      WHERE s.id = ?`,
    [studentId, sessionId]
  );
  return rows[0] || null;
}

/** Open sessions whose roster includes the student, whatever their window. */
async function listOpenSessionsForStudent(executor, studentId) {
  const [rows] = await executor.query(
    `SELECT ${SESSION_COLUMNS}
       FROM attendance_sessions s
       JOIN session_roster r ON r.session_id = s.id AND r.student_id = ?
      WHERE s.status = 'open'
      ORDER BY s.starts_at, s.id`,
    [studentId]
  );
  return rows;
}

/** Whether any open session is accepting check-ins at `at` (for not_eligible vs no_active_session). */
async function countOpenSessionsAt(executor, at) {
  const [rows] = await executor.query(
    `SELECT COUNT(*) AS n FROM attendance_sessions
      WHERE status = 'open' AND checkin_opens_at <= ? AND checkin_closes_at >= ?`,
    [at, at]
  );
  return Number(rows[0].n);
}

/** Throws ER_DUP_ENTRY if the student already has a record for the session. */
async function insertAttendanceRecord(executor, record) {
  const [result] = await executor.query(
    `INSERT INTO attendance_records
       (session_id, student_id, status, recorded_at, source, device_id, device_event_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [record.sessionId, record.studentId, record.status, record.recordedAt, record.source, record.deviceId, record.deviceEventId]
  );
  return result.insertId;
}

async function findAttendanceRecord(executor, { sessionId, studentId }) {
  const [rows] = await executor.query(
    `SELECT id, status, recorded_at, source FROM attendance_records WHERE session_id = ? AND student_id = ?`,
    [sessionId, studentId]
  );
  return rows[0] || null;
}

module.exports = {
  insertDeviceEvent,
  findDeviceEvent,
  completeDeviceEvent,
  findActiveEnrollment,
  findSession,
  listOpenSessionsForStudent,
  countOpenSessionsAt,
  insertAttendanceRecord,
  findAttendanceRecord,
};
