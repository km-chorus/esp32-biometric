'use strict';

/**
 * Builds the Express application. Kept separate from server.js so tests can
 * create an app without opening a network port.
 *
 * Middleware order matters:
 *   security headers → static files → body parsers → [device API, no session]
 *   → session → CSRF → page/API routes → 404 → error handler
 */

const path = require('node:path');
const express = require('express');
const helmet = require('helmet');

const { config } = require('./config/environment');
const { csrfProtection, exposeCsrfToken } = require('./middleware/csrf');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { registerDeviceRoutes, registerRoutes } = require('./modules');
const { buildNavigation } = require('./utils/navigation');
const { ROLE_LABELS } = require('./utils/constants');
const { ICON_SPRITE, icon } = require('./utils/icons');

function createApp({ sessionMiddleware }) {
  if (!sessionMiddleware) {
    throw new Error('createApp requires a sessionMiddleware');
  }

  const app = express();
  const root = config.projectRoot;

  app.disable('x-powered-by');
  app.set('trust proxy', config.app.trustProxy);
  app.set('view engine', 'ejs');
  app.set('views', path.join(root, 'views'));
  // Available to every view, including error pages rendered before the session loads.
  app.locals.appName = config.app.name;
  app.locals.appTimezone = config.app.timezone;
  app.locals.iconSprite = ICON_SPRITE;
  app.locals.icon = icon;

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'"],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          // Only force HTTPS upgrades when the site is actually served over HTTPS.
          upgradeInsecureRequests: config.session.cookieSecure ? [] : null,
        },
      },
    })
  );

  // All front-end assets are the project's own files: no CDN, no UI framework,
  // so the dashboard works on a LAN without internet.
  const staticOptions = { maxAge: config.isProduction ? '7d' : 0 };
  app.use('/static', express.static(path.join(root, 'public'), staticOptions));

  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  // Device endpoints use device tokens, not staff sessions or CSRF tokens.
  registerDeviceRoutes(app);

  app.use(sessionMiddleware);
  app.use((req, res, next) => {
    const user = (req.session && req.session.user) || null;
    res.locals.simulationEnabled = config.simulation.enabled;
    res.locals.currentUser = user;
    res.locals.currentUserRoleLabel = user ? ROLE_LABELS[user.role] || user.role : null;
    res.locals.currentPath = req.path;
    res.locals.navigation = buildNavigation(user, { currentPath: req.path });
    res.locals.breadcrumbs = [];
    res.locals.pageScripts = [];
    next();
  });
  app.use(csrfProtection);
  app.use(exposeCsrfToken);

  registerRoutes(app);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
