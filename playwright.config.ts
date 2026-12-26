import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against the production build served under the same
// subpath that GitHub Pages uses, so asset and worker URLs are exercised for real.
const PORT = 4173;
const BASE = '/Flashcards/';
// Claude Code cloud sessions have this Chromium in place of the one Playwright downloads.
const CLOUD_CHROMIUM = '/opt/pw-browsers/chromium';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Every test starts with its own empty browser storage, so they can all run at once.
  fullyParallel: true,
  workers: 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}${BASE}`,
    trace: 'retain-on-failure',
    acceptDownloads: true,
    launchOptions: existsSync(CLOUD_CHROMIUM) ? { executablePath: CLOUD_CHROMIUM } : {},
  },
  projects: [
    // Desktop runs with reduced motion, phones with every animation, so both ways get used.
    { name: 'desktop', use: { ...devices['Desktop Chrome'], contextOptions: { reducedMotion: 'reduce' } }, testIgnore: /(mobile|glass)\.spec\.ts/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /(mobile|glass)\.spec\.ts/ },
  ],
  webServer: {
    // The same build as `npm run build:pages`, minus the type-check that `npm run typecheck` does.
    command: `node scripts/copy-assets.mjs && npx vite build && npx vite preview --port ${PORT} --strictPort`,
    env: { BASE_PATH: BASE },
    url: `http://localhost:${PORT}${BASE}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
