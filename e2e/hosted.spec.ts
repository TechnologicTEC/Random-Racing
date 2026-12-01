import { expect, test, type Page } from '@playwright/test';

/**
 * The game as it is hosted (M6.9b, Tane 2026-12-02: GitHub Pages, at `/Random-Racing/` under the site). Run with
 * `npm run hosted`, which builds it for that address (`npm run build:pages`) and serves `dist/` under it as a host
 * would (`tools/serve.mjs`), with nothing at the site's root. Every file the page and its workers ask for must come
 * from under the base, and the address must stay under it as islands change.
 */
const BASE = '/Random-Racing/';
const SERVER = 'http://127.0.0.1:4174';

interface Served {
  bytes: number;
  requests: number;
  paths: Record<string, number>;
  /** Paths asked for that the server did not have. */
  missing: string[];
}
const served = async (reset: boolean): Promise<Served> => (await fetch(`${SERVER}/__served${reset ? '?reset=1' : ''}`)).json();

const body = (page: Page) => page.locator('body');

async function openTitle(page: Page, query: string): Promise<void> {
  await page.goto(`${SERVER}${BASE}?${query}`);
  await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 60_000 });
  await expect(body(page)).toHaveAttribute('data-drive-step', /\d+/, { timeout: 60_000 });
  await expect(body(page)).toHaveAttribute('data-screen', 'title');
}

test('opens and races from under /Random-Racing/, every file from under it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await served(true);
  await openTitle(page, 'seed=7');
  await expect(page).toHaveTitle(/ · Random Racing$/);
  // The bot's ghost is worked out in its own worker, which loads the engine too.
  await expect(body(page)).toHaveAttribute('data-bot-ghost', 'ready', { timeout: 120_000 });

  // Race from the title; the key starts the sound, which fetches its files.
  await page.keyboard.press('Enter');
  await expect(body(page)).toHaveAttribute('data-screen', 'race');
  expect((await page.evaluate(() => window.seedCircuit.drive!.state()))!.race?.phase).toBe('countdown');
  await expect
    .poll(async () => (await page.evaluate(() => window.seedCircuit.sound!.status())).files, { timeout: 30_000 })
    .toEqual({ countdown: 'ready', gravel: 'ready', finish: 'ready' });

  const sent = await served(false);
  const paths = Object.keys(sent.paths);
  expect(sent.missing, 'asked for and not found').toEqual([]);
  expect(paths.filter((path) => !path.startsWith(BASE)), 'asked for outside /Random-Racing/').toEqual([]);
  // The engine, the sounds, an effect picture and both workers came, each from under the base.
  for (const kind of [/\.wasm$/, /\/sounds\/countdown\.ogg$/, /\/effects\/.+\.png$/, /gen\.worker.*\.js$/, /bot\.worker.*\.js$/]) {
    expect(paths.some((path) => kind.test(path)), `nothing matching ${kind} was sent`).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('a typed seed and a new island keep the address under /Random-Racing/', async ({ page }) => {
  await openTitle(page, 'seed=7');
  await page.getByTestId('seed-input').fill('48213');
  await page.getByTestId('seed-input').press('Enter');
  await expect(body(page)).toHaveAttribute('data-world-seed', '48213', { timeout: 60_000 });
  await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 60_000 });
  let address = new URL(page.url());
  expect(address.pathname).toBe(BASE);
  expect(address.searchParams.get('seed')).toBe('48213');

  await page.getByTestId('world-new').click();
  await expect(body(page)).not.toHaveAttribute('data-world-seed', '48213', { timeout: 60_000 });
  await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 60_000 });
  address = new URL(page.url());
  expect(address.pathname).toBe(BASE);

  // Reloading the address opens the same island again.
  const seed = await body(page).getAttribute('data-world-seed');
  await page.reload();
  await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 60_000 });
  await expect(body(page)).toHaveAttribute('data-world-seed', seed!);
});
