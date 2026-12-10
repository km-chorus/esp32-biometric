'use strict';

/**
 * Shared MySQL/MariaDB connection pool and transaction helper.
 *
 * Every connection runs in UTC (time_zone '+00:00'); conversion to the
 * institution's timezone happens only at the presentation layer.
 * Repositories receive an `executor` (the pool or a transaction connection)
 * so the same query code works inside and outside a transaction.
 */

const mysql = require('mysql2/promise');
const { config } = require('./environment');

let pool = null;

function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: config.database.host,
      port: config.database.port,
      user: config.database.user,
      password: config.database.password,
      database: config.database.name,
      connectionLimit: config.database.connectionLimit,
      waitForConnections: true,
      charset: 'utf8mb4_unicode_ci',
      timezone: 'Z',
      supportBigNumbers: true,
      bigNumberStrings: false,
      decimalNumbers: true,
    });

    // `pool.pool` is the underlying callback pool; its 'connection' event
    // fires once for each new physical connection, before it is handed out.
    pool.pool.on('connection', (connection) => {
      connection.query("SET time_zone = '+00:00'");
    });
  }
  return pool;
}

/**
 * Runs `work(connection)` inside a transaction. Commits if it resolves,
 * rolls back if it throws, and always releases the connection.
 * @template T
 * @param {(connection: import('mysql2/promise').PoolConnection) => Promise<T>} work
 * @returns {Promise<T>}
 */
async function withTransaction(work) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      // The original error is more useful than a rollback failure.
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function pingDatabase() {
  const [rows] = await getPool().query('SELECT 1 AS ok');
  return rows[0].ok === 1;
}

async function closePool() {
  if (pool) {
    const closing = pool;
    pool = null;
    await closing.end();
  }
}

/** MySQL and MariaDB report a violated unique key as ER_DUP_ENTRY. */
function isDuplicateKeyError(error) {
  return Boolean(error) && error.code === 'ER_DUP_ENTRY';
}

/**
 * CHECK constraint violations: MySQL 8 uses errno 3819, MariaDB uses 4025.
 * Match on errno, not `code`: mysql2 maps codes from MySQL's error list, so
 * it labels MariaDB's 4025 with an unrelated MySQL name.
 */
function isCheckViolation(error) {
  return Boolean(error) && (error.errno === 3819 || (error.errno === 4025 && error.sqlState === '23000'));
}

module.exports = { getPool, withTransaction, pingDatabase, closePool, isDuplicateKeyError, isCheckViolation };
