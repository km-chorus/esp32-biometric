'use strict';

const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const { sendError, wantsJson } = require('../utils/http');
const { config } = require('../config/environment');

function notFoundHandler(req, res, next) {
  next(AppError.notFound('ROUTE_NOT_FOUND', 'The requested page or endpoint does not exist.'));
}

/** Converts known library errors into AppErrors; everything else becomes a 500. */
function normalizeError(error) {
  if (error instanceof AppError) return error;

  if (error && error.code === 'EBADCSRFTOKEN') {
    return new AppError(403, 'CSRF_TOKEN_INVALID', 'Your form has expired or is invalid. Refresh the page and try again.');
  }
  if (error && error.type === 'entity.parse.failed') {
    return AppError.badRequest('INVALID_JSON', 'The request body is not valid JSON.');
  }
  if (error && error.type === 'entity.too.large') {
    return new AppError(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large.');
  }

  const internal = new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  internal.cause = error;
  return internal;
}

// Express identifies error handlers by their four parameters.
// eslint-disable-next-line no-unused-vars
function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  const appError = normalizeError(error);

  if (appError.statusCode >= 500) {
    logger.error(`${req.method} ${req.originalUrl} failed`, appError.cause || error);
  }

  if (wantsJson(req)) {
    return sendError(res, appError);
  }

  return res.status(appError.statusCode).render('errors/error', {
    title: appError.statusCode === 404 ? 'Page not found' : 'Something went wrong',
    statusCode: appError.statusCode,
    message: appError.message,
    // Never show internals in production.
    debugDetail: !config.isProduction && appError.cause ? String(appError.cause.message) : null,
  });
}

module.exports = { notFoundHandler, errorHandler, normalizeError };
