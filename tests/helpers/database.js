'use strict';

const { createDatabase } = require('../../src/database/createDatabase');
const { migrateUp, migrateReset } = require('../../src/database/migrate');
const { getPool, isCheckViolation } = require('../../src/config/database');

/** Rebuilds the test schema from scratch: also proves every down migration works. */
async function resetDatabase() {
  await createDatabase();
  await migrateReset();
  await migrateUp();
}

/** Deletes data from the given tables (children first), keeping the schema. */
async function truncate(...tables) {
  const pool = getPool();
  await pool.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const table of tables) {
      await pool.query(`DELETE FROM \`${table}\``);
    }
  } finally {
    await pool.query('SET FOREIGN_KEY_CHECKS = 1');
  }
}

module.exports = { resetDatabase, truncate, isCheckViolation };
