'use strict';

/**
 * Must be required FIRST in every test file. Points the app at a dedicated
 * test database before configuration is loaded (dotenv never overrides
 * variables that are already set).
 */

process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.TEST_DB_NAME || 'attendance_system_test';
process.env.SIMULATION_ENABLED = 'false';

if (!process.env.DB_NAME.endsWith('_test')) {
  throw new Error(`Refusing to run tests against "${process.env.DB_NAME}": the name must end with _test`);
}
