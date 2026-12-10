'use strict';

const express = require('express');
const controller = require('./dashboard.controller');
const { trendQuerySchema, recentAttendanceQuerySchema } = require('./dashboard.validation');
const { requireAuth } = require('../../middleware/authentication');
const { validate } = require('../../middleware/validation');

const pageRouter = express.Router();
pageRouter.get('/', requireAuth, controller.overviewPage);

const apiRouter = express.Router();
apiRouter.use('/dashboard', requireAuth);
apiRouter.get('/dashboard/overview', controller.overview);
apiRouter.get('/dashboard/recent-attendance', validate({ query: recentAttendanceQuerySchema }), controller.recentAttendance);
apiRouter.get('/dashboard/attendance-trend', validate({ query: trendQuerySchema }), controller.attendanceTrend);
apiRouter.get('/dashboard/devices', controller.devices);
apiRouter.get('/dashboard/notifications', controller.notifications);

module.exports = { pageRouter, apiRouter };
