'use strict';

/**
 * Minimal SQL migration runner.
 *
 *   migrations/NNN_description.up.sql    applied in ascending order
 *   migrations/NNN_description.down.sql  reverses the matching up file
 *
 * Applied migrations are recorded in `schema_migrations`. MySQL/MariaDB
 * commit DDL implicitly, so a migration cannot be rolled back automatically
 * if it fails partway: keep each migration small and test its down file.
 *
 * Usage:
 *   node src/database/migrate.js up        apply all pending migrations
 *   node src/database/migrate.js down [n]  revert the last n (default 1)
 *   node src/database/migrate.js reset     revert all migrations
 *   node src/database/migrate.js status    list applied and pending
 */

const fs = require('node:fs/promises');
const path = require('node:path');
const mysql = require('mysql2/promise');
const { config } = require('../config/environment');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');
const UP_FILE = /^(\d{3}_[a-z0-9_]+)\.up\.sql$/;

async function openConnection() {
  const connection = await mysql.createConnection({
    host: config.database.host,
    port: config.database.port,
    user: config.database.user,
    password: config.database.password,
    database: config.database.name,
    multipleStatements: true,
    timezone: 'Z',
  });
  await connection.query("SET time_zone = '+00:00'");
  await connection.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name VARCHAR(190) NOT NULL,
       applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
       PRIMARY KEY (name)
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  return connection;
}

async function listMigrationFiles() {
  const files = await fs.readdir(MIGRATIONS_DIR);
  const names = files
    .map((file) => UP_FILE.exec(file))
    .filter(Boolean)
    .map((match) => match[1])
    .sort();
  for (const name of names) {
    if (!files.includes(`${name}.down.sql`)) {
      throw new Error(`Migration ${name} has no matching .down.sql file`);
    }
  }
  return names;
}

async function appliedMigrations(connection) {
  const [rows] = await connection.query('SELECT name FROM schema_migrations ORDER BY name');
  return rows.map((row) => row.name);
}

async function runFile(connection, name, direction) {
  const sql = await fs.readFile(path.join(MIGRATIONS_DIR, `${name}.${direction}.sql`), 'utf8');
  try {
    await connection.query(sql);
  } catch (error) {
    error.message = `Migration ${name} (${direction}) failed: ${error.message}`;
    throw error;
  }
}

async function migrateUp({ log = () => {} } = {}) {
  const connection = await openConnection();
  try {
    const applied = new Set(await appliedMigrations(connection));
    const pending = (await listMigrationFiles()).filter((name) => !applied.has(name));
    for (const name of pending) {
      await runFile(connection, name, 'up');
      await connection.query('INSERT INTO schema_migrations (name) VALUES (?)', [name]);
      log(`applied  ${name}`);
    }
    return pending;
  } finally {
    await connection.end();
  }
}

async function migrateDown({ steps = 1, log = () => {} } = {}) {
  const connection = await openConnection();
  try {
    const applied = await appliedMigrations(connection);
    const toRevert = applied.reverse().slice(0, steps);
    for (const name of toRevert) {
      await runFile(connection, name, 'down');
      await connection.query('DELETE FROM schema_migrations WHERE name = ?', [name]);
      log(`reverted ${name}`);
    }
    return toRevert;
  } finally {
    await connection.end();
  }
}

async function migrateReset(options = {}) {
  return migrateDown({ ...options, steps: Number.MAX_SAFE_INTEGER });
}

async function migrationStatus() {
  const connection = await openConnection();
  try {
    const applied = new Set(await appliedMigrations(connection));
    const files = await listMigrationFiles();
    return files.map((name) => ({ name, applied: applied.has(name) }));
  } finally {
    await connection.end();
  }
}

async function main(argv) {
  const [command = 'up', argument] = argv;
  const log = (line) => console.log(line);

  if (command === 'up') {
    const applied = await migrateUp({ log });
    console.log(applied.length ? `${applied.length} migration(s) applied.` : 'Nothing to migrate.');
  } else if (command === 'down') {
    const steps = argument ? Number.parseInt(argument, 10) : 1;
    if (!Number.isInteger(steps) || steps < 1) throw new Error('down expects a positive number of steps');
    const reverted = await migrateDown({ steps, log });
    console.log(reverted.length ? `${reverted.length} migration(s) reverted.` : 'Nothing to revert.');
  } else if (command === 'reset') {
    const reverted = await migrateReset({ log });
    console.log(`${reverted.length} migration(s) reverted.`);
  } else if (command === 'status') {
    for (const { name, applied } of await migrationStatus()) {
      console.log(`${applied ? '[x]' : '[ ]'} ${name}`);
    }
  } else {
    throw new Error(`Unknown command "${command}". Use up, down [n], reset or status.`);
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { migrateUp, migrateDown, migrateReset, migrationStatus };
