'use strict';

const { pingDatabase } = require('../../config/database');

async function getHealth() {
  let database = 'down';
  try {
    database = (await pingDatabase()) ? 'up' : 'down';
  } catch {
    database = 'down';
  }
  return {
    status: database === 'up' ? 'ok' : 'degraded',
    database,
    time: new Date().toISOString(),
  };
}

module.exports = { getHealth };
