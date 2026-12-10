'use strict';

/**
 * Process entry point: verifies the database, starts HTTP + Socket.IO and
 * shuts down cleanly on SIGINT/SIGTERM.
 */

const http = require('node:http');
const { config } = require('./config/environment');
const { pingDatabase, closePool } = require('./config/database');
const { createSessionMiddleware } = require('./config/session');
const { createSocketServer } = require('./config/socket');
const { createApp } = require('./app');
const logger = require('./utils/logger');

async function start() {
  try {
    await pingDatabase();
  } catch (error) {
    logger.error(
      `Cannot connect to database "${config.database.name}" on ${config.database.host}:${config.database.port}. ` +
        'Check the DB_* settings in .env and run "npm run db:create" and "npm run migrate".',
      error
    );
    await closePool().catch(() => {});
    process.exit(1);
  }

  const { sessionMiddleware, sessionStore } = createSessionMiddleware();
  const app = createApp({ sessionMiddleware });
  const server = http.createServer(app);
  const io = createSocketServer(server, sessionMiddleware);

  server.listen(config.app.port, config.app.host, () => {
    logger.info(`${config.app.name} listening on http://${config.app.host}:${config.app.port} (${config.env})`);
    if (config.simulation.enabled) {
      logger.warn('Fingerprint simulation is ENABLED. Simulated events are not real biometric scans.');
    }
  });

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received, shutting down`);

    const forceExit = setTimeout(() => {
      logger.error('Shutdown timed out, forcing exit');
      process.exit(1);
    }, 10000);
    forceExit.unref();

    try {
      await new Promise((resolve) => io.close(() => resolve()));
      await new Promise((resolve) => server.close(() => resolve()));
      await sessionStore.close();
      await closePool();
      process.exit(0);
    } catch (error) {
      logger.error('Error during shutdown', error);
      process.exit(1);
    }
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start();
