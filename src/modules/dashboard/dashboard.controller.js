'use strict';

/**
 * HTTP layer only: reads validated input, calls the service, sends the
 * standard envelope. No SQL and no business rules here.
 */

const dashboardService = require('./dashboard.service');
const { TREND_RANGES } = require('./dashboard.validation');
const { sendSuccess } = require('../../utils/http');

/** The page is a shell; each panel loads from the API with its own loading and error state. */
function overviewPage(req, res) {
  res.render('dashboard/index', {
    title: 'Overview',
    trendRanges: TREND_RANGES,
    pageScripts: ['/static/js/charts.js', '/static/js/dashboard.js'],
  });
}

function noStore(res) {
  res.set('Cache-Control', 'no-store');
}

async function overview(req, res) {
  noStore(res);
  return sendSuccess(res, await dashboardService.getOverview());
}

async function recentAttendance(req, res) {
  noStore(res);
  return sendSuccess(res, await dashboardService.getRecentAttendance(req.validated.query));
}

async function attendanceTrend(req, res) {
  noStore(res);
  return sendSuccess(res, await dashboardService.getAttendanceTrend(req.validated.query));
}

async function devices(req, res) {
  noStore(res);
  return sendSuccess(res, await dashboardService.getDevices());
}

async function notifications(req, res) {
  noStore(res);
  return sendSuccess(res, await dashboardService.getNotifications());
}

module.exports = { overviewPage, overview, recentAttendance, attendanceTrend, devices, notifications };
