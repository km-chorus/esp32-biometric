'use strict';

/**
 * Expected, client-facing errors. Anything thrown that is not an AppError
 * is treated as an internal error and its details are never sent to the
 * client.
 */
class AppError extends Error {
  /**
   * @param {number} statusCode HTTP status
   * @param {string} code stable machine-readable code, e.g. STUDENT_NOT_FOUND
   * @param {string} message safe, human-readable message
   * @param {unknown} [details] optional structured details (e.g. field errors)
   */
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static badRequest(code, message, details) {
    return new AppError(400, code, message, details);
  }

  static validation(details) {
    return new AppError(400, 'VALIDATION_ERROR', 'The request contains invalid data.', details);
  }

  static unauthorized(message = 'Authentication is required.') {
    return new AppError(401, 'UNAUTHENTICATED', message);
  }

  static forbidden(message = 'You do not have permission to perform this action.') {
    return new AppError(403, 'FORBIDDEN', message);
  }

  static notFound(code = 'NOT_FOUND', message = 'The requested resource was not found.') {
    return new AppError(404, code, message);
  }

  static conflict(code, message, details) {
    return new AppError(409, code, message, details);
  }

  static unprocessable(code, message, details) {
    return new AppError(422, code, message, details);
  }
}

module.exports = AppError;
