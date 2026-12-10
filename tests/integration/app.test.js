'use strict';

require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { resetDatabase } = require('../helpers/database');
const { closePool } = require('../../src/config/database');
const { createSessionMiddleware } = require('../../src/config/session');
const { createApp } = require('../../src/app');

let app;
let sessionStore;

test.before(async () => {
  await resetDatabase();
  const session = createSessionMiddleware();
  sessionStore = session.sessionStore;
  app = createApp({ sessionMiddleware: session.sessionMiddleware });
});

test.after(async () => {
  await sessionStore.close();
  await closePool();
});

test('liveness endpoint responds without the database', async () => {
  const res = await request(app).get('/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ok' });
});

test('readiness endpoint reports the database as up', async () => {
  const res = await request(app).get('/api/v1/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.database, 'up');
});

test('unknown API routes return the standard JSON error envelope', async () => {
  const res = await request(app).get('/api/v1/does-not-exist');
  assert.equal(res.status, 404);
  assert.deepEqual(res.body, {
    success: false,
    error: { code: 'ROUTE_NOT_FOUND', message: 'The requested page or endpoint does not exist.' },
  });
});

test('unknown pages return an HTML error page', async () => {
  const res = await request(app).get('/no-such-page').set('Accept', 'text/html');
  assert.equal(res.status, 404);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.text, /Page not found/);
});

test('state-changing requests without a CSRF token are rejected', async () => {
  const res = await request(app).post('/api/v1/health').send({});
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'CSRF_TOKEN_INVALID');
});

test('a valid CSRF token gets past the CSRF check', async () => {
  const agent = request.agent(app);
  const page = await agent.get('/login').set('Accept', 'text/html');
  assert.equal(page.status, 200);
  const token = /name="csrf-token" content="([^"]+)"/.exec(page.text)[1];
  assert.ok(token);

  // No POST route exists yet, so a valid token must reach the 404 handler.
  const res = await agent.post('/api/v1/health').set('X-CSRF-Token', token).send({});
  assert.equal(res.status, 404);
});

test('malformed JSON is rejected with a clear error', async () => {
  const agent = request.agent(app);
  const page = await agent.get('/login');
  const token = /name="csrf-token" content="([^"]+)"/.exec(page.text)[1];
  const res = await agent
    .post('/api/v1/health')
    .set('X-CSRF-Token', token)
    .set('Content-Type', 'application/json')
    .send('{"broken":');
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'INVALID_JSON');
});

test('security headers are set', async () => {
  const res = await request(app).get('/health');
  assert.ok(res.headers['content-security-policy']);
  assert.equal(res.headers['x-powered-by'], undefined);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
});

test('the stylesheet, scripts and icons are served from the app itself', async () => {
  for (const asset of ['/static/css/app.css', '/static/js/app.js', '/static/js/theme.js', '/static/images/favicon.svg']) {
    const res = await request(app).get(asset);
    assert.equal(res.status, 200, asset);
  }
  const page = await request(app).get('/login');
  assert.doesNotMatch(page.text, /bootstrap/i, 'no UI framework is loaded');
  assert.match(page.text, /<symbol id="i-fingerprint" viewBox="0 0 16 16"/, 'the icon sprite is embedded');
});
