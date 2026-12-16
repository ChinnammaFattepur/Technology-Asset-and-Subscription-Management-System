import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/browser',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  timeout: 60_000,
  use: {
    baseURL: process.env.PRIMEPRO_TEST_WEB_URL || 'http://127.0.0.1:5174',
    browserName: 'chromium',
    launchOptions: {
      executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    viewport: { width: 1920, height: 1080 }
  },
  outputDir: process.env.PHASE16_OUTPUT_DIR || './test-results/phase16'
});
