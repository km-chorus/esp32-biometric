'use strict';

require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { resetDatabase } = require('../helpers/database');
const { createUser, csrfFrom, signIn, TEST_PASSWORD } = require('../helpers/users');
const { closePool, getPool } = require('../../src/config/database');
const { createSessionMiddleware } = require('../../src/config/session');
const { createApp } = require('../../src/app');
const { safeReturnTo } = require('../../src/modules/auth/auth.controller');

let app;
let sessionStore;

test.before(async () => {
  await resetDatabase();
  const session = createSessionMiddleware();
  sessionStore = session.sessionStore;
  app = createApp({ sessionMiddleware: session.sessionMiddleware });
  await createUser({ email: 'admin@example.test', fullName: 'Ada Admin' });
  await createUser({ email: 'operator@example.test', fullName: 'Oscar Operator', role: 'attendance_operator' });
  await createUser({ email: 'disabled@example.test', active: false });
});

test.after(async () => {
  await sessionStore.close();
  await closePool();
});

test('the dashboard redirects anonymous visitors to the login page', async () => {
  const res = await request(app).get('/').set('Accept', 'text/html');
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/login');
});

test('API routes answer anonymous callers with 401 JSON, not a redirect', async () => {
  const res = await request(app).get('/api/v1/dashboard/summary');
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'UNAUTHENTICATED');
});

test('the login page renders a form with a CSRF token', async () => {
  const res = await request(app).get('/login');
  assert.equal(res.status, 200);
  assert.match(res.text, /<form method="post" action="\/login"/);
  assert.ok(csrfFrom(res.text));
});

test('a wrong password is rejected with a generic message', async () => {
  const res = await signIn(request.agent(app), 'admin@example.test', 'not-the-password');
  assert.equal(res.status, 401);
  assert.match(res.text, /email address or password is incorrect/);
  assert.match(res.text, /value="admin@example.test"/, 'the email is kept in the form');
});

test('an unknown email gets the same message as a wrong password', async () => {
  const res = await signIn(request.agent(app), 'nobody@example.test');
  assert.equal(res.status, 401);
  assert.match(res.text, /email address or password is incorrect/);
});

test('a disabled account cannot sign in', async () => {
  const res = await signIn(request.agent(app), 'disabled@example.test');
  assert.equal(res.status, 403);
  assert.match(res.text, /disabled/);
});

test('empty fields are reported without querying credentials', async () => {
  const agent = request.agent(app);
  const page = await agent.get('/login');
  const res = await agent.post('/login').type('form').send({ _csrf: csrfFrom(page.text), email: '', password: '' });
  assert.equal(res.status, 400);
  assert.match(res.text, /Enter your email address/);
});

test('email matching ignores case and surrounding spaces', async () => {
  const res = await signIn(request.agent(app), '  ADMIN@Example.test ');
  assert.equal(res.status, 303);
});

test('signing in opens the dashboard shell, records the login and rotates the session', async () => {
  const agent = request.agent(app);
  const loginPage = await agent.get('/login');
  const cookieBefore = loginPage.headers['set-cookie'][0].split(';')[0];

  const res = await agent.post('/login').type('form')
    .send({ _csrf: csrfFrom(loginPage.text), email: 'admin@example.test', password: TEST_PASSWORD });
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, '/');
  const cookieAfter = res.headers['set-cookie'][0].split(';')[0];
  assert.notEqual(cookieAfter, cookieBefore, 'session id must change at login');

  const dashboard = await agent.get('/');
  assert.equal(dashboard.status, 200);
  assert.match(dashboard.text, /Ada Admin/);
  assert.match(dashboard.text, /Administrator/);
  assert.match(dashboard.text, /aria-current="page"/);
  assert.match(dashboard.text, /\/static\/js\/dashboard\.js/);

  const [[user]] = await getPool().query("SELECT last_login_at FROM users WHERE email = 'admin@example.test'");
  assert.ok(user.last_login_at);
  const [[audit]] = await getPool().query("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'auth.login'");
  assert.ok(audit.n >= 1);
});

test('signed-in users visiting /login are sent to the dashboard', async () => {
  const agent = request.agent(app);
  await signIn(agent, 'admin@example.test');
  const res = await agent.get('/login');
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/');
});

test('after sign-in the user returns to the page they first asked for', async () => {
  const agent = request.agent(app);
  await agent.get('/?view=today').set('Accept', 'text/html');
  const res = await signIn(agent, 'admin@example.test');
  assert.equal(res.headers.location, '/?view=today');
});

test('returnTo never redirects off-site or to the API', () => {
  assert.equal(safeReturnTo('/students?page=2'), '/students?page=2');
  assert.equal(safeReturnTo('//evil.example/'), '/');
  assert.equal(safeReturnTo('/\\evil.example'), '/');
  assert.equal(safeReturnTo('https://evil.example'), '/');
  assert.equal(safeReturnTo('/api/v1/dashboard/summary'), '/');
  assert.equal(safeReturnTo(undefined), '/');
});

test('operators do not see administrator-only navigation', async () => {
  const operator = request.agent(app);
  await signIn(operator, 'operator@example.test');
  const page = await operator.get('/');
  assert.match(page.text, /Attendance operator/);
  assert.doesNotMatch(page.text, />Settings</);

  const admin = request.agent(app);
  await signIn(admin, 'admin@example.test');
  assert.match((await admin.get('/')).text, />Settings</);
});

test('signing out ends the session', async () => {
  const agent = request.agent(app);
  await signIn(agent, 'admin@example.test');
  const page = await agent.get('/');
  const res = await agent.post('/logout').type('form').send({ _csrf: csrfFrom(page.text) });
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, '/login?signedOut=1');

  const after = await agent.get('/').set('Accept', 'text/html');
  assert.equal(after.status, 302);
  const notice = await agent.get('/login?signedOut=1');
  assert.match(notice.text, /You have been signed out/);
});

test('signing out requires a CSRF token', async () => {
  const agent = request.agent(app);
  await signIn(agent, 'admin@example.test');
  const res = await agent.post('/logout').type('form').send({});
  assert.equal(res.status, 403);
  assert.equal((await agent.get('/')).status, 200, 'still signed in');
});

test('JSON API: login, me and logout', async () => {
  const agent = request.agent(app);
  const page = await agent.get('/login');

  const bad = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', csrfFrom(page.text))
    .send({ email: 'admin@example.test', password: 'wrong-password' });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.error.code, 'INVALID_CREDENTIALS');

  const ok = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', csrfFrom(page.text))
    .send({ email: 'admin@example.test', password: TEST_PASSWORD });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.user.email, 'admin@example.test');
  assert.equal(ok.body.data.user.password_hash, undefined);
  const newToken = ok.body.data.csrfToken;
  assert.ok(newToken);

  const me = await agent.get('/api/v1/auth/me');
  assert.equal(me.body.data.user.fullName, 'Ada Admin');

  // The pre-login token belonged to the old session and no longer works.
  const stale = await agent.post('/api/v1/auth/logout').set('X-CSRF-Token', csrfFrom(page.text));
  assert.equal(stale.status, 403);

  const out = await agent.post('/api/v1/auth/logout').set('X-CSRF-Token', newToken);
  assert.equal(out.status, 200);
  assert.equal((await agent.get('/api/v1/auth/me')).status, 401);
});

test('JSON API login validates its body', async () => {
  const agent = request.agent(app);
  const page = await agent.get('/login');
  const res = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', csrfFrom(page.text)).send({ email: 'x' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
});
