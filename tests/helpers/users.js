'use strict';

const { getPool } = require('../../src/config/database');
const { hashPassword } = require('../../src/modules/auth/password');
const usersRepository = require('../../src/modules/users/users.repository');

const TEST_PASSWORD = 'correct-horse-battery-staple';

/** Creates a staff user and returns its id. */
async function createUser({ email, fullName = 'Test User', role = 'administrator', active = true, password = TEST_PASSWORD }) {
  const pool = getPool();
  const roleRow = await usersRepository.findRoleByName(pool, role);
  const id = await usersRepository.create(pool, {
    roleId: roleRow.id, fullName, email, passwordHash: await hashPassword(password),
  });
  if (!active) await pool.query('UPDATE users SET is_active = 0 WHERE id = ?', [id]);
  return id;
}

/** Reads the CSRF token from a rendered page. */
function csrfFrom(html) {
  const match = /name="csrf-token" content="([^"]+)"/.exec(html);
  if (!match) throw new Error('No CSRF token on page');
  return match[1];
}

/** Signs `agent` in through the login form; returns the response. */
async function signIn(agent, email, password = TEST_PASSWORD) {
  const page = await agent.get('/login');
  return agent.post('/login').type('form').send({ _csrf: csrfFrom(page.text), email, password });
}

module.exports = { createUser, csrfFrom, signIn, TEST_PASSWORD };
