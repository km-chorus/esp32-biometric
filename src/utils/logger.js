'use strict';

/**
 * Minimal levelled logger writing one line per entry. Kept dependency-free;
 * can be swapped for a structured logger later without changing call sites.
 */

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

function currentLevel() {
  // Read lazily so the logger can be used before configuration is loaded.
  const configured = process.env.LOG_LEVEL;
  if (process.env.NODE_ENV === 'test' && !configured) return LEVELS.warn;
  return LEVELS[configured] ?? LEVELS.info;
}

function write(level, message, context) {
  if (LEVELS[level] > currentLevel()) return;
  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${message}`;
  const stream = level === 'error' || level === 'warn' ? console.error : console.log;
  if (context === undefined) {
    stream(line);
  } else if (context instanceof Error) {
    stream(line, '\n', context.stack || context.message);
  } else {
    stream(line, JSON.stringify(context));
  }
}

module.exports = {
  error: (message, context) => write('error', message, context),
  warn: (message, context) => write('warn', message, context),
  info: (message, context) => write('info', message, context),
  debug: (message, context) => write('debug', message, context),
};
