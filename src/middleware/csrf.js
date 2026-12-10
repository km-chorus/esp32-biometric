'use strict';

/**
 * Synchroniser-token CSRF protection for session-authenticated requests.
 * The token is stored in the session and must accompany every state-changing
 * request as either the `_csrf` form field or the `X-CSRF-Token` header.
 * GET, HEAD and OPTIONS are not checked.
 *
 * Device endpoints (/api/v1/device/*) authenticate with device tokens and are
 * mounted before this middleware, so they are not subject to CSRF checks.
 */

const { csrfSync } = require('csrf-sync');

const { csrfSynchronisedProtection, generateToken } = csrfSync({
  getTokenFromRequest: (req) => req.get('x-csrf-token') || (req.body && req.body._csrf),
});

/** Makes the token available to templates as `csrfToken` (rendered into a meta tag). */
function exposeCsrfToken(req, res, next) {
  res.locals.csrfToken = generateToken(req);
  next();
}

module.exports = { csrfProtection: csrfSynchronisedProtection, exposeCsrfToken };
