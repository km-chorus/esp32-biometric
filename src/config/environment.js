'use strict';

/**
 * Loads and validates environment variables once, at startup.
 * The rest of the application imports `config` from here and never reads
 * process.env directly, so a missing or malformed setting fails fast with
 * a clear message instead of surfacing later as a confusing runtime error.
 */

const path = require('node:path');
const dotenv = require('dotenv');
const { z } = require('zod');
const { isValidTimeZone } = require('../utils/time');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

// Variables already present in the process (for example set by the test
// runner) take precedence over values in .env.
dotenv.config({ path: path.join(PROJECT_ROOT, '.env'), quiet: true });

const booleanString = (defaultValue) =>
  z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((value) => (value === undefined ? defaultValue : value === 'true' || value === '1'));

const databaseName = z
  .string()
  .regex(/^[A-Za-z0-9_]+$/, 'may only contain letters, digits and underscores');

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_NAME: z.string().default('Attendance Management System'),
  APP_TIMEZONE: z.string().default('UTC').refine(isValidTimeZone, 'must be an IANA time zone name, e.g. Africa/Nairobi'),
  TRUST_PROXY: booleanString(false),
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),

  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: databaseName,
  DB_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(100).default(10),

  SESSION_SECRET: z.string().min(32, 'must be at least 32 characters'),
  SESSION_MAX_AGE_MINUTES: z.coerce.number().int().min(5).max(1440).default(480),
  SESSION_COOKIE_SECURE: booleanString(undefined),

  DEVICE_ONLINE_TIMEOUT_SECONDS: z.coerce.number().int().min(10).default(90),
  DEVICE_CLOCK_SKEW_SECONDS: z.coerce.number().int().min(0).default(120),
  DEVICE_MAX_EVENT_AGE_HOURS: z.coerce.number().int().min(0).default(24),

  SIMULATION_ENABLED: booleanString(false),
});

/**
 * Pure function so it can be unit tested with arbitrary input.
 * @param {Record<string, string | undefined>} env
 */
function parseEnvironment(env) {
  const result = environmentSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }

  const e = result.data;
  const isProduction = e.NODE_ENV === 'production';

  if (isProduction && e.SIMULATION_ENABLED) {
    throw new Error(
      'Invalid environment configuration:\n  - SIMULATION_ENABLED must not be true when NODE_ENV=production'
    );
  }

  return Object.freeze({
    env: e.NODE_ENV,
    isProduction,
    isDevelopment: e.NODE_ENV === 'development',
    isTest: e.NODE_ENV === 'test',
    projectRoot: PROJECT_ROOT,
    app: Object.freeze({
      name: e.APP_NAME,
      host: e.HOST,
      port: e.PORT,
      timezone: e.APP_TIMEZONE,
      trustProxy: e.TRUST_PROXY,
      logLevel: e.LOG_LEVEL,
    }),
    database: Object.freeze({
      host: e.DB_HOST,
      port: e.DB_PORT,
      user: e.DB_USER,
      password: e.DB_PASSWORD,
      name: e.DB_NAME,
      connectionLimit: e.DB_CONNECTION_LIMIT,
    }),
    session: Object.freeze({
      secret: e.SESSION_SECRET,
      maxAgeMs: e.SESSION_MAX_AGE_MINUTES * 60 * 1000,
      // Secure cookies by default in production. Disable only for a LAN
      // deployment that is genuinely served over plain HTTP.
      cookieSecure: e.SESSION_COOKIE_SECURE === undefined ? isProduction : e.SESSION_COOKIE_SECURE,
    }),
    devices: Object.freeze({
      onlineTimeoutSeconds: e.DEVICE_ONLINE_TIMEOUT_SECONDS,
      clockSkewSeconds: e.DEVICE_CLOCK_SKEW_SECONDS,
      maxEventAgeHours: e.DEVICE_MAX_EVENT_AGE_HOURS,
    }),
    simulation: Object.freeze({
      enabled: e.SIMULATION_ENABLED,
    }),
  });
}

const config = parseEnvironment(process.env);

module.exports = { config, parseEnvironment };
