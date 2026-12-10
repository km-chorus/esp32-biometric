'use strict';

const express = require('express');
const controller = require('./auth.controller');
const { loginSchema } = require('./auth.validation');
const { requireAuth, redirectIfAuthenticated } = require('../../middleware/authentication');
const { loginRateLimiter } = require('../../middleware/rateLimits');
const { validate } = require('../../middleware/validation');

const pageRouter = express.Router();
pageRouter.get('/login', redirectIfAuthenticated, controller.loginPage);
pageRouter.post('/login', redirectIfAuthenticated, loginRateLimiter, controller.loginSubmit, controller.loginPageErrors);
pageRouter.post('/logout', controller.logoutSubmit);

const apiRouter = express.Router();
apiRouter.post('/auth/login', loginRateLimiter, validate({ body: loginSchema }), controller.apiLogin);
apiRouter.post('/auth/logout', requireAuth, controller.apiLogout);
apiRouter.get('/auth/me', requireAuth, controller.apiMe);

module.exports = { pageRouter, apiRouter };
