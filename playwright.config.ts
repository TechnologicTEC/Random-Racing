import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // Frame times on a real graphics card have their own run (`npm run perf`, playwright.perf.config.ts), and so
  // has the built game's load time (`npm run load`, playwright.load.config.ts), and the game as hosted
  // (`npm run hosted`, playwright.hosted.config.ts) and the version 1 table (`npm run version1`, playwright.version1.config.ts).
  testIgnore: /(perf|load|hosted|version1|server)\.spec\.ts/,
  outputDir: 'test-results',
  fullyParallel: true,
  // Each page generates whole islands and draws in software (a flying page takes about a second a frame since the grass, 14d).
  // More browsers than this at once and every core is busy: worlds stop loading in time (four at once failed six tests in 15e).
  workers: 3,
  timeout: 60_000,
  // Waiting for a new seed means waiting for a whole world, which can take a few seconds in Firefox on a busy machine.
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    viewport: { width: 1280, height: 800 },
  },
  webServer: [
    {
      command: 'npm run dev',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: true,
    },
    // The game server (M8.3), for the online specs (M8.7c, `e2e/online.spec.ts`): `wrangler dev` on 8787, the address
    // the page talks to in development. Its own spec (`npm run server:test`) runs another on 8788.
    {
      command: 'npm run server -- --show-interactive-dev-session=false',
      url: 'http://127.0.0.1:8787/',
      reuseExistingServer: true,
      timeout: 60_000,
      env: { WRANGLER_SEND_METRICS: 'false', X_LOCAL_OBSERVABILITY: 'false', WRANGLER_HIDE_BANNER: 'true' },
    },
  ],
  // The car's sound (M6.4b) starts on the first key in a test: Playwright's Chromium is muted already, and Firefox is
  // turned down to nothing, so a run of the suite is silent. Tests read what the sound is set to, never what is heard.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, grepInvert: /@budget/ },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0' } } }, grepInvert: /@budget/ },
    // Timings against the brief's budgets run on their own once everything else has finished: while four
    // browsers draw islands in software at once, every core is busy and a world takes three or four times as long.
    // The two run one after the other too: side by side, Chromium's world took 3.2 to 4.3 s instead of 1.1 to 2.2 s.
    { name: 'chromium-budget', use: { ...devices['Desktop Chrome'] }, grep: /@budget/, dependencies: ['chromium', 'firefox'] },
    { name: 'firefox-budget', use: { ...devices['Desktop Firefox'] }, grep: /@budget/, dependencies: ['chromium-budget'] },
  ],
});
