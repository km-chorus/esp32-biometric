'use strict';

require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseEnvironment } = require('../../src/config/environment');

const valid = {
  DB_USER: 'app',
  DB_NAME: 'attendance_system',
  SESSION_SECRET: 'x'.repeat(32),
};

test('applies defaults for optional settings', () => {
  const config = parseEnvironment(valid);
  assert.equal(config.env, 'development');
  assert.equal(config.app.port, 3000);
  assert.equal(config.devices.onlineTimeoutSeconds, 90);
  assert.equal(config.simulation.enabled, false);
  assert.equal(config.session.cookieSecure, false);
});

test('secure cookies default to on in production', () => {
  const config = parseEnvironment({ ...valid, NODE_ENV: 'production' });
  assert.equal(config.session.cookieSecure, true);
});

test('rejects a short session secret', () => {
  assert.throws(() => parseEnvironment({ ...valid, SESSION_SECRET: 'short' }), /SESSION_SECRET/);
});

test('rejects missing database settings', () => {
  assert.throws(() => parseEnvironment({ SESSION_SECRET: 'x'.repeat(32) }), /DB_USER[\s\S]*DB_NAME|DB_NAME[\s\S]*DB_USER/);
});

test('rejects an unsafe database name', () => {
  assert.throws(() => parseEnvironment({ ...valid, DB_NAME: 'x; DROP DATABASE y' }), /DB_NAME/);
});

test('refuses to enable simulation in production', () => {
  assert.throws(
    () => parseEnvironment({ ...valid, NODE_ENV: 'production', SIMULATION_ENABLED: 'true' }),
    /SIMULATION_ENABLED must not be true/
  );
});

test('parses boolean strings strictly', () => {
  assert.equal(parseEnvironment({ ...valid, SIMULATION_ENABLED: 'true' }).simulation.enabled, true);
  assert.throws(() => parseEnvironment({ ...valid, SIMULATION_ENABLED: 'yes' }), /SIMULATION_ENABLED/);
});

test('an unknown APP_TIMEZONE is rejected at startup', () => {
  const { parseEnvironment } = require('../../src/config/environment');
  assert.throws(
    () => parseEnvironment({ DB_USER: 'root', DB_NAME: 'x', SESSION_SECRET: 'x'.repeat(32), APP_TIMEZONE: 'Mars/Olympus' }),
    /APP_TIMEZONE: must be an IANA time zone name/
  );
});
