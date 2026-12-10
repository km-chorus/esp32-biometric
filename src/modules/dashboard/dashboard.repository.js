'use strict';

/**
 * Read-only queries behind the administrative dashboard. SQL only: no
 * business rules here. All time parameters are UTC Date objects; the
 * service decides where days begin and end.
 */

async function countTotals(executor) {
  const [rows] = await executor.query(
    `SELECT
       (SELECT COUNT(*) FROM students WHERE status = 'active') AS active_students,
       (SELECT COUNT(*) FROM classes  WHERE is_active = 1)     AS active_classes`
  );
  return rows[0];
}

/**
 * Every non-cancelled session that STARTS in [start, end), with its roster
 * size and recorded attendance by status. A session belongs to the day it
 * starts on; the service derives "absent so far" from these counts.
 */
async function listSessionAttendance(executor, { start, end }) {
  const [rows] = await executor.query(
    `SELECT s.id, s.status, s.starts_at, s.checkin_closes_at,
            (SELECT COUNT(*) FROM session_roster r WHERE r.session_id = s.id) AS roster_count,
            COALESCE(SUM(a.status = 'present'), 0) AS present_count,
            COALESCE(SUM(a.status = 'late'), 0)    AS late_count,
            COALESCE(SUM(a.status = 'absent'), 0)  AS absent_count
       FROM attendance_sessions s
       LEFT JOIN attendance_records a ON a.session_id = s.id
      WHERE s.starts_at >= ? AND s.starts_at < ? AND s.status <> 'cancelled'
      GROUP BY s.id, s.status, s.starts_at, s.checkin_closes_at
      ORDER BY s.starts_at, s.id`,
    [start, end]
  );
  return rows;
}

/**
 * The most recent attendance records. The class shown is the session's class
 * for class sessions (correct even if the student has since moved), otherwise
 * the student's current class.
 */
async function listRecentAttendance(executor, { limit }) {
  const [rows] = await executor.query(
    `SELECT a.id, a.status, a.recorded_at, a.source,
            st.id AS student_id, st.first_name, st.last_name, st.admission_number,
            COALESCE(session_class.name, current_class.name) AS class_name,
            s.id AS session_id, s.title AS session_title, s.session_type
       FROM attendance_records a
       JOIN students st                 ON st.id = a.student_id
       JOIN attendance_sessions s       ON s.id = a.session_id
       LEFT JOIN classes session_class  ON session_class.id = s.class_id
       LEFT JOIN student_classes sc     ON sc.student_id = st.id AND sc.ended_at IS NULL
       LEFT JOIN classes current_class  ON current_class.id = sc.class_id
      ORDER BY a.recorded_at DESC, a.id DESC
      LIMIT ?`,
    [limit]
  );
  return rows;
}

async function listDevices(executor, { limit }) {
  const [rows] = await executor.query(
    `SELECT id, device_uid, name, location, registration_status, is_simulated,
            firmware_version, last_seen_at, last_error_at, last_error_message
       FROM devices
      ORDER BY FIELD(registration_status, 'active', 'unregistered', 'disabled'),
               COALESCE(name, device_uid), id
      LIMIT ?`,
    [limit]
  );
  return rows;
}

async function countDevices(executor, { onlineSince }) {
  const [rows] = await executor.query(
    `SELECT
       COUNT(*)                                                                  AS total,
       COALESCE(SUM(registration_status = 'active'), 0)                          AS active,
       COALESCE(SUM(registration_status = 'active' AND last_seen_at >= ?), 0)    AS online,
       COALESCE(SUM(registration_status = 'active' AND last_seen_at IS NULL), 0) AS never_seen,
       COALESCE(SUM(registration_status = 'unregistered'), 0)                    AS pending,
       COALESCE(SUM(registration_status = 'disabled'), 0)                        AS disabled
     FROM devices`,
    [onlineSince]
  );
  // Aggregates over an empty table still return one row.
  return rows[0];
}

/** Scan submissions received since `since` that were rejected, by outcome. */
async function countRejectedScans(executor, { since }) {
  const [rows] = await executor.query(
    `SELECT outcome, COUNT(*) AS total
       FROM device_events
      WHERE event_type = 'attendance_scan' AND received_at >= ?
        AND outcome NOT IN ('processing', 'recorded', 'duplicate_event', 'already_recorded')
      GROUP BY outcome
      ORDER BY total DESC`,
    [since]
  );
  return rows;
}

module.exports = {
  countTotals,
  listSessionAttendance,
  listRecentAttendance,
  listDevices,
  countDevices,
  countRejectedScans,
};
