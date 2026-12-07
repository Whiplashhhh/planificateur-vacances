import { defineConfig, devices } from '@playwright/test';

const captures = !!process.env.CAPTURES;
const bureau = { viewport: { width: 1440, height: 900 } };
const mobile = { ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, defaultBrowserType: 'chromium' as const };

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.PW_BASE_URL || 'http://127.0.0.1:5173',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    trace: 'retain-on-failure',
    acceptDownloads: true,
  },
  projects: captures
    ? [
        { name: 'bureau-clair', use: { ...bureau, colorScheme: 'light' } },
        { name: 'bureau-sombre', use: { ...bureau, colorScheme: 'dark' } },
        { name: 'mobile-clair', use: { ...mobile, colorScheme: 'light' } },
        { name: 'mobile-sombre', use: { ...mobile, colorScheme: 'dark' } },
      ]
    : [{ name: 'bureau-clair', use: { ...bureau, colorScheme: 'light' } }],
});
