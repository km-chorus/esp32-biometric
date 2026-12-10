'use strict';

/**
 * Staff authentication. Used by both the login page and the JSON API.
 */

const bcrypt = require('bcryptjs');
const { getPool } = require('../../config/database');
const usersRepository = require('../users/users.repository');
const auditRepository = require('../audit/audit.repository');
const { verifyPassword } = require('./password');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');

const INVALID_CREDENTIALS_MESSAGE = 'The email address or password is incorrect.';

// Compared against when the email is unknown, so a response takes about as
// long whether or not the account exists (no user enumeration by timing).
let dummyHashPromise = null;
function dummyHash() {
  if (!dummyHashPromise) dummyHashPromise = bcrypt.hash('timing-equaliser-not-a-real-password', 12);
  return dummyHashPromise;
}

/** The shape stored in req.session.user and exposed to views and sockets. */
function toSessionUser(user) {
  return { id: user.id, fullName: user.full_name, email: user.email, role: user.role };
}

/**
 * Verifies credentials and returns the session user.
 * @throws {AppError} 401 INVALID_CREDENTIALS, 403 ACCOUNT_DISABLED
 */
async function authenticate({ email, password }, context = {}) {
  const pool = getPool();
  const normalisedEmail = String(email).trim().toLowerCase();
  const user = await usersRepository.findByEmail(pool, normalisedEmail);

  if (!user) {
    await verifyPassword(password, await dummyHash());
    logger.warn('Failed login: unknown email', { ip: context.ip });
    throw new AppError(401, 'INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
  }

  const passwordMatches = await verifyPassword(password, user.password_hash);
  if (!passwordMatches) {
    logger.warn('Failed login: wrong password', { userId: user.id, ip: context.ip });
    await auditRepository.record(pool, {
      actorType: 'user', userId: user.id, action: 'auth.login_failed', entityType: 'user', entityId: user.id, ...context,
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
  }

  // Only revealed after a correct password, so it does not leak which accounts exist.
  if (!user.is_active) {
    throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been disabled. Contact an administrator.');
  }

  await usersRepository.updateLastLogin(pool, user.id);
  await auditRepository.record(pool, {
    actorType: 'user', userId: user.id, action: 'auth.login', entityType: 'user', entityId: user.id, ...context,
  });
  return toSessionUser(user);
}

async function recordLogout(user, context = {}) {
  await auditRepository.record(getPool(), {
    actorType: 'user', userId: user.id, action: 'auth.logout', entityType: 'user', entityId: user.id, ...context,
  });
}

module.exports = { authenticate, recordLogout };
