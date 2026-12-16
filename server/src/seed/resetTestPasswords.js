import { randomBytes } from 'node:crypto';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import User from '../models/User.js';
import { connectConfiguredTestDB } from '../config/testDb.js';
import { getSeedTestPassword, USERS } from './seedConfig.js';

const serverDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.join(serverDirectory, '.env.test'), override: true, quiet: true });
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= randomBytes(48).toString('hex');

const expectedUsers = USERS.map(({ email, role }) => ({ email, role }));
const expectedEmails = expectedUsers.map(({ email }) => email);

function assertVerifiedTestDatabase(identity) {
  if (
    !identity || identity.database !== 'primepro_test' ||
    mongoose.connection.readyState !== 1 || mongoose.connection.name !== 'primepro_test' ||
    mongoose.connection.host !== identity.host
  ) {
    throw new Error('Password reset refused because the active database is not verified primepro_test.');
  }
}

async function verifySuperAdminLogin(password) {
  const { default: app } = await import('../app.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'qa.admin@primepro-test.invalid', password })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.user?.email !== 'qa.admin@primepro-test.invalid' || result.user?.role !== 'Super Admin') {
      throw new Error('Super Admin login verification failed after the test password reset.');
    }
    return { verified: true, email: result.user.email, role: result.user.role };
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

async function main() {
  const password = getSeedTestPassword();
  const identity = await connectConfiguredTestDB();
  assertVerifiedTestDatabase(identity);

  const existing = await User.find({ email: { $in: expectedEmails } })
    .select('email role active')
    .lean();
  const byEmail = new Map(existing.map(user => [user.email, user]));
  const invalidAccounts = expectedUsers.filter(({ email, role }) => {
    const user = byEmail.get(email);
    return !user || user.role !== role || user.active !== true;
  });
  if (existing.length !== expectedUsers.length || invalidAccounts.length) {
    throw new Error('Password reset refused because the complete active QA fixture account set is not present with its expected roles.');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  assertVerifiedTestDatabase(identity);
  const result = await User.updateMany(
    { $or: expectedUsers.map(({ email, role }) => ({ email, role, active: true })) },
    { $set: { password: passwordHash } },
    { runValidators: true }
  );
  if (result.matchedCount !== expectedUsers.length || result.modifiedCount !== expectedUsers.length) {
    throw new Error('Password reset did not update the complete expected QA account set.');
  }

  assertVerifiedTestDatabase(identity);
  const login = await verifySuperAdminLogin(password);
  console.log(JSON.stringify({
    database: identity.database,
    updatedAccounts: result.modifiedCount,
    accounts: expectedUsers,
    passwordHashing: 'bcrypt cost 12',
    superAdminLogin: login
  }, null, 2));
}

try {
  await main();
} catch (error) {
  console.error(`Test account password reset failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
