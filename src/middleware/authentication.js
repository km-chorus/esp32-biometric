'use strict';

/**
 * Staff session guards. The logged-in user is stored on req.session.user
 * by the auth module (Stage 3) as { id, fullName, email, role }.
 */

const AppError = require('../utils/AppError');
const { wantsJson } = require('../utils/http');

function requireAuth(req, res, next) {
  if (req.session && req.session.user) {
    return next();
  }
  if (wantsJson(req)) {
    return next(AppError.unauthorized());
  }
  if (req.method === 'GET' && req.session) {
    req.session.returnTo = req.originalUrl;
  }
  return res.redirect('/login');
}

function redirectIfAuthenticated(req, res, next) {
  if (req.session && req.session.user) {
    return res.redirect('/');
  }
  return next();
}

module.exports = { requireAuth, redirectIfAuthenticated };
