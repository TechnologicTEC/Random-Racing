import { defineConfig } from '@playwright/test';

/**
 * The game server's own run (M8.3, `npm run server:test`): `e2e/server.spec.ts` talks to `wrangler dev` with Node's
 * WebSockets and no browser. Its server is on port 8788, so `npm run server` (8787) can run beside it, keeps its rooms
 * apart (`server/.wrangler/test`), and lets a new room ask for faster timers (`ROOM_TEST`, `server/index.ts`).
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: /server\.spec\.ts/,
  outputDir: 'test-results/server',
  fullyParallel: true,
  workers: 2,
  timeout: 120_000,
  reporter: [['list']],
  webServer: {
    command:
      'npx wrangler dev --config server/wrangler.jsonc --local --ip 127.0.0.1 --port 8788 --persist-to server/.wrangler/test --var ROOM_TEST:on --show-interactive-dev-session=false',
    url: 'http://127.0.0.1:8788/',
    reuseExistingServer: false,
    timeout: 60_000,
    // Without the local traces wrangler keeps for its dashboard: at the load test's rate (1,600 messages a second in)
    // their collector falls behind and floods the log.
    env: { WRANGLER_SEND_METRICS: 'false', X_LOCAL_OBSERVABILITY: 'false', WRANGLER_HIDE_BANNER: 'true' },
  },
  projects: [{ name: 'server' }],
});
