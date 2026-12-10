'use strict';

/**
 * Central route registry. Each module exports its own routers; this file is
 * the only place that decides where they are mounted.
 *
 * Every page except /login and /health requires a signed-in user: guard new
 * page routes with requireAuth (see docs/UI_CONVENTIONS.md).
 */

const healthRoutes = require('./health/health.routes');
const authRoutes = require('./auth/auth.routes');
const dashboardRoutes = require('./dashboard/dashboard.routes');
const deviceApiRoutes = require('./devices/deviceApi.routes');
const { deviceRateLimiter } = require('../middleware/rateLimits');

/** Routes authenticated by device credentials, mounted before session/CSRF. */
function registerDeviceRoutes(app) {
  app.use('/api/v1/device', deviceRateLimiter, deviceApiRoutes);
  return app;
}

/** Staff-facing pages and session-authenticated JSON API. */
function registerRoutes(app) {
  app.use(healthRoutes.pageRouter);
  app.use(authRoutes.pageRouter);
  app.use(dashboardRoutes.pageRouter);

  app.use('/api/v1', healthRoutes.apiRouter);
  app.use('/api/v1', authRoutes.apiRouter);
  app.use('/api/v1', dashboardRoutes.apiRouter);
  // Stage 3+: students, classes, users, attendance, examinations, devices, reports, simulation.
  return app;
}

module.exports = { registerDeviceRoutes, registerRoutes };
