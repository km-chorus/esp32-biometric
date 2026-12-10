'use strict';

const express = require('express');
const controller = require('./health.controller');

const pageRouter = express.Router();
pageRouter.get('/health', controller.live);

const apiRouter = express.Router();
apiRouter.get('/health', controller.ready);

module.exports = { pageRouter, apiRouter };
