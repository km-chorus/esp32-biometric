'use strict';

/**
 * Creates an administrator account interactively. The password is typed at a
 * hidden prompt and never passed on the command line or stored in a file.
 *
 * Usage: npm run create-admin
 */

const readline = require('node:readline');
const { z } = require('zod');
const { getPool, closePool, isDuplicateKeyError } = require('../config/database');
const { hashPassword, passwordProblems } = require('../modules/auth/password');
const usersRepository = require('../modules/users/users.repository');
const { ROLES } = require('../utils/constants');

function ask(rl, question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    if (hidden) {
      // Suppress echo of typed characters while still showing the prompt.
      const originalWrite = rl._writeToOutput;
      rl._writeToOutput = function writeMasked(text) {
        if (text.startsWith(question)) originalWrite.call(rl, question);
      };
      rl.question(question, (answer) => {
        rl._writeToOutput = originalWrite;
        rl.output.write('\n');
        resolve(answer);
      });
    } else {
      rl.question(question, (answer) => resolve(answer.trim()));
    }
  });
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  try {
    console.log('Create administrator account\n');
    const fullName = await ask(rl, 'Full name: ');
    const email = (await ask(rl, 'Email: ')).toLowerCase();

    const identity = z
      .object({ fullName: z.string().min(2).max(150), email: z.email().max(190) })
      .safeParse({ fullName, email });
    if (!identity.success) {
      throw new Error(identity.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    }

    const password = await ask(rl, 'Password (input hidden): ', { hidden: true });
    const problems = passwordProblems(password);
    if (problems.length) throw new Error(`Password ${problems.join(' and ')}`);
    const confirmation = await ask(rl, 'Confirm password: ', { hidden: true });
    if (password !== confirmation) throw new Error('Passwords do not match.');

    const pool = getPool();
    const role = await usersRepository.findRoleByName(pool, ROLES.ADMINISTRATOR);
    if (!role) throw new Error('Administrator role not found. Run "npm run migrate" first.');

    const passwordHash = await hashPassword(password);
    try {
      const id = await usersRepository.create(pool, { roleId: role.id, fullName, email, passwordHash });
      console.log(`\nAdministrator created (user id ${id}).`);
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new Error(`A user with email ${email} already exists.`);
      throw error;
    }
  } finally {
    rl.close();
    await closePool();
  }
}

main().catch((error) => {
  console.error(`\nError: ${error.message}`);
  process.exitCode = 1;
});
