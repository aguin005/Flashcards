import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against the production build served under the same
// subpath that GitHub Pages uses, so asset and worker URLs are exercised for real.
const PORT = 4173;
const BASE = '/Flashcards/';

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
    // Recording slows every test down, so CI records only when it retries a failed one.
    // To record a local run, add `--trace on`.
    trace: 'on-first-retry',
    acceptDownloads: true,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /(mobile|glass)\.spec\.ts/ },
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
