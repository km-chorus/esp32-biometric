'use strict';

/**
 * Centralised request validation with zod schemas.
 * Usage: router.post('/', validate({ body: createStudentSchema }), controller.create)
 * Parsed (coerced, stripped) values are placed on req.validated.{params,query,body}.
 */

const AppError = require('../utils/AppError');

function formatIssues(issues, part) {
  return issues.map((issue) => ({
    location: part,
    field: issue.path.join('.'),
    message: issue.message,
  }));
}

function validate(schemas) {
  return function validationMiddleware(req, res, next) {
    const validated = {};
    const problems = [];

    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part] ?? {});
      if (result.success) {
        validated[part] = result.data;
      } else {
        problems.push(...formatIssues(result.error.issues, part));
      }
    }

    if (problems.length > 0) {
      return next(AppError.validation(problems));
    }
    req.validated = validated;
    return next();
  };
}

module.exports = { validate };
