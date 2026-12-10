'use strict';

const AppError = require('../utils/AppError');

/**
 * Role-based access control. Must be used after requireAuth.
 * Usage: router.post('/', requireRole(ROLES.ADMINISTRATOR), controller.create)
 * @param {...string} allowedRoles
 */
function requireRole(...allowedRoles) {
  if (allowedRoles.length === 0) {
    throw new Error('requireRole needs at least one role');
  }
  return function roleMiddleware(req, res, next) {
    const user = req.session && req.session.user;
    if (!user) {
      return next(AppError.unauthorized());
    }
    if (!allowedRoles.includes(user.role)) {
      return next(AppError.forbidden());
    }
    return next();
  };
}

module.exports = { requireRole };
