'use strict';

const healthService = require('./health.service');
const { sendSuccess } = require('../../utils/http');

/** Liveness: the process is running. Does not touch the database. */
function live(req, res) {
  res.json({ status: 'ok' });
}

/** Readiness: the process can reach the database. */
async function ready(req, res) {
  const health = await healthService.getHealth();
  return sendSuccess(res, health, { status: health.status === 'ok' ? 200 : 503 });
}

module.exports = { live, ready };
