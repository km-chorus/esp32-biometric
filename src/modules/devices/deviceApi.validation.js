'use strict';

const { z } = require('zod');

const firmwareVersion = z.string().trim().min(1).max(30).regex(/^[A-Za-z0-9._+-]+$/, 'letters, digits and . _ + - only');

/** Everything is optional: a bare `{}` is a valid heartbeat. */
const heartbeatSchema = z.object({
  firmwareVersion: firmwareVersion.optional(),
  uptimeSeconds: z.number().int().min(0).optional(),
  wifiRssi: z.number().int().min(-127).max(0).optional(),
  queuedEvents: z.number().int().min(0).max(10000).optional(),
  freeHeap: z.number().int().min(0).optional(),
});

/**
 * One fingerprint scan as reported by a device. The device reports only
 * the sensor's template slot number; it never sends biometric data.
 *
 * scannedAt is when the scan happened by the device's clock. It is null
 * when the device has not synchronised its clock yet; the server then uses
 * the time it received the event.
 */
const attendanceEventSchema = z.object({
  eventId: z.uuid(),
  sensorTemplateId: z.number().int().min(0).max(65535),
  matchScore: z.number().int().min(0).max(65535).nullable().optional(),
  scannedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  firmwareVersion: firmwareVersion.optional(),
});

module.exports = { heartbeatSchema, attendanceEventSchema };
