import { defineConfig, devices } from '@playwright/test';

/**
 * The game server for the hosted game (M8.8): `wrangler dev` as `npm run server` runs it, on a port of its own
 * (`e2e/hosted.spec.ts` has the same address).
 */
const HOSTED_ROOM_SERVER = 'http://127.0.0.1:8790';

/**
 * The game as it is hosted (`npm run hosted`, M6.9b): built for GitHub Pages' address, `/Random-Racing/`
 * (`npm run build:pages`), and served under it gzipped as a host would (`tools/serve.mjs`), with nothing at the
 * site's root. Apart from `npm run e2e`. Headless, but drawn on the graphics card (the flags below).
 * Since M8.8 it is built to use a local game server (`VITE_ROOM_SERVER`, as Pages is given the live one), started
 * beside it with its rooms kept apart (`server/.wrangler/hosted`); the server lets in 127.0.0.1:4174 by its own list.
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
  webServer: [
    {
      command: 'npm run build:pages && node tools/serve.mjs dist 4174 /Random-Racing/',
      url: 'http://127.0.0.1:4174/Random-Racing/',
      reuseExistingServer: false,
      timeout: 300_000,
      env: { VITE_ROOM_SERVER: HOSTED_ROOM_SERVER },
    },
    {
      command:
        'npx wrangler dev --config server/wrangler.jsonc --local --ip 127.0.0.1 --port 8790 --persist-to server/.wrangler/hosted --show-interactive-dev-session=false',
      url: `${HOSTED_ROOM_SERVER}/`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { WRANGLER_SEND_METRICS: 'false', X_LOCAL_OBSERVABILITY: 'false', WRANGLER_HIDE_BANNER: 'true' },
    },
  ],
});
