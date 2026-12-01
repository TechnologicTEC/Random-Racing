import { defineConfig, devices } from '@playwright/test';

/**
 * How long the built game takes to open on slow connections (`npm run load`, M6.7a). Apart from `npm run e2e`:
 * it builds the game and serves `dist/` gzipped as a host would (`tools/serve.mjs`), not the dev server.
 * Headless, but drawn on the graphics card (the flags below), so it opens no window.
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: /load\.spec\.ts/,
  outputDir: 'test-results',
  // One page at a time, so nothing else shares the computer or the connection while a page opens.
  workers: 1,
  timeout: 180_000,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    viewport: { width: 1920, height: 1080 },
    launchOptions: { args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] },
  },
  webServer: {
    command: 'npm run build && node tools/serve.mjs dist 4173',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
