'use strict';

/**
 * HTTP layer for the device API. Every handler runs after requireDevice,
 * so req.device is an authenticated, active device.
 */

const { config } = require('../../config/environment');
const { getPool } = require('../../config/database');
const { sendSuccess, sendError } = require('../../utils/http');
const logger = require('../../utils/logger');
const devicesRepository = require('./devices.repository');
const { processScanEvent } = require('../attendance/scanEvents.service');

/** A device sends a heartbeat several times per online-timeout period. */
const HEARTBEAT_INTERVAL_SECONDS = Math.max(10, Math.floor(config.devices.onlineTimeoutSeconds / 3));

async function heartbeat(req, res) {
  const body = req.validated.body;
  const now = new Date();
  await devicesRepository.recordHeartbeat(getPool(), req.device.id, {
    seenAt: now, ip: req.ip || null, firmwareVersion: body.firmwareVersion,
  });
  logger.debug(`Heartbeat from ${req.device.device_uid}`, body);

  res.set('Cache-Control', 'no-store');
  return sendSuccess(res, {
    serverTime: now.toISOString(),
    // Lets a device without NTP set its clock.
    serverEpochMs: now.getTime(),
    heartbeatIntervalSeconds: HEARTBEAT_INTERVAL_SECONDS,
    device: {
      uid: req.device.device_uid,
      name: req.device.name,
      location: req.device.location,
      isSimulated: Boolean(req.device.is_simulated),
    },
  });
}

/**
 * 201 recorded · 200 duplicate_event / already_recorded (delivered, nothing
 * new) · 422 a stored business rejection (delivered; do not retry).
 */
async function submitAttendanceEvent(req, res) {
  const { httpStatus, result } = await processScanEvent(req.device, req.validated.body, {
    receivedAt: new Date(), ip: req.ip || null,
  });
  res.set('Cache-Control', 'no-store');
  if (httpStatus >= 400) {
    return sendError(res, {
      statusCode: httpStatus,
      code: result.outcome.toUpperCase(),
      message: result.message,
      details: result,
    });
  }
  return sendSuccess(res, result, { status: httpStatus });
}

module.exports = { heartbeat, submitAttendanceEvent, HEARTBEAT_INTERVAL_SECONDS };
