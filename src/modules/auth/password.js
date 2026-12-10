'use strict';

/**
 * Password hashing with bcrypt (pure-JS implementation: no native build step
 * on Windows). Cost 12 is roughly 200-300 ms per hash on current hardware.
 */

const bcrypt = require('bcryptjs');

const BCRYPT_COST = 12;
const MIN_PASSWORD_LENGTH = 12;
// bcrypt ignores input beyond 72 bytes; reject rather than silently truncate.
const MAX_PASSWORD_BYTES = 72;

function passwordProblems(password) {
  const problems = [];
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    problems.push(`must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  if (typeof password === 'string' && Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    problems.push(`must be at most ${MAX_PASSWORD_BYTES} bytes`);
  }
  return problems;
}

async function hashPassword(password) {
  const problems = passwordProblems(password);
  if (problems.length) {
    throw new Error(`Password ${problems.join(' and ')}`);
  }
  return bcrypt.hash(password, BCRYPT_COST);
}

async function verifyPassword(password, passwordHash) {
  if (typeof password !== 'string' || typeof passwordHash !== 'string') return false;
  return bcrypt.compare(password, passwordHash);
}

module.exports = { hashPassword, verifyPassword, passwordProblems, MIN_PASSWORD_LENGTH };
