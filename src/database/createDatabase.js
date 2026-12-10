'use strict';

/**
 * Creates the configured database if it does not exist.
 * Usage: npm run db:create
 */

const mysql = require('mysql2/promise');
const { config } = require('../config/environment');

async function createDatabase(databaseName = config.database.name) {
  // Identifiers cannot be bound as parameters; the name is validated instead.
  if (!/^[A-Za-z0-9_]+$/.test(databaseName)) {
    throw new Error(`Refusing to create database with unsafe name "${databaseName}"`);
  }
  const connection = await mysql.createConnection({
    host: config.database.host,
    port: config.database.port,
    user: config.database.user,
    password: config.database.password,
  });
  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  createDatabase()
    .then(() => console.log(`Database "${config.database.name}" is ready.`))
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}

module.exports = { createDatabase };
