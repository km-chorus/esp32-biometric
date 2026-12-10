'use strict';

/**
 * Administrative dashboard: statistics, recent attendance, the attendance
 * trend, device status and notifications. Every figure comes from the
 * database; an empty database produces zeros, nulls and empty lists, which
 * the page shows as empty states.
 *
 * Counting rules (also in docs/ARCHITECTURE.md):
 * - A session counts towards the day it STARTS on, in APP_TIMEZONE.
 *   Cancelled sessions are ignored.
 * - Figures count attendance marks (one per student per session), so a
 *   student with three sessions today contributes three marks.
 * - Absent = recorded absences (written when a session closes) plus roster
 *   students with no record once the session's check-in window has closed.
 *   Students whose window is still open are "awaiting", never absent.
 * - Attendance rate = (present + late) / (present + late + absent): only
 *   decided marks count. With nothing decided the rate is null, not 0%.
 */

const { getPool } = require('../../config/database');
const { config } = require('../../config/environment');
const repository = require('./dashboard.repository');
const { zonedDayRange, zonedDateKey, zonedRecentDays } = require('../../utils/time');

const DEVICE_LIST_LIMIT = 12;
const REJECTED_SCAN_WINDOW_HOURS = 24;

const DEVICE_STATUSES = Object.freeze({
  online: { label: 'Online', tone: 'success' },
  offline: { label: 'Offline', tone: 'danger' },
  never_seen: { label: 'Never connected', tone: 'warning' },
  pending: { label: 'Awaiting registration', tone: 'neutral' },
  disabled: { label: 'Disabled', tone: 'muted' },
});

const REJECTION_LABELS = Object.freeze({
  unknown_fingerprint: 'unknown fingerprint',
  inactive_student: 'inactive student',
  no_active_session: 'no active session',
  not_eligible: 'not on the roster',
  outside_window: 'outside the check-in window',
  ambiguous_session: 'ambiguous session',
  unknown_device: 'unknown device',
  device_disabled: 'disabled device',
  invalid_payload: 'invalid data',
  error: 'processing error',
});

function toIso(value) {
  return value instanceof Date ? value.toISOString() : value;
}

function rate(present, late, absent) {
  const decided = present + late + absent;
  return decided === 0 ? null : Math.round(((present + late) / decided) * 1000) / 10;
}

/** Present / late / absent / awaiting for one session row, applying the counting rules. */
function sessionFigures(row, now) {
  const present = Number(row.present_count);
  const late = Number(row.late_count);
  const recordedAbsent = Number(row.absent_count);
  const unrecorded = Math.max(0, Number(row.roster_count) - present - late - recordedAbsent);
  const windowClosed = new Date(row.checkin_closes_at) <= now;
  return {
    present,
    late,
    absent: recordedAbsent + (windowClosed ? unrecorded : 0),
    awaiting: windowClosed ? 0 : unrecorded,
  };
}

function addFigures(total, figures) {
  total.present += figures.present;
  total.late += figures.late;
  total.absent += figures.absent;
  total.awaiting += figures.awaiting;
  return total;
}

function emptyFigures() {
  return { present: 0, late: 0, absent: 0, awaiting: 0 };
}

/** Headline statistics for today. */
async function getOverview({ now = new Date() } = {}) {
  const pool = getPool();
  const timezone = config.app.timezone;
  const today = zonedDayRange(now, timezone);

  const [totals, sessions] = await Promise.all([
    repository.countTotals(pool),
    repository.listSessionAttendance(pool, { start: today.start, end: today.end }),
  ]);

  const figures = sessions.reduce((sum, row) => addFigures(sum, sessionFigures(row, now)), emptyFigures());

  return {
    date: today.date,
    timezone,
    generatedAt: now.toISOString(),
    totals: {
      students: Number(totals.active_students),
      classes: Number(totals.active_classes),
    },
    today: {
      sessions: sessions.length,
      openSessions: sessions.filter((row) => row.status === 'open').length,
      ...figures,
      attendanceRate: rate(figures.present, figures.late, figures.absent),
    },
  };
}

/** The latest attendance records, newest first. */
async function getRecentAttendance({ limit }) {
  const rows = await repository.listRecentAttendance(getPool(), { limit });
  return {
    items: rows.map((row) => ({
      id: Number(row.id),
      status: row.status,
      recordedAt: toIso(row.recorded_at),
      source: row.source,
      student: {
        id: row.student_id,
        name: `${row.first_name} ${row.last_name}`,
        admissionNumber: row.admission_number,
      },
      className: row.class_name || null,
      session: { id: row.session_id, title: row.session_title, type: row.session_type },
    })),
  };
}

/** Daily attendance for the last `days` days (today included), oldest first. */
async function getAttendanceTrend({ days, now = new Date() }) {
  const timezone = config.app.timezone;
  const range = zonedRecentDays(now, timezone, days);
  const rows = await repository.listSessionAttendance(getPool(), {
    start: range[0].start,
    end: range[range.length - 1].end,
  });

  const byDate = new Map(range.map((day) => [day.date, { sessions: 0, ...emptyFigures() }]));
  for (const row of rows) {
    const bucket = byDate.get(zonedDateKey(new Date(row.starts_at), timezone));
    if (!bucket) continue; // cannot happen with the query bounds; defensive
    bucket.sessions += 1;
    addFigures(bucket, sessionFigures(row, now));
  }

  const points = range.map((day) => {
    const d = byDate.get(day.date);
    return { date: day.date, ...d, attendanceRate: rate(d.present, d.late, d.absent) };
  });
  const totals = points.reduce((sum, p) => addFigures(sum, p), emptyFigures());

  return {
    days,
    timezone,
    from: range[0].date,
    to: range[range.length - 1].date,
    attendanceRate: rate(totals.present, totals.late, totals.absent),
    daysWithSessions: points.filter((p) => p.sessions > 0).length,
    points,
  };
}

function deviceStatus(row, onlineSince) {
  if (row.registration_status === 'disabled') return 'disabled';
  if (row.registration_status === 'unregistered') return 'pending';
  if (!row.last_seen_at) return 'never_seen';
  return new Date(row.last_seen_at) >= onlineSince ? 'online' : 'offline';
}

/** Registered devices with their connection status and last communication. */
async function getDevices({ now = new Date() } = {}) {
  const pool = getPool();
  const onlineSince = new Date(now.getTime() - config.devices.onlineTimeoutSeconds * 1000);
  const [rows, counts] = await Promise.all([
    repository.listDevices(pool, { limit: DEVICE_LIST_LIMIT }),
    repository.countDevices(pool, { onlineSince }),
  ]);

  return {
    onlineTimeoutSeconds: config.devices.onlineTimeoutSeconds,
    counts: {
      total: Number(counts.total),
      active: Number(counts.active),
      online: Number(counts.online),
      offline: Number(counts.active) - Number(counts.online) - Number(counts.never_seen),
      neverSeen: Number(counts.never_seen),
      pending: Number(counts.pending),
      disabled: Number(counts.disabled),
    },
    truncated: Number(counts.total) > rows.length,
    items: rows.map((row) => {
      const status = deviceStatus(row, onlineSince);
      return {
        id: row.id,
        uid: row.device_uid,
        name: row.name || null,
        location: row.location || null,
        status,
        statusLabel: DEVICE_STATUSES[status].label,
        tone: DEVICE_STATUSES[status].tone,
        simulated: Boolean(row.is_simulated),
        firmwareVersion: row.firmware_version || null,
        lastSeenAt: toIso(row.last_seen_at) || null,
        lastError: row.last_error_message
          ? { message: row.last_error_message, at: toIso(row.last_error_at) }
          : null,
      };
    }),
  };
}

function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Current alerts for the notification area, derived from live data. They are
 * conditions, not stored messages: an alert disappears when its cause is fixed.
 */
async function getNotifications({ now = new Date() } = {}) {
  const pool = getPool();
  const onlineSince = new Date(now.getTime() - config.devices.onlineTimeoutSeconds * 1000);
  const since = new Date(now.getTime() - REJECTED_SCAN_WINDOW_HOURS * 3600 * 1000);
  const [counts, rejected] = await Promise.all([
    repository.countDevices(pool, { onlineSince }),
    repository.countRejectedScans(pool, { since }),
  ]);

  const items = [];
  const offline = Number(counts.active) - Number(counts.online) - Number(counts.never_seen);
  if (offline > 0) {
    items.push({
      id: 'devices-offline',
      severity: 'critical',
      title: `${plural(offline, 'device')} offline`,
      detail: 'Not heard from within the expected interval. Scans there are not reaching the server.',
    });
  }
  if (Number(counts.never_seen) > 0) {
    items.push({
      id: 'devices-never-seen',
      severity: 'warning',
      title: `${plural(Number(counts.never_seen), 'device')} never connected`,
      detail: 'Registered but has not contacted the server yet.',
    });
  }
  if (Number(counts.pending) > 0) {
    items.push({
      id: 'devices-pending',
      severity: 'info',
      title: `${plural(Number(counts.pending), 'device')} awaiting registration`,
      detail: 'A new reader has contacted the server and needs approval.',
    });
  }
  const rejectedTotal = rejected.reduce((sum, row) => sum + Number(row.total), 0);
  if (rejectedTotal > 0) {
    const top = rejected.slice(0, 3).map((row) => `${row.total} ${REJECTION_LABELS[row.outcome] || row.outcome}`);
    items.push({
      id: 'scans-rejected',
      severity: 'warning',
      title: `${plural(rejectedTotal, 'scan')} rejected in the last ${REJECTED_SCAN_WINDOW_HOURS} hours`,
      detail: `${top.join(', ')}.`,
    });
  }

  return { count: items.length, items, generatedAt: now.toISOString() };
}

module.exports = {
  getOverview,
  getRecentAttendance,
  getAttendanceTrend,
  getDevices,
  getNotifications,
  sessionFigures,
  DEVICE_STATUSES,
};
