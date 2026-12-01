import { defineConfig, devices } from '@playwright/test';

/**
 * The brief's version 1 table, line by line (`npm run version1`, M6.9c), in the three browsers version 1 is for:
 * the installed Chrome and Edge (Playwright's `chrome` and `msedge` channels) and Playwright's Firefox, on the game as
 * hosted (built for `/Random-Racing/` and served under it, as `npm run hosted` does). Apart from `npm run e2e`.
 * Chrome and Edge draw on the graphics card; sound is muted in all three.
 */
const card = ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio'];

export default defineConfig({
  testDir: 'e2e',
  testMatch: /version1\.spec\.ts/,
  outputDir: 'test-results',
  fullyParallel: true,
  workers: 2,
  timeout: 300_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4174',
    viewport: { width: 1280, height: 800 },
  },
  projects: [
    { name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome', launchOptions: { args: card } } },
    { name: 'edge', use: { ...devices['Desktop Edge'], channel: 'msedge', launchOptions: { args: card } } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0' } } } },
  ],
  webServer: {
    command: 'npm run build:pages && node tools/serve.mjs dist 4174 /Random-Racing/',
    url: 'http://127.0.0.1:4174/Random-Racing/',
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
