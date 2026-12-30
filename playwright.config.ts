import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'browser-tests',
  outputDir: 'node_modules/.playwright',
  use: {
    baseURL: 'http://app.localhost:8082',
    // Uses the browser that Windows already has. Elsewhere: npx playwright install chromium
    channel: process.platform === 'win32' ? 'msedge' : undefined,
  },
});
