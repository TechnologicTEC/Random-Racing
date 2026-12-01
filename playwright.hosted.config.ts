import { defineConfig, devices } from '@playwright/test';

/**
 * The game as it is hosted (`npm run hosted`, M6.9b): built for GitHub Pages' address, `/Random-Racing/`
 * (`npm run build:pages`), and served under it gzipped as a host would (`tools/serve.mjs`), with nothing at the
 * site's root. Apart from `npm run e2e`. Headless, but drawn on the graphics card (the flags below).
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: /hosted\.spec\.ts/,
  outputDir: 'test-results',
  workers: 1,
  timeout: 240_000,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    headless: true,
    launchOptions: { args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] },
  },
  webServer: {
    command: 'npm run build:pages && node tools/serve.mjs dist 4174 /Random-Racing/',
    url: 'http://127.0.0.1:4174/Random-Racing/',
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
