'use strict';

/**
 * Device credentials. Each device gets a long random bearer token that is
 * shown once, when it is issued; only its SHA-256 hash is stored
 * (devices.token_hash). A plain hash is enough here, unlike passwords: the
 * token has 256 bits of entropy, so it cannot be guessed from its hash.
 */

const crypto = require('node:crypto');

const TOKEN_PREFIX = 'dvt_';

/** A new random token, e.g. "dvt_3q2-…" (47 characters). */
function generateDeviceToken() {
  return TOKEN_PREFIX + crypto.randomBytes(32).toString('base64url');
}

/** Lowercase hex SHA-256, the format stored in devices.token_hash. */
function hashDeviceToken(token) {
  return crypto.createHash('sha256').update(String(token), 'utf8').digest('hex');
}

/**
 * Constant-time comparison of a presented token against a stored hash.
 * Always hashes, so the time taken does not reveal whether a hash existed.
 */
function deviceTokenMatches(storedHash, presentedToken) {
  const presented = Buffer.from(hashDeviceToken(presentedToken), 'hex');
  const stored = Buffer.from(typeof storedHash === 'string' && /^[0-9a-f]{64}$/.test(storedHash) ? storedHash : '0'.repeat(64), 'hex');
  return crypto.timingSafeEqual(presented, stored) && storedHash === stored.toString('hex');
}

module.exports = { generateDeviceToken, hashDeviceToken, deviceTokenMatches };
