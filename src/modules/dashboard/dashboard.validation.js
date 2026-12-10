'use strict';

const { z } = require('zod');

/** Trend ranges the page offers. Anything else is rejected, not clamped. */
const TREND_RANGES = Object.freeze([7, 14, 30]);

const trendQuerySchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((value) => TREND_RANGES.includes(value), { message: `must be one of ${TREND_RANGES.join(', ')}` })
    .default(14),
});

const recentAttendanceQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

module.exports = { trendQuerySchema, recentAttendanceQuerySchema, TREND_RANGES };
