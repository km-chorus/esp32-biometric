'use strict';

/** Shared HTTP helpers: the standard JSON response envelope and content negotiation. */

function sendSuccess(res, data, { status = 200, meta } = {}) {
  const body = { success: true, data };
  if (meta !== undefined) body.meta = meta;
  return res.status(status).json(body);
}

function sendError(res, { statusCode, code, message, details }) {
  const error = { code, message };
  if (details !== undefined) error.details = details;
  return res.status(statusCode).json({ success: false, error });
}

/** API routes always get JSON; browser page requests get HTML. */
function wantsJson(req) {
  if (req.originalUrl.startsWith('/api/')) return true;
  if (req.xhr) return true;
  return req.accepts(['html', 'json']) === 'json';
}

module.exports = { sendSuccess, sendError, wantsJson };
