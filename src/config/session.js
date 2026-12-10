'use strict';

/**
 * Cookie-based staff sessions, persisted in the `http_sessions` table
 * (created by a migration) so logins survive server restarts.
 */

const session = require('express-session');
const createMySQLStore = require('express-mysql-session');
const { config } = require('./environment');
const { getPool } = require('./database');

const MySQLStore = createMySQLStore(session);

const SESSION_COOKIE_NAME = 'asid';

function createSessionMiddleware() {
  const sessionStore = new MySQLStore(
    {
      createDatabaseTable: false,
      clearExpired: true,
      checkExpirationInterval: 15 * 60 * 1000,
      expiration: config.session.maxAgeMs,
      // The pool is shared with the rest of the app and closed separately.
      endConnectionOnClose: false,
      schema: {
        tableName: 'http_sessions',
        columnNames: { session_id: 'session_id', expires: 'expires', data: 'data' },
      },
    },
    getPool()
  );

  const sessionMiddleware = session({
    name: SESSION_COOKIE_NAME,
    secret: config.session.secret,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.session.cookieSecure,
      maxAge: config.session.maxAgeMs,
    },
  });

  return { sessionMiddleware, sessionStore };
}

module.exports = { createSessionMiddleware, SESSION_COOKIE_NAME };
