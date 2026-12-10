'use strict';

/**
 * Authenticates a device request: `X-Device-Id: <device uid>` plus
 * `Authorization: Bearer <device token>`. The id alone is never enough; the
 * token must match the hash stored for that device. On success the device
 * row is placed on req.device.
 *
 * Unknown ids and wrong tokens get the same 401, so the API does not reveal
 * which device ids exist. The device's status is only disclosed to a caller
 * that has proved it holds the device's token.
 */

const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const { getPool } = require('../../config/database');
const devicesRepository = require('./devices.repository');
const { deviceTokenMatches } = require('./deviceToken');

const DEVICE_UID_PATTERN = /^[A-Za-z0-9._:-]{3,64}$/;
const BEARER_PATTERN = /^Bearer[ ]+([A-Za-z0-9._~+/=-]{16,200})$/i;

function unauthenticated() {
  return new AppError(401, 'DEVICE_UNAUTHENTICATED', 'Device credentials are missing or invalid.');
}

async function requireDevice(req, res, next) {
  const deviceUid = req.get('x-device-id') || '';
  const bearer = BEARER_PATTERN.exec(req.get('authorization') || '');

  if (!DEVICE_UID_PATTERN.test(deviceUid) || !bearer) {
    return next(unauthenticated());
  }

  const device = await devicesRepository.findByUid(getPool(), deviceUid);
  const tokenOk = deviceTokenMatches(device ? device.token_hash : null, bearer[1]);

  if (!device || !tokenOk) {
    logger.warn('Device authentication failed', { deviceUid, ip: req.ip, known: Boolean(device) });
    return next(unauthenticated());
  }
  if (device.registration_status === 'disabled') {
    return next(new AppError(403, 'DEVICE_DISABLED', 'This device has been disabled by an administrator.'));
  }
  if (device.registration_status !== 'active') {
    return next(new AppError(403, 'DEVICE_NOT_ACTIVE', 'This device has not been activated.'));
  }

  req.device = device;
  return next();
}

module.exports = { requireDevice, DEVICE_UID_PATTERN };
