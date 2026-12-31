import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3101',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'STITCHGRID_AUTH_ENABLED=false STITCHGRID_DB=:memory: PORT=3101 bun ../api/src/index.ts',
    url: 'http://127.0.0.1:3101/api/health',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
