'use strict';

const authService = require('./auth.service');
const { loginSchema } = require('./auth.validation');
const { requestContext } = require('../audit/audit.repository');
const { SESSION_COOKIE_NAME } = require('../../config/session');
const { sendSuccess } = require('../../utils/http');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');

/**
 * Only same-site relative paths are honoured as a post-login destination,
 * so a crafted returnTo cannot redirect to another site ("//evil.example").
 */
function safeReturnTo(value) {
  if (typeof value !== 'string') return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  if (value.startsWith('/api/')) return '/';
  return value;
}

function regenerate(req) {
  return new Promise((resolve, reject) => req.session.regenerate((error) => (error ? reject(error) : resolve())));
}

function save(req) {
  return new Promise((resolve, reject) => req.session.save((error) => (error ? reject(error) : resolve())));
}

function destroy(req) {
  return new Promise((resolve, reject) => req.session.destroy((error) => (error ? reject(error) : resolve())));
}

/**
 * Starts a fresh session for the user (new id: prevents session fixation).
 * Returns the new session's CSRF token; it is issued before saving so it is stored.
 */
async function startSession(req, user) {
  await regenerate(req);
  req.session.user = user;
  const csrfToken = req.csrfToken(true);
  await save(req);
  return csrfToken;
}

async function endSession(req, res) {
  const user = req.session && req.session.user;
  if (user) {
    try {
      await authService.recordLogout(user, requestContext(req));
    } catch (error) {
      // Signing out must never fail because the audit write did.
      logger.error('Could not record logout in the audit log', error);
    }
  }
  if (req.session) await destroy(req);
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
}

// ---- Pages ----

function loginPage(req, res) {
  res.render('auth/login', { title: 'Sign in', email: '', error: null, notice: req.query.signedOut ? 'You have been signed out.' : null });
}

async function loginSubmit(req, res) {
  const parsed = loginSchema.safeParse(req.body || {});
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  if (!parsed.success) {
    return res.status(400).render('auth/login', {
      title: 'Sign in', email, notice: null, error: parsed.error.issues[0].message,
    });
  }

  let user;
  try {
    user = await authService.authenticate(parsed.data, requestContext(req));
  } catch (error) {
    if (error instanceof AppError && error.statusCode < 500) {
      return res.status(error.statusCode).render('auth/login', { title: 'Sign in', email, notice: null, error: error.message });
    }
    throw error;
  }

  const returnTo = safeReturnTo(req.session.returnTo);
  await startSession(req, user);
  return res.redirect(303, returnTo);
}

async function logoutSubmit(req, res) {
  await endSession(req, res);
  res.redirect(303, '/login?signedOut=1');
}

/** Shows rate-limit errors on the login form instead of a generic error page. */
// eslint-disable-next-line no-unused-vars
function loginPageErrors(error, req, res, next) {
  if (error instanceof AppError && error.statusCode === 429) {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    return res.status(429).render('auth/login', { title: 'Sign in', email, notice: null, error: error.message });
  }
  return next(error);
}

// ---- JSON API ----

async function apiLogin(req, res) {
  const user = await authService.authenticate(req.validated.body, requestContext(req));
  // The session, and so the CSRF token, is new: the client must use this token from now on.
  const csrfToken = await startSession(req, user);
  return sendSuccess(res, { user, csrfToken });
}

async function apiLogout(req, res) {
  await endSession(req, res);
  return sendSuccess(res, { signedOut: true });
}

function apiMe(req, res) {
  return sendSuccess(res, { user: req.session.user });
}

module.exports = {
  loginPage, loginSubmit, logoutSubmit, loginPageErrors, apiLogin, apiLogout, apiMe, safeReturnTo,
};
