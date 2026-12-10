'use strict';

require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const { resetDatabase } = require('../helpers/database');
const { migrationStatus, migrateDown, migrateUp } = require('../../src/database/migrate');
const { getPool, closePool } = require('../../src/config/database');

const EXPECTED_TABLES = [
  'attendance_adjustments', 'attendance_records', 'attendance_sessions', 'audit_logs', 'classes',
  'device_events', 'devices', 'examination_classes', 'examination_students', 'examinations',
  'fingerprint_enrollments', 'http_sessions', 'roles', 'schema_migrations', 'session_roster',
  'student_classes', 'students', 'users',
];

test.before(resetDatabase);
test.after(closePool);

test('all migrations are applied', async () => {
  const status = await migrationStatus();
  assert.ok(status.length >= 8);
  assert.ok(status.every((m) => m.applied), 'every migration should be applied');
});

test('creates every expected table', async () => {
  const [rows] = await getPool().query(
    'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name'
  );
  const tables = rows.map((row) => row.name);
  for (const table of EXPECTED_TABLES) {
    assert.ok(tables.includes(table), `missing table ${table}`);
  }
});

test('seeds the two staff roles', async () => {
  const [rows] = await getPool().query('SELECT name FROM roles ORDER BY name');
  assert.deepEqual(rows.map((r) => r.name), ['administrator', 'attendance_operator']);
});

test('the latest migration can be reverted and re-applied', async () => {
  const reverted = await migrateDown({ steps: 1 });
  assert.equal(reverted.length, 1);
  const reapplied = await migrateUp();
  assert.deepEqual(reapplied, reverted);
});
