'use strict';

/**
 * Rate limiters for sensitive endpoints. In-memory stores are sufficient for
 * the single-instance deployment assumed in docs/ARCHITECTURE.md.
 */

const { rateLimit } = require('express-rate-limit');
const AppError = require('../utils/AppError');

function limiter({ windowMinutes, limit, message, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res, next) => next(new AppError(429, 'RATE_LIMITED', message)),
  });
}

/**
 * Failed login attempts per IP. Successful sign-ins are not counted, so a
 * shared staff-room computer is not locked out by normal use.
 */
const loginRateLimiter = limiter({
  windowMinutes: 15,
  limit: 10,
  skipSuccessfulRequests: true,
  message: 'Too many login attempts. Please wait a few minutes and try again.',
});

/** Device API calls per IP (heartbeats roughly every 30 s plus scans). */
const deviceRateLimiter = limiter({
  windowMinutes: 1,
  limit: 120,
  message: 'Too many device requests.',
});

/** Simulation calls per IP. */
const simulationRateLimiter = limiter({
  windowMinutes: 1,
  limit: 60,
  message: 'Too many simulation requests.',
});

module.exports = { loginRateLimiter, deviceRateLimiter, simulationRateLimiter };
