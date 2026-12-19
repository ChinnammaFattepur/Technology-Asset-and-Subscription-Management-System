import { test, expect } from '@playwright/test';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import User from '../../src/models/User.js';
import { getSeedTestPassword, USERS } from '../../src/seed/seedConfig.js';

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env.test'), quiet: true });

const apiBase = process.env.PRIMEPRO_TEST_API_BASE || 'http://127.0.0.1:5010/api';
const appBase = process.env.PRIMEPRO_TEST_WEB_URL || 'http://127.0.0.1:5175';
const roles = ['admin', 'manager', 'employee', 'viewer'];
const roleUsers = Object.fromEntries(USERS.map(user => [user.key, user]));

async function signIn(page, key) {
  const user = roleUsers[key];
  await page.goto(`${appBase}/login`);
  await page.getByLabel('Email Address').fill(user.email);
  await page.locator('input[type="password"]').fill(getSeedTestPassword());
  const loginResponse = page.waitForResponse(response =>
    response.url() === `${apiBase}/auth/login` && response.request().method() === 'POST'
  );
  const dashboardResponse = page.waitForResponse(response =>
    response.url() === `${apiBase}/dashboard/summary`
  );
  const servicesResponse = page.waitForResponse(response =>
    response.url().startsWith(`${apiBase}/services?limit=100`)
  );
  await page.getByRole('button', { name: 'Sign in' }).click();
  expect((await loginResponse).status()).toBe(200);
  await expect(page).toHaveURL(`${appBase}/dashboard`);
  expect((await dashboardResponse).status()).toBe(200);
  expect((await servicesResponse).status()).toBe(200);
  return user;
}

test.beforeAll(async () => {
  await mongoose.connect('mongodb://127.0.0.1:27017/primepro_test?replicaSet=rs0', { serverSelectionTimeoutMS: 3000 });
  if (mongoose.connection.name !== 'primepro_test' || mongoose.connection.host !== '127.0.0.1') {
    throw new Error('Auth dashboard tests refused a non-local or non-primepro_test database.');
  }
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required to test an expired signed token.');
  const health = await fetch(`${apiBase}/health`);
  if (!health.ok) throw new Error('Local test backend health check failed.');
  const seedUsers = await User.find({ email: { $in: USERS.map(user => user.email) } }).select('email role active').lean();
  if (seedUsers.length !== 4 || seedUsers.some(user => !user.active)) {
    throw new Error('Expected four active Phase 15.2 role accounts before auth tests.');
  }
});

test.afterAll(async () => {
  if (mongoose.connection.readyState === 1) await mongoose.disconnect();
});

for (const key of roles) {
  test(`Dashboard authentication, live data and refresh: ${roleUsers[key].role}`, async ({ page }) => {
    const user = await signIn(page, key);
    const authMe = await page.evaluate(async base => {
      const token = localStorage.getItem('primepro_token');
      const response = await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      return { status: response.status, role: body.user?.role };
    }, apiBase);
    expect(authMe).toEqual({ status: 200, role: user.role });

    const usersAccess = await page.evaluate(async base => {
      const token = localStorage.getItem('primepro_token');
      const response = await fetch(`${base}/users`, { headers: { Authorization: `Bearer ${token}` } });
      return response.status;
    }, apiBase);
    expect(usersAccess).toBe(key === 'admin' ? 200 : 403);

    const serviceCount = await page.evaluate(async base => {
      const token = localStorage.getItem('primepro_token');
      const response = await fetch(`${base}/services?limit=100`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await response.json();
      return body.total;
    }, apiBase);
    await expect(page.locator('.stat-card').filter({ hasText: 'Total Services' }).locator('.stat-value'))
      .toHaveText(String(serviceCount));

    const refreshedSummary = page.waitForResponse(response => response.url() === `${apiBase}/dashboard/summary`);
    const refreshedServices = page.waitForResponse(response => response.url().startsWith(`${apiBase}/services?limit=100`));
    await page.reload();
    expect((await refreshedSummary).status()).toBe(200);
    expect((await refreshedServices).status()).toBe(200);
    await expect(page.locator('.stat-card').filter({ hasText: 'Total Services' }).locator('.stat-value'))
      .toHaveText(String(serviceCount));
  });
}

test('Logout clears the session and a fresh browser login restores dashboard access', async ({ page }) => {
  await signIn(page, 'admin');
  await page.getByRole('button', { name: /Super Admin/ }).click();
  await page.getByRole('menuitem', { name: 'Logout' }).click();
  await expect(page).toHaveURL(`${appBase}/login`);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('primepro_token'))).toBeNull();
  await signIn(page, 'admin');
  await expect(page.getByRole('heading', { name: /Good Morning/ })).toBeVisible();
});

for (const mode of ['invalid', 'expired']) {
  test(`${mode} JWT is rejected, cleared from storage and redirected to login`, async ({ page }) => {
    const user = await signIn(page, 'admin');
    const dbUser = await User.findOne({ email: user.email }).select('+tokenVersion').lean();
    const invalidToken = mode === 'invalid'
      ? 'not-a-valid-jwt'
      : jwt.sign({ id: dbUser._id, tokenVersion: dbUser.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: -1 });
    await page.evaluate(token => localStorage.setItem('primepro_token', token), invalidToken);
    const rejected = page.waitForResponse(response =>
      response.url() === `${apiBase}/dashboard/summary` && response.status() === 401
    );
    await page.reload();
    expect((await rejected).status()).toBe(401);
    await expect(page).toHaveURL(new RegExp(`${appBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/login(?:\\?.*)?$`));
    await expect.poll(() => page.evaluate(() => ({
      token: localStorage.getItem('primepro_token'),
      user: localStorage.getItem('primepro_user')
    }))).toEqual({ token: null, user: null });
  });
}
