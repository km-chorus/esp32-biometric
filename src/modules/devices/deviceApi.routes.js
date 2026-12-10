'use strict';

/**
 * Device API, mounted at /api/v1/device before the session and CSRF
 * middleware: devices authenticate with their own credential
 * (X-Device-Id + bearer token), never with a staff cookie.
 *
 * Kept under /device (singular) rather than /devices so device-credential
 * routes can never be confused with the staff-only /devices admin routes.
 */

const express = require('express');
const { validate } = require('../../middleware/validation');
const { requireDevice } = require('./deviceAuth.middleware');
const { heartbeatSchema, attendanceEventSchema } = require('./deviceApi.validation');
const controller = require('./deviceApi.controller');

const router = express.Router();

router.use(requireDevice);
router.post('/heartbeat', validate({ body: heartbeatSchema }), controller.heartbeat);
router.post('/attendance-events', validate({ body: attendanceEventSchema }), controller.submitAttendanceEvent);

module.exports = router;
