'use strict';

const { z } = require('zod');

const loginSchema = z.object({
  email: z.string().trim().min(1, 'Enter your email address').max(190),
  // Upper bound only guards against huge inputs; strength rules apply when passwords are set.
  password: z.string().min(1, 'Enter your password').max(200),
});

module.exports = { loginSchema };
