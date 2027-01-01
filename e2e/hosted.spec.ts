import { expect, test, type Page } from '@playwright/test';
import { PROTOCOL, encodeMessage } from '../src/net/protocol';
import { openMultiplayer, startTimeTrial } from './menus';
import { isError } from './errors';

/**
 * The game as it is hosted (M6.9b, Tane 2026-12-02: GitHub Pages, at `/Random-Racing/` under the site). Run with
 * `npm run hosted`, which builds it for that address (`npm run build:pages`) and serves `dist/` under it as a host
 * would (`tools/serve.mjs`), with nothing at the site's root. Every file the page and its workers ask for must come
 * from under the base, and the address must stay under it as islands change.
 */
const BASE = '/Random-Racing/';
const SERVER = 'http://127.0.0.1:4174';
/** The game server the hosted game is built to use (M8.8; `playwright.hosted.config.ts` starts it). */
const ROOM_SERVER = 'http://127.0.0.1:8790';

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
    if (isError(message)) errors.push(message.text());
  });
  await served(true);
  await openTitle(page, 'seed=7');
  await expect(page).toHaveTitle(/ · Random Racing$/);
  // The bot's ghost is worked out in its own worker, which loads the engine too.
  await expect(body(page)).toHaveAttribute('data-bot-ghost', 'ready', { timeout: 120_000 });

  // The time trial from the title's Single player card; the key starts the sound, which fetches its files.
  await startTimeTrial(page);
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

test('the hosted game makes a room on its game server and is let in (M8.8)', async ({ page }) => {
  await openTitle(page, 'seed=7');
  // From the hosted page, as the lobby does: a room made with POST /rooms, then joined by its WebSocket with `hello`.
  // The server lets the page in by its address (its Origin), so this fails for a site it does not know.
  const joined = await page.evaluate(
    async ({ server, hello, leave }) => {
      const made = await fetch(`${server}/rooms`, { method: 'POST' });
      const { code } = (await made.json()) as { code: string };
      const first = await new Promise<string>((resolve, reject) => {
        const socket = new WebSocket(`${server.replace(/^http/, 'ws')}/rooms/${code}`);
        socket.onopen = () => socket.send(hello);
        socket.onmessage = (event) => {
          socket.send(leave);
          socket.close();
          resolve(String(event.data));
        };
        socket.onerror = () => reject(new Error('the socket failed'));
        setTimeout(() => reject(new Error('no answer in 10 s')), 10_000);
      });
      return { status: made.status, code, first: JSON.parse(first) as { type: string; slot?: number } };
    },
    {
      server: ROOM_SERVER,
      hello: encodeMessage({ type: 'hello', protocol: PROTOCOL, name: 'Hosted' }),
      leave: encodeMessage({ type: 'leave' }),
    },
  );
  expect(joined.status).toBe(201);
  expect(joined.code).toMatch(/^[A-Z]{4}$/);
  expect(joined.first.type).toBe('welcome');
  expect(joined.first.slot).toBe(1);
});

// ---------------------------------------------------------------- A race of two on the hosted game (M8.8)

/**
 * Two players' pages, both on the hosted game, race one room to the end: the host makes the room, the guest joins by
 * its link (under `/Random-Racing/` too), and each kart is driven by a stand-in racer (`standin=`, developer mode: an
 * online race is stepped by the shared clock, so it cannot be fed inputs at once). Seed 42, a shorter race than any of seeds 1
 * to 28 (the bot's ghost 1:54), with no computer racers: the race ends as soon as both players are in. Drawn light, on the
 * graphics card (this config's flags), so both pages step their karts at full speed.
 */
const RACE_SEED = 42;
const LIGHT_RACE = 'quality=low&still=1&dev=1&decor=off&grass=off&water=off&shadows=off';
const onlineState = (page: Page) => page.evaluate(() => window.seedCircuit.view!.online.state());
const raceState = (page: Page) => page.evaluate(() => window.seedCircuit.view!.online.race());

/** The results' rows as a page lists them: each kart's slot, name (without "(you)") and time, in place order. */
async function resultRows(page: Page): Promise<{ slot: string; name: string; time: string }[]> {
  const rows = page.getByTestId('results-row');
  const out: { slot: string; name: string; time: string }[] = [];
  for (let k = 0; k < (await rows.count()); k++) {
    const row = rows.nth(k);
    out.push({
      slot: (await row.getAttribute('data-slot'))!,
      name: (await row.locator('.world-results-name').textContent())!.replace(/ \(you\)$/, ''),
      time: (await row.locator('.world-results-time').textContent())!,
    });
  }
  return out;
}

test('a race of two: the host and a guest who joined by the link race the hosted game to the end and see the same results (M8.8)', async ({ browser }) => {
  test.setTimeout(240_000);
  const started = Date.now();
  const say = (what: string) => console.log(`${((Date.now() - started) / 1000).toFixed(0)} s: ${what}`);
  const errors: string[] = [];
  const player = async (): Promise<Page> => {
    const page = await (await browser.newContext()).newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    return page;
  };
  const host = await player();
  const guest = await player();

  // The host: Multiplayer, Host a room (the name given), then no racers.
  await openTitle(host, `seed=${RACE_SEED}&${LIGHT_RACE}&name=Tane&standin=hard`);
  await openMultiplayer(host);
  await expect(host.getByTestId('menu-choice').filter({ hasText: 'Host a room' })).toBeFocused();
  await host.keyboard.press('Enter');
  await expect(body(host)).toHaveAttribute('data-screen', 'lobby');
  await expect.poll(async () => (await onlineState(host)).status, { timeout: 15_000 }).toBe('open');
  await expect(host.getByTestId('menu-choice').filter({ hasText: 'Start race' })).toBeFocused();
  for (let k = 0; k < 3; k++) await host.keyboard.press('ArrowUp');
  // Down to 0 a step at a time, each once the room's racers have stayed the same for half a second (as `online.spec.ts`
  // does: the server cuts off a flood of settings, and an older room message may show the step before for a moment).
  const settledRacers = async (): Promise<number> => {
    let last = (await onlineState(host)).room!.settings.racers;
    for (;;) {
      await host.waitForTimeout(500);
      const now = (await onlineState(host)).room!.settings.racers;
      if (now === last) return now;
      last = now;
    }
  };
  for (let k = 0; k < 12 && (await settledRacers()) > 0; k++) await host.keyboard.press('ArrowLeft');
  expect(await settledRacers()).toBe(0);
  for (let k = 0; k < 3; k++) await host.keyboard.press('ArrowDown');
  await expect(host.getByTestId('menu-choice').filter({ hasText: 'Start race' })).toBeFocused();
  await expect(host.getByTestId('room-row-value')).toHaveText([new RegExp(`v1-${RACE_SEED}$`), '0', /.+/, 'On']);
  const { link } = await onlineState(host);
  // The room's link is the hosted game's own address.
  expect(link).toMatch(new RegExp(`^${SERVER}${BASE.replace(/\//g, '\\/')}\\?room=[A-Z]{4}$`));
  say('the room made');

  // The guest: the link, straight into the lobby (the name given), welcomed in slot 2; it builds the island and is ready.
  await guest.goto(`${link}&${LIGHT_RACE}&name=Sam&standin=hard`);
  await expect(body(guest)).toHaveAttribute('data-screen', 'lobby', { timeout: 60_000 });
  await expect.poll(async () => (await onlineState(guest)).slot, { timeout: 15_000 }).toBe(2);
  expect(new URL(guest.url()).pathname).toBe(BASE);
  await expect(host.getByTestId('lobby-name')).toHaveText(['Tane (you)', 'Sam'], { timeout: 15_000 });
  await expect(host.getByTestId('lobby-player').nth(1).getByTestId('lobby-status')).toHaveText('ready', { timeout: 60_000 });
  say('the guest ready');

  // Start race: both pages race the same two karts.
  await host.keyboard.press('Enter');
  for (const page of [host, guest]) {
    await expect(body(page)).toHaveAttribute('data-screen', 'online', { timeout: 20_000 });
    await expect(body(page)).toHaveAttribute('data-online-race', 'racing', { timeout: 30_000 });
  }
  const hostRace = (await raceState(host))!;
  const guestRace = (await raceState(guest))!;
  expect(hostRace.slots).toEqual([1, 2]);
  expect(guestRace.slots).toEqual(hostRace.slots);
  expect(hostRace.slots[hostRace.yours]).toBe(1);
  expect(guestRace.slots[guestRace.yours]).toBe(2);
  say('racing');

  // To the end: the server's results on both pages, the same two players in the same order, each with a time.
  for (const page of [host, guest]) {
    await expect(body(page)).toHaveAttribute('data-screen', 'onlineResults', { timeout: 180_000 });
    await expect(body(page)).toHaveAttribute('data-results-over', 'true', { timeout: 30_000 });
  }
  say('the results');
  const rows = await resultRows(host);
  expect(rows.map((row) => row.name).sort()).toEqual(['Sam', 'Tane']);
  for (const row of rows) expect(row.time).toMatch(/^\d:\d\d\.\d\d\d$/);
  expect(await resultRows(guest)).toEqual(rows);
  console.log(`results ${JSON.stringify(rows)}`);

  // Then both are back in the room's lobby.
  for (const page of [host, guest]) await expect(body(page)).toHaveAttribute('data-screen', 'lobby', { timeout: 30_000 });
  expect(errors).toEqual([]);
  await host.context().close();
  await guest.context().close();
});
