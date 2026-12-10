'use strict';

/**
 * processScanEvent(): the single implementation of "a fingerprint was
 * matched on a device" (docs/ARCHITECTURE.md section 4). Real devices, the
 * Wokwi button simulation and later the in-app simulator all go through it.
 *
 * Reliability rules:
 * - The event and its outcome are stored in one transaction, keyed by
 *   (device uid, event id). Re-sending the same event id never creates a
 *   second record: it returns the stored outcome as `duplicate_event`.
 * - Business rejections (unknown fingerprint, no session…) are committed
 *   too, so every scan is auditable and a retry gets the same answer.
 * - A crash or database error rolls everything back, so nothing is stored
 *   and the device's retry is processed as if it were the first attempt.
 */

const { withTransaction, isDuplicateKeyError } = require('../../config/database');
const { config } = require('../../config/environment');
const { broadcast } = require('../../sockets/emitters');
const logger = require('../../utils/logger');
const devicesRepository = require('../devices/devices.repository');
const repo = require('./scanEvents.repository');

/** Outcomes and the HTTP status a device receives for each. */
const OUTCOME_STATUS = Object.freeze({
  recorded: 201,
  duplicate_event: 200,
  already_recorded: 200,
  unknown_fingerprint: 422,
  inactive_student: 422,
  no_active_session: 422,
  not_eligible: 422,
  outside_window: 422,
  ambiguous_session: 422,
});

const MESSAGES = Object.freeze({
  recorded: 'Attendance recorded.',
  already_recorded: 'Attendance was already recorded for this session.',
  unknown_fingerprint: 'No active enrollment for this fingerprint slot on this device.',
  inactive_student: 'The enrolled student is inactive.',
  no_active_session: 'No attendance session is accepting check-ins now.',
  not_eligible: 'The student is not on the roster of the open session.',
  outside_window: "The scan time is outside the check-in window of the student's session.",
  ambiguous_session: 'The student is on more than one session accepting check-ins now.',
});

function fullName(row) {
  return [row.first_name, row.last_name].filter(Boolean).join(' ');
}

/**
 * Which time the attendance counts at. A device clock may lag (buffered
 * offline scans) but a scan cannot come from the future: a device clock
 * that is ahead is clamped to the receive time. Scans older than
 * DEVICE_MAX_EVENT_AGE_HOURS are rejected rather than re-dated, so an old
 * scan is never counted as attendance "now". 0 disables the age limit.
 */
function resolveEffectiveTime(scannedAt, receivedAt) {
  if (!scannedAt) {
    return { at: receivedAt, source: 'server', note: 'Device sent no scan time; server receive time used.' };
  }
  const aheadMs = scannedAt.getTime() - receivedAt.getTime();
  if (aheadMs > config.devices.clockSkewSeconds * 1000) {
    return { at: receivedAt, source: 'server', note: 'Device clock is ahead of the server; server receive time used.' };
  }
  if (aheadMs > 0) return { at: receivedAt, source: 'server', note: null };

  const maxAgeMs = config.devices.maxEventAgeHours * 3600 * 1000;
  if (maxAgeMs > 0 && -aheadMs > maxAgeMs) {
    return { at: null, source: 'device', tooOld: true };
  }
  return { at: scannedAt, source: 'device', note: null };
}

function windowContains(session, at) {
  return session.checkin_opens_at <= at && at <= session.checkin_closes_at;
}

/** Picks the session a scan counts for, or the outcome explaining why none does. */
async function resolveSession(tx, device, studentId, at) {
  if (device.current_session_id) {
    const bound = await repo.findSession(tx, device.current_session_id, studentId);
    if (!bound || bound.status !== 'open') {
      return { outcome: 'no_active_session', detail: 'The session this device is assigned to is not open.' };
    }
    if (!Number(bound.on_roster)) return { outcome: 'not_eligible', session: bound };
    if (!windowContains(bound, at)) return { outcome: 'outside_window', session: bound };
    return { session: bound };
  }

  const open = await repo.listOpenSessionsForStudent(tx, studentId);
  const inWindow = open.filter((session) => windowContains(session, at));
  if (inWindow.length === 1) return { session: inWindow[0] };
  if (inWindow.length > 1) {
    return { outcome: 'ambiguous_session', detail: `Sessions ${inWindow.map((s) => s.id).join(', ')} all accept this scan.` };
  }
  if (open.length > 0) return { outcome: 'outside_window', session: open[0] };
  if ((await repo.countOpenSessionsAt(tx, at)) > 0) return { outcome: 'not_eligible' };
  return { outcome: 'no_active_session' };
}

function attendanceStatus(session, at) {
  if (session.late_after_minutes === null || session.late_after_minutes === undefined) return 'present';
  const lateFrom = session.starts_at.getTime() + session.late_after_minutes * 60 * 1000;
  return at.getTime() > lateFrom ? 'late' : 'present';
}

/** Decides the outcome of a newly stored event. Runs inside the transaction. */
async function decide(tx, device, input, eventRowId, receivedAt) {
  const enrollment = await repo.findActiveEnrollment(tx, { deviceId: device.id, sensorTemplateId: input.sensorTemplateId });
  if (!enrollment) return { outcome: 'unknown_fingerprint' };

  const student = { id: enrollment.student_id, name: fullName(enrollment), admissionNumber: enrollment.admission_number };
  if (enrollment.student_status !== 'active') return { outcome: 'inactive_student', student };

  const time = resolveEffectiveTime(input.scannedAt ? new Date(input.scannedAt) : null, receivedAt);
  if (time.tooOld) {
    return {
      outcome: 'outside_window', student,
      detail: `Scan is older than ${config.devices.maxEventAgeHours} hours and was not counted.`,
    };
  }

  const resolved = await resolveSession(tx, device, student.id, time.at);
  const session = resolved.session ? { id: resolved.session.id, title: resolved.session.title } : null;
  if (resolved.outcome) {
    return { outcome: resolved.outcome, detail: resolved.detail, student, session, effectiveAt: time.at, timeSource: time.source };
  }

  const status = attendanceStatus(resolved.session, time.at);
  try {
    await repo.insertAttendanceRecord(tx, {
      sessionId: session.id,
      studentId: student.id,
      status,
      recordedAt: time.at,
      source: device.is_simulated ? 'simulation' : 'device',
      deviceId: device.id,
      deviceEventId: eventRowId,
    });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    const existing = await repo.findAttendanceRecord(tx, { sessionId: session.id, studentId: student.id });
    return {
      outcome: 'already_recorded', student, session, effectiveAt: time.at, timeSource: time.source,
      attendance: existing ? { status: existing.status, recordedAt: existing.recorded_at } : null,
    };
  }

  return {
    outcome: 'recorded', detail: time.note, student, session, effectiveAt: time.at, timeSource: time.source,
    attendance: { status, recordedAt: time.at },
  };
}

function duplicateResult(original) {
  return {
    outcome: 'duplicate_event',
    originalOutcome: original.outcome,
    message: `This event was already received (original outcome: ${original.outcome}). Nothing was changed.`,
    receivedAt: original.received_at,
    student: original.student_id
      ? { id: original.student_id, name: fullName(original), admissionNumber: original.admission_number }
      : null,
    session: original.session_id ? { id: original.session_id, title: original.session_title } : null,
    attendance: original.attendance_status
      ? { status: original.attendance_status, recordedAt: original.attendance_recorded_at }
      : null,
  };
}

/**
 * @param {object} device authenticated device row (req.device)
 * @param {{eventId: string, sensorTemplateId: number, matchScore?: number|null,
 *          scannedAt?: string|null, firmwareVersion?: string}} input validated payload
 * @param {{receivedAt?: Date, ip?: string|null}} [context]
 * @returns {Promise<{httpStatus: number, result: object}>}
 */
async function processScanEvent(device, input, { receivedAt = new Date(), ip = null } = {}) {
  const result = await withTransaction(async (tx) => {
    let eventRowId;
    try {
      eventRowId = await repo.insertDeviceEvent(tx, {
        eventUid: input.eventId.toLowerCase(),
        deviceUid: device.device_uid,
        deviceId: device.id,
        isSimulated: Boolean(device.is_simulated),
        sensorTemplateId: input.sensorTemplateId,
        matchScore: input.matchScore,
        scannedAt: input.scannedAt ? new Date(input.scannedAt) : null,
        receivedAt,
        payload: input,
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const original = await repo.findDeviceEvent(tx, { deviceUid: device.device_uid, eventUid: input.eventId.toLowerCase() });
      await devicesRepository.markSeen(tx, device.id, { seenAt: receivedAt, ip, firmwareVersion: input.firmwareVersion });
      return duplicateResult(original);
    }

    const decision = await decide(tx, device, input, eventRowId, receivedAt);
    await repo.completeDeviceEvent(tx, eventRowId, {
      outcome: decision.outcome,
      detail: decision.detail,
      effectiveAt: decision.effectiveAt,
      studentId: decision.student && decision.student.id,
      sessionId: decision.session && decision.session.id,
    });
    await devicesRepository.markSeen(tx, device.id, { seenAt: receivedAt, ip, firmwareVersion: input.firmwareVersion });
    return { ...decision, message: decision.detail || MESSAGES[decision.outcome] };
  });

  const body = {
    eventId: input.eventId.toLowerCase(),
    outcome: result.outcome,
    ...(result.originalOutcome ? { originalOutcome: result.originalOutcome } : {}),
    message: result.message || MESSAGES[result.outcome],
    student: result.student || null,
    session: result.session || null,
    attendance: result.attendance || null,
    effectiveAt: result.effectiveAt || null,
    timeSource: result.timeSource || null,
  };

  logger.info(`Scan ${body.eventId} from ${device.device_uid} slot ${input.sensorTemplateId}: ${body.outcome}`);

  if (result.outcome === 'recorded') {
    // Signal only: browsers re-fetch authoritative data over HTTP.
    broadcast('dashboard', 'attendance:recorded', {
      sessionId: body.session.id, studentId: body.student.id, status: body.attendance.status,
    });
  }

  return { httpStatus: OUTCOME_STATUS[result.outcome] || 422, result: body };
}

module.exports = { processScanEvent, resolveEffectiveTime, OUTCOME_STATUS };
