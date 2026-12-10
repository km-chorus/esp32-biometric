'use strict';

/**
 * Data access for staff users. Every function takes an `executor` (the pool or
 * a transaction connection) as its first argument.
 */

async function findRoleByName(executor, roleName) {
  const [rows] = await executor.query('SELECT id, name FROM roles WHERE name = ?', [roleName]);
  return rows[0] || null;
}

async function findByEmail(executor, email) {
  const [rows] = await executor.query(
    `SELECT u.id, u.full_name, u.email, u.password_hash, u.is_active, r.name AS role
       FROM users u
       JOIN roles r ON r.id = u.role_id
      WHERE u.email = ?`,
    [email]
  );
  return rows[0] || null;
}

async function create(executor, { roleId, fullName, email, passwordHash }) {
  const [result] = await executor.query(
    'INSERT INTO users (role_id, full_name, email, password_hash) VALUES (?, ?, ?, ?)',
    [roleId, fullName, email, passwordHash]
  );
  return result.insertId;
}

async function updateLastLogin(executor, userId) {
  await executor.query('UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?', [userId]);
}

module.exports = { findRoleByName, findByEmail, create, updateLastLogin };
