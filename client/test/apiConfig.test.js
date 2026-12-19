import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { resolveApiBaseURL } from '../src/services/apiConfig.js';

test('production API URL normalizes origin and /api forms', () => {
  assert.equal(resolveApiBaseURL({ mode: 'production', viteApiUrl: 'https://api.example.invalid' }), 'https://api.example.invalid/api');
  assert.equal(resolveApiBaseURL({ mode: 'production', viteApiUrl: 'https://api.example.invalid/api/' }), 'https://api.example.invalid/api');
});
test('production requires configured API URL and never falls back to localhost', () => {
  assert.throws(() => resolveApiBaseURL({ mode: 'production' }), /VITE_API_URL/);
});
test('preview builds use the Preview API and reject the Production API', () => {
  assert.equal(resolveApiBaseURL({ mode: 'production', vercelEnv: 'preview', viteApiUrl: 'https://primepro-pk54njkxw-chinnammafattepur.vercel.app/api' }), 'https://primepro-pk54njkxw-chinnammafattepur.vercel.app/api');
  assert.throws(() => resolveApiBaseURL({ mode: 'production', vercelEnv: 'preview', viteApiUrl: 'https://primepro-api.vercel.app/api' }), /Preview builds must not use the Production API/);
  assert.throws(() => resolveApiBaseURL({ mode: 'production', vercelEnv: 'preview' }), /VITE_API_URL/);
});
test('Production builds can use the Production API when explicitly configured', () => {
  assert.equal(resolveApiBaseURL({ mode: 'production', vercelEnv: 'production', viteApiUrl: 'https://primepro-api.vercel.app/api' }), 'https://primepro-api.vercel.app/api');
});
test('development and test API origins remain stable', () => {
  assert.equal(resolveApiBaseURL({ mode: 'development' }), 'http://localhost:5000/api');
  assert.equal(resolveApiBaseURL({ mode: 'test' }), 'http://127.0.0.1:5001/api');
});
test('Vercel frontend uses the SPA index fallback for direct route navigation', () => {
  const config = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(config.rewrites, [{ source: '/(.*)', destination: '/index.html' }]);
});
