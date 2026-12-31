import { chromium, expect, firefox, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { slotCss } from '../src/app/lobby';
import { RACER_NAMES } from '../src/app/racersCard';
import { decodeServer, encodeMessage, PROTOCOL } from '../src/net/protocol';
import type { RoomSettings } from '../src/net/types';
import { openMultiplayer } from './menus';

/**
 * The lobby on the page (M8.7c), two pages against the game server (`npm run server`, port 8787, which
 * playwright.config.ts starts beside the dev server): hosting a room from the Multiplayer card, joining it by its code and
 * by its link, each page seeing the other's name and colour, the host's settings on the guest's card, the guest loading
 * the newest island only, a box's Esc, leaving, a reload taking back its slot, a closed page shown as gone, a 9th player
 * refused, and pictures of the cards. Each page in its own browser context, so they are two players; drawn light
 * (`quality=low`, `still=1`), one test at a time.
 */
test.describe.configure({ mode: 'serial' });

/** The page as light as it goes: low quality, everything held still. */
const LIGHT = 'quality=low&still=1';
/** The game on the development server: one of the addresses the server lets in (`server/wrangler.jsonc`). */
const ORIGIN = 'http://127.0.0.1:5173';

const body = (page: Page) => page.locator('body');
const choices = (page: Page) => page.getByTestId('menu-choice');
const players = (page: Page) => page.getByTestId('lobby-player');
const state = (page: Page) => page.evaluate(() => window.seedCircuit.view!.online.state());
const online = (page: Page) => page.evaluate(() => ({ asked: window.seedCircuit.view!.online.islandsAsked(), sent: window.seedCircuit.view!.online.loadedSent() }));

/** A page of its own (a player of its own): Chromium's may read what the page copies. */
async function newPlayer(browser: Browser, browserName: string, clipboard = false): Promise<Page> {
  const context = await browser.newContext(browserName === 'chromium' && clipboard ? { permissions: ['clipboard-read', 'clipboard-write'] } : {});
  return context.newPage();
}

async function openTitle(page: Page, seed: number): Promise<void> {
  await page.goto(`/?seed=${seed}&${LIGHT}`);
  await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
  await expect(body(page)).toHaveAttribute('data-screen', 'title');
}

/** On the Multiplayer card, with the choice on the name box: the name typed and kept, the choice on Host a room. */
async function typeName(page: Page, name: string): Promise<void> {
  await expect(page.getByTestId('name-input')).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(choices(page).filter({ hasText: 'Host a room' })).toBeFocused();
}

/** From the title: Multiplayer, a name, Host a room; in the room's lobby, welcomed in slot 1. Gives the room's code and link. */
async function hostRoom(page: Page, name: string): Promise<{ code: string; link: string }> {
  await openMultiplayer(page);
  await typeName(page, name);
  await page.keyboard.press('Enter');
  await expect(body(page)).toHaveAttribute('data-screen', 'lobby');
  await expect.poll(async () => (await state(page)).status, { timeout: 15_000 }).toBe('open');
  const { code, link, slot, host } = await state(page);
  expect(slot).toBe(1);
  expect(host).toBe(true);
  return { code: code!, link: link! };
}

/** From the title: Multiplayer, a name, then the room's code typed as given; in the lobby, welcomed. */
async function joinByCode(page: Page, name: string, typed: string): Promise<void> {
  await openMultiplayer(page);
  await typeName(page, name);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('code-input')).toBeFocused();
  await page.keyboard.type(typed);
  await page.keyboard.press('Enter');
  await expect(body(page)).toHaveAttribute('data-screen', 'lobby');
}

/** The names each page lists, in slot order, and each player's colour: their slot's. */
async function expectPlayers(page: Page, names: string[], slots: number[]): Promise<void> {
  await expect(page.getByTestId('lobby-name')).toHaveText(names, { timeout: 15_000 });
  for (const [k, slot] of slots.entries()) {
    await expect(players(page).nth(k)).toHaveAttribute('data-slot', String(slot));
    await expect(players(page).nth(k).getByTestId('lobby-dot')).toHaveCSS('background-color', slotCss(slot));
  }
}

const status = (page: Page, k: number) => players(page).nth(k).getByTestId('lobby-status');

test('host a room and join it by its code: names and colours both ways, the host’s settings on the guest’s card, the newest island only, Esc in a box, leaving', async ({
  browser,
  browserName,
}) => {
  test.setTimeout(300_000);
  const host = await newPlayer(browser, browserName, true);
  const guest = await newPlayer(browser, browserName);

  await openTitle(host, 7);
  // Multiplayer on the title, after Single player.
  await expect(choices(host)).toHaveText(['Single player', 'Multiplayer', 'Favourites', 'Settings', 'New island']);
  const { code, link } = await hostRoom(host, 'Tane');
  expect(code).toMatch(/^[A-Z]{4}$/);
  expect(link).toBe(`${ORIGIN}/?room=${code}`);
  await expect(host.getByTestId('menu-heading')).toHaveText(`Room ${code}`);
  await expect(host.getByTestId('room-link')).toHaveText(link);
  await expect(host).toHaveURL(new RegExp(`room=${code}`));
  if (browserName === 'chromium') {
    // The link is copied once the room is made; C copies it again.
    await expect(host.getByTestId('room-copy')).toHaveText('Link copied ✓ · C copies it again');
    expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(link);
    await host.evaluate(() => navigator.clipboard.writeText(''));
    await host.keyboard.press('c');
    await expect.poll(() => host.evaluate(() => navigator.clipboard.readText())).toBe(link);
  }
  // The host's own island (seed 7) is the room's, built: ready.
  await expect(players(host)).toHaveCount(1);
  await expect(status(host, 0)).toHaveText('ready');
  await expect(host.getByTestId('room-row-value')).toHaveText([/^Halmore Speedway · v1-7$/, '7', 'Normal', 'On']);

  // The guest, on another island: Esc in the code box only cancels the typing; a code that cannot be one is said so.
  await openTitle(guest, 1);
  await openMultiplayer(guest);
  await typeName(guest, 'Sam');
  await guest.keyboard.press('ArrowDown');
  await guest.keyboard.type('zz');
  await guest.keyboard.press('Escape');
  await expect(body(guest)).toHaveAttribute('data-screen', 'multiplayer');
  await expect(guest.getByTestId('code-input')).toHaveValue('');
  await expect(guest.getByTestId('code-input')).not.toBeFocused();
  // Enter on the chosen row takes the box up again.
  await guest.keyboard.press('Enter');
  await expect(guest.getByTestId('code-input')).toBeFocused();
  await guest.keyboard.type('kw1');
  await guest.keyboard.press('Enter');
  await expect(guest.getByTestId('online-problem')).toHaveText('A room’s code is 4 letters, like KWPT.');
  await expect(body(guest)).toHaveAttribute('data-screen', 'multiplayer');
  // The code in lower case with spaces, as a friend might type it.
  await guest.getByTestId('code-input').fill('');
  await guest.keyboard.type(` ${code.toLowerCase().split('').join(' ')} `);
  await guest.keyboard.press('Enter');
  await expect(body(guest)).toHaveAttribute('data-screen', 'lobby');
  await expect.poll(async () => (await state(guest)).slot, { timeout: 15_000 }).toBe(2);
  await expect(guest.getByTestId('online-problem')).toBeHidden();

  // Each sees the other's name and colour; the guest builds the room's island and is ready.
  await expectPlayers(host, ['Tane (you)', 'Sam'], [1, 2]);
  await expectPlayers(guest, ['Tane', 'Sam (you)'], [1, 2]);
  await expect(players(guest).nth(0).getByTestId('lobby-role')).toHaveText('host');
  await expect(body(guest)).toHaveAttribute('data-world-seed', '7', { timeout: 45_000 });
  await expect(status(host, 1)).toHaveText('ready', { timeout: 30_000 });
  await expect(guest.getByTestId('room-waiting')).toHaveText('Waiting for Tane');
  // Two players: the racers held to 6.
  await expect(guest.getByTestId('room-setting-value')).toHaveText([/v1-7$/, '6', 'Normal', 'On']);

  // The host's racers, skill and items (M9.7), shown on the guest's card. The host's choice is on Start race: up to Racers.
  await expect(choices(host).filter({ hasText: 'Start race' })).toBeFocused();
  for (let k = 0; k < 3; k++) await host.keyboard.press('ArrowUp');
  await host.keyboard.press('ArrowLeft');
  await host.keyboard.press('ArrowLeft');
  await host.keyboard.press('ArrowDown');
  await host.keyboard.press('ArrowRight');
  await expect(host.getByTestId('room-row-value')).toHaveText([/v1-7$/, '4', 'Hard', 'On']);
  await expect(guest.getByTestId('room-setting-value')).toHaveText([/v1-7$/, '4', 'Hard', 'On']);
  // Only the items changed: sent all the same, and heard by the guest.
  await host.keyboard.press('ArrowDown');
  await host.keyboard.press('ArrowRight');
  await expect(host.getByTestId('room-row-value')).toHaveText([/v1-7$/, '4', 'Hard', 'Off']);
  await expect(guest.getByTestId('room-setting-value')).toHaveText([/v1-7$/, '4', 'Hard', 'Off']);

  // The host changes the island twice while the guest is still loading the first: the guest loads the newest only.
  for (let k = 0; k < 3; k++) await host.keyboard.press('ArrowUp');
  await host.keyboard.press('Enter');
  await host.keyboard.press('Enter');
  await expect.poll(async () => (await online(guest)).asked.length, { timeout: 15_000 }).toBe(3);
  const [, first, newest] = (await online(guest)).asked;
  expect(first).not.toBe(newest);
  await expect.poll(async () => (await state(host)).room?.settings.seed).toBe(newest);
  await expect(body(guest)).toHaveAttribute('data-world-seed', String(newest), { timeout: 45_000 });
  await expect(status(host, 1)).toHaveText('ready', { timeout: 30_000 });
  const sent = (await online(guest)).sent;
  expect(sent).toEqual(['7:1', `${newest}:1`]);
  await expect(guest.getByTestId('room-setting-value').first()).toHaveText(new RegExp(`v1-${newest}$`));

  // A seed typed in the host's box: Esc only cancels the typing; Enter makes it the room's island.
  await host.getByTestId('seed-input').click();
  await host.keyboard.type('42');
  await host.keyboard.press('Escape');
  await expect(body(host)).toHaveAttribute('data-screen', 'lobby');
  await expect(host.getByTestId('seed-input')).not.toBeFocused();
  await host.getByTestId('seed-input').click();
  await host.keyboard.press('Enter');
  await expect.poll(async () => (await state(host)).room?.settings.seed).toBe(42);
  await expect(body(guest)).toHaveAttribute('data-world-seed', '42', { timeout: 45_000 });
  await expect(status(host, 1)).toHaveText('ready', { timeout: 30_000 });

  // Esc in the lobby asks first, Stay chosen; Enter stays.
  await guest.keyboard.press('Escape');
  await expect(body(guest)).toHaveAttribute('data-screen', 'leaveRoom');
  await expect(choices(guest)).toHaveText(['Stay', 'Leave room']);
  await guest.keyboard.press('Enter');
  await expect(body(guest)).toHaveAttribute('data-screen', 'lobby');

  // The guest leaves (the lobby's own Leave room row): the host's list is down to one.
  await expect(choices(guest)).toHaveText(['Leave room']);
  await guest.keyboard.press('Enter');
  await expect(body(guest)).toHaveAttribute('data-screen', 'multiplayer');
  await expect(guest).not.toHaveURL(/room=/);
  await expect(host.getByTestId('room-players')).toHaveText('Players 1/8');
  await expectPlayers(host, ['Tane (you)'], [1]);

  await host.context().close();
  await guest.context().close();
});

test('join by the link (the name card first), a reload takes back its slot, a page closed shows as gone, and Start', async ({ browser, browserName }) => {
  test.setTimeout(300_000);
  const host = await newPlayer(browser, browserName);
  const guest = await newPlayer(browser, browserName);
  await openTitle(host, 7);
  const { code, link } = await hostRoom(host, 'Tane');

  // The link, with no name kept: the name card first, then into the room.
  await guest.goto(`${link}&${LIGHT}`);
  await expect(body(guest)).toHaveAttribute('data-screen', 'yourName');
  await expect(guest.getByTestId('menu-heading')).toHaveText(`Room ${code}`);
  await expect(choices(guest)).toHaveText([`Join room ${code}`, 'Back']);
  await expect(guest.getByTestId('name-input')).toBeFocused();
  // Esc while typing only cancels the typing; Enter takes the box up again.
  await guest.keyboard.type('Ki');
  await guest.keyboard.press('Escape');
  await expect(body(guest)).toHaveAttribute('data-screen', 'yourName');
  await expect(guest.getByTestId('name-input')).toHaveValue('');
  await expect(guest.getByTestId('name-input')).not.toBeFocused();
  await guest.keyboard.press('Enter');
  await expect(guest.getByTestId('name-input')).toBeFocused();
  await guest.keyboard.type('Kiri');
  await guest.keyboard.press('Enter');
  await expect(body(guest)).toHaveAttribute('data-screen', 'lobby');
  await expect.poll(async () => (await state(guest)).slot, { timeout: 15_000 }).toBe(2);
  await expectPlayers(host, ['Tane (you)', 'Kiri'], [1, 2]);
  await expectPlayers(guest, ['Tane', 'Kiri (you)'], [1, 2]);
  await expect(status(host, 1)).toHaveText('ready', { timeout: 45_000 });

  // A reload within 30 s: back in the same slot, the name kept, the room in the address.
  await guest.reload();
  await expect(body(guest)).toHaveAttribute('data-screen', 'lobby');
  await expect.poll(async () => (await state(guest)).status, { timeout: 15_000 }).toBe('open');
  expect((await state(guest)).slot).toBe(2);
  await expectPlayers(guest, ['Tane', 'Kiri (you)'], [1, 2]);
  await expectPlayers(host, ['Tane (you)', 'Kiri'], [1, 2]);
  await expect(host.getByTestId('room-players')).toHaveText('Players 2/8');
  await expect(status(host, 1)).toHaveText('ready', { timeout: 45_000 });

  // The guest's page closed (not left): the host sees them gone, their slot kept.
  await guest.context().close();
  await expect(status(host, 1)).toHaveText('gone', { timeout: 15_000 });
  await expectPlayers(host, ['Tane (you)', 'Kiri'], [1, 2]);

  // Start race: the server says go, and the page races (M8.7d): the race card, your place among the race's karts.
  await expect(choices(host).filter({ hasText: 'Start race' })).toBeFocused();
  await host.keyboard.press('Enter');
  await expect(body(host)).toHaveAttribute('data-screen', 'online', { timeout: 15_000 });
  await expect(body(host)).toHaveAttribute('data-online-race', 'racing');
  await expect(host.getByTestId('menu')).toBeHidden();
  await expect(host.getByTestId('race-place')).toHaveText(/^\d(st|nd|rd|th) \/ \d$/);
  await host.context().close();
});

/** A player that is not a page: Node's WebSocket, as `e2e/server.spec.ts` joins (with the game's `Origin`). */
async function nodePlayer(code: string, name: string): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:8787/rooms/${code}`, { headers: { Origin: ORIGIN } } as unknown as string[]);
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('The WebSocket did not open'));
  });
  const welcomed = new Promise<void>((resolve) => {
    ws.onmessage = (event: MessageEvent) => {
      if (typeof event.data === 'string' && decodeServer(event.data)?.type === 'welcome') resolve();
    };
  });
  ws.send(encodeMessage({ type: 'hello', protocol: PROTOCOL, name }));
  await welcomed;
  return ws;
}

test('a 9th player is refused, and a code with no room is said so', async ({ browser, browserName }) => {
  test.setTimeout(240_000);
  const host = await newPlayer(browser, browserName);
  const guest = await newPlayer(browser, browserName);
  await openTitle(host, 7);
  const { code } = await hostRoom(host, 'Tane');
  const others: WebSocket[] = [];
  for (let k = 2; k <= 8; k++) others.push(await nodePlayer(code, `Node ${k}`));
  await expect(host.getByTestId('room-players')).toHaveText('Players 8/8', { timeout: 15_000 });
  // With 8 players no place is left for a racer.
  await expect(host.getByTestId('room-row-value').nth(1)).toHaveText('0');

  await openTitle(guest, 1);
  // A code no room has: back on the Multiplayer card saying why, the code still in its box to try again.
  const wrong = code === 'ZZZZ' ? 'YYYY' : 'ZZZZ';
  await joinByCode(guest, 'Sam', wrong);
  await expect(body(guest)).toHaveAttribute('data-screen', 'multiplayer', { timeout: 15_000 });
  await expect(guest.getByTestId('online-problem')).toHaveText('There is no room with that code. Check it, or the room may have closed.');
  await expect(guest.getByTestId('code-input')).toBeFocused();
  await expect(guest.getByTestId('code-input')).toHaveValue(wrong);
  // The full room: back on the Multiplayer card, saying why.
  await guest.getByTestId('code-input').fill('');
  await guest.keyboard.type(code);
  await guest.keyboard.press('Enter');
  await expect(guest.getByTestId('online-problem')).toHaveText('That room is full: 8 players are already in it.', { timeout: 15_000 });
  await expect(body(guest)).toHaveAttribute('data-screen', 'multiplayer');
  await expect(host.getByTestId('room-players')).toHaveText('Players 8/8');

  for (const ws of others) ws.close();
  await host.context().close();
  await guest.context().close();
});

test('pictures of the Multiplayer card, the name card and the lobby, the host’s and the guest’s, on seeds 1, 7 and 42', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'pictures in Chromium only');
  test.setTimeout(420_000);
  for (const seed of [1, 7, 42]) {
    const host = await newPlayer(browser, browserName);
    const guest = await newPlayer(browser, browserName);
    await openTitle(host, seed);
    await openMultiplayer(host);
    await expect(host.getByTestId('name-input')).toBeFocused();
    await host.keyboard.type('Tane');
    await host.screenshot({ path: `test-results/screens/online-${String(seed).padStart(5, '0')}-multiplayer.png` });
    await host.keyboard.press('Enter');
    await host.keyboard.press('Enter');
    await expect.poll(async () => (await state(host)).status, { timeout: 15_000 }).toBe('open');
    const { link } = await state(host);
    await guest.goto(`${link}&${LIGHT}`);
    await expect(body(guest)).toHaveAttribute('data-screen', 'yourName');
    await expect(body(guest)).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
    await guest.keyboard.type('Sam');
    if (seed === 7) await guest.screenshot({ path: `test-results/screens/online-${String(seed).padStart(5, '0')}-name.png` });
    await guest.keyboard.press('Enter');
    await expect(status(host, 1)).toHaveText('ready', { timeout: 45_000 });
    await expect(status(guest, 1)).toHaveText('ready');
    await expect(body(guest)).toHaveAttribute('data-world-seed', String(seed));
    await host.screenshot({ path: `test-results/screens/online-${String(seed).padStart(5, '0')}-lobby-host.png` });
    await guest.screenshot({ path: `test-results/screens/online-${String(seed).padStart(5, '0')}-lobby-guest.png` });
    await host.context().close();
    await guest.context().close();
  }
});

// ---------------------------------------------------------------- The race on the page (M8.7d)

/**
 * The online race on the page (M8.7d), pages against the game server. Each player's kart is driven by a stand-in racer
 * (`standin=`, developer mode): an online race is stepped by the shared clock as it goes, so it cannot be fed a list of
 * inputs at once as `drive.run` feeds a race against the racers. Pages drawn light and small (`quality=low`, 960 by 540)
 * so two or three of them race at once in software.
 */
const RACE = 'quality=low&still=1&dev=1';
/**
 * A racing page with nothing but the island, the road and the karts drawn: Chromium draws in software at about 1.5
 * frames a second with the trees, grass, sea and shadows (667 ms a frame, measured), and an online race is stepped by
 * the shared clock at most `maxStepsPerFrame` steps a frame, never caught up, so its kart would crawl.
 */
const LIGHT_RACE = `${RACE}&decor=off&grass=off&water=off&shadows=off`;
const SMALL = { width: 640, height: 360 };
const SKILLS = ['Easy', 'Normal', 'Hard'] as const;
const raceState = (page: Page) => page.evaluate(() => window.seedCircuit.view!.online.race());
const pad = (seed: number) => String(seed).padStart(5, '0');

/**
 * Chromium drawing on the graphics card, as `npm run load` launches it (`playwright.load.config.ts`): in software it
 * draws a racing page at about 4.6 frames a second even light (217 ms a frame, measured), and an online race is stepped
 * by the shared clock at most `maxStepsPerFrame` steps a frame, never caught up, so its karts would go at 40% speed.
 * Firefox draws them at 60 frames a second as it is.
 */
async function racingBrowser(browser: Browser, browserName: string): Promise<{ racing: Browser; done: () => Promise<void> }> {
  if (browserName !== 'chromium') return { racing: browser, done: async () => {} };
  const racing = await chromium.launch({ args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  return { racing, done: () => racing.close() };
}

/** A player's page in its own context of `browser`, small unless told. */
async function racePage(browser: Browser, viewport = SMALL): Promise<Page> {
  const context: BrowserContext = await browser.newContext({ viewport, baseURL: ORIGIN });
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(`${error.message}\n${error.stack ?? ''}`));
  return page;
}

/** Errors thrown on the racing pages (one thrown in the frame loop stops the page drawing): none, at each test's end. */
const pageErrors: string[] = [];
test.beforeEach(() => {
  pageErrors.length = 0;
});
test.afterEach(() => {
  expect(pageErrors, 'errors thrown on the pages').toEqual([]);
});

/**
 * The host: opens seed `seed` named `name` (`extra`: `&standin=normal`, say), Host a room from the Multiplayer card, and
 * in the lobby sets the racers and their skill. Gives the room's code and link.
 */
async function hostRace(page: Page, seed: number, name: string, extra: string, racers: number, skill: (typeof SKILLS)[number], drawn = LIGHT_RACE): Promise<{ code: string; link: string }> {
  await page.goto(`/?seed=${seed}&${drawn}&name=${name}${extra}`);
  await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
  await expect(body(page)).toHaveAttribute('data-screen', 'title');
  await openMultiplayer(page);
  await expect(choices(page).filter({ hasText: 'Host a room' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(body(page)).toHaveAttribute('data-screen', 'lobby');
  await expect.poll(async () => (await state(page)).status, { timeout: 15_000 }).toBe('open');
  // From Start race up to Racers, then Skill, then back down past Items to Start race.
  await expect(choices(page).filter({ hasText: 'Start race' })).toBeFocused();
  // Each step waits for the room's own word on it (the card shows a step at once, and an older room message may show
  // the step before for a moment).
  const settings = async () => (await state(page)).room!.settings;
  for (let k = 0; k < 3; k++) await page.keyboard.press('ArrowUp');
  /** The room's settings once they have stayed the same for half a second. */
  const settled = async () => {
    let last = JSON.stringify(await settings());
    for (;;) {
      await page.waitForTimeout(500);
      const now = JSON.stringify(await settings());
      if (now === last) return JSON.parse(now) as RoomSettings;
      last = now;
    }
  };
  for (let k = 0; k < 8; k++) {
    const was = (await settled()).racers;
    if (was === racers) break;
    await page.keyboard.press(was > racers ? 'ArrowLeft' : 'ArrowRight');
  }
  await page.keyboard.press('ArrowDown');
  const want = skill.toLowerCase();
  const order = SKILLS.map((s) => s.toLowerCase());
  for (let k = 0; k < 4; k++) {
    const was = (await settled()).skill;
    if (was === want) break;
    await page.keyboard.press(order.indexOf(was) > order.indexOf(want) ? 'ArrowLeft' : 'ArrowRight');
  }
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(choices(page).filter({ hasText: 'Start race' })).toBeFocused();
  await expect(page.getByTestId('room-row-value')).toHaveText([new RegExp(`v1-${seed}$`), String(racers), skill, 'On']);
  await expect.poll(async () => (await state(page)).room?.settings.racers).toBe(racers);
  const { code, link } = await state(page);
  return { code: code!, link: link! };
}

/** A guest: the room's link with a name given (`name=`), straight into the lobby; welcomed in `slot`. */
async function joinRace(page: Page, link: string, name: string, extra: string, slot: number, drawn = LIGHT_RACE): Promise<void> {
  await page.goto(`${link}&${drawn}&name=${name}${extra}`);
  await expect(body(page)).toHaveAttribute('data-screen', 'lobby');
  await expect.poll(async () => (await state(page)).slot, { timeout: 15_000 }).toBe(slot);
}

/** The host's Start race, once every player is ready: every player's page races, its session made. */
async function startRace(host: Page, racers: Page[], players: number): Promise<void> {
  for (let k = 1; k < players; k++) await expect(status(host, k)).toHaveText('ready', { timeout: 60_000 });
  await host.keyboard.press('Enter');
  for (const page of racers) {
    await expect(body(page)).toHaveAttribute('data-screen', 'online', { timeout: 20_000 });
    await expect(body(page)).toHaveAttribute('data-online-race', 'racing', { timeout: 30_000 });
  }
}

/** Your kart on a racing page: its slot, where it is, its race's phase and laps done. */
async function yourKart(page: Page) {
  const race = (await raceState(page))!;
  return race.karts[race.yours]!;
}

/** How far (metres, on the map) the kart from the network in `slot` has been drawn moving on `page` over `ms`. */
async function drawnMoves(page: Page, slot: number, ms: number): Promise<number> {
  const at = async () => (await raceState(page))!.drawn.find((kart) => kart.slot === slot)!.position;
  const from = await at();
  await page.waitForTimeout(ms);
  const to = await at();
  return Math.hypot(to.x - from.x, to.z - from.z);
}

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

/** Waits for a page's results to be the server's (`data-results-over`), up to `ms`. */
async function serverResults(page: Page, ms: number): Promise<void> {
  await expect(body(page)).toHaveAttribute('data-screen', 'onlineResults', { timeout: ms });
  await expect(body(page)).toHaveAttribute('data-results-over', 'true', { timeout: ms });
}

test.describe('the race on the page (M8.7d)', () => {
  test('two players in Chromium and Firefox race seed 7 with 2 racers: each sees the other move with their name over them, the same results on both; a third page joining mid-race watches, then sits in the lobby', async ({
    browser,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Chromium beside Firefox, in the Chromium run');
    test.setTimeout(900_000);
    const started = Date.now();
    const say = (what: string) => console.log(`${((Date.now() - started) / 1000).toFixed(0)} s: ${what}`);
    const foxes = await firefox.launch({ firefoxUserPrefs: { 'media.volume_scale': '0.0' } });
    const { racing, done } = await racingBrowser(browser, browserName);
    try {
      const host = await racePage(racing);
      const guest = await racePage(foxes);
      const { link } = await hostRace(host, 7, 'Tane', '&standin=normal', 2, 'Normal');
      await joinRace(guest, link, 'Sam', '&standin=normal', 2);
      await expectPlayers(host, ['Tane (you)', 'Sam'], [1, 2]);
      await startRace(host, [host, guest], 2);
      say('racing');

      // Four karts: two players, two racers, every page the same field in slot order; yours is your slot's.
      const hostRace0 = (await raceState(host))!;
      const guestRace0 = (await raceState(guest))!;
      expect(hostRace0.slots).toHaveLength(4);
      expect(guestRace0.slots).toEqual(hostRace0.slots);
      expect(hostRace0.slots[hostRace0.yours]).toBe(1);
      expect(guestRace0.slots[guestRace0.yours]).toBe(2);
      expect(hostRace0.names).toEqual(guestRace0.names);
      expect(hostRace0.names.filter((n) => (RACER_NAMES as readonly string[]).includes(n))).toHaveLength(2);
      // The host runs the racers; the guest drives its own kart alone.
      expect(hostRace0.host).toBe(true);
      expect(guestRace0.host).toBe(false);
      expect(hostRace0.driven.filter(Boolean)).toHaveLength(3);
      expect(guestRace0.driven.filter(Boolean)).toHaveLength(1);
      // Your place among the 4 on each race card; each tags the other player only.
      for (const page of [host, guest]) await expect(page.getByTestId('race-place')).toHaveText(/^[1-4](st|nd|rd|th) \/ 4$/);
      await expect.poll(async () => (await raceState(host))!.tags).toEqual(['Sam']);
      await expect.poll(async () => (await raceState(guest))!.tags).toEqual(['Tane']);

      // After "go", each sees the other's kart move.
      await expect.poll(async () => (await yourKart(host)).phase, { timeout: 30_000 }).toBe('racing');
      await expect.poll(() => drawnMoves(host, 2, 2000), { timeout: 30_000 }).toBeGreaterThan(10);
      await expect.poll(() => drawnMoves(guest, 1, 2000), { timeout: 30_000 }).toBeGreaterThan(10);

      // A third page joins by the link mid-race (lap 2): it watches, the camera on the leading player, left and right
      // switching karts.
      await expect.poll(async () => (await yourKart(host)).laps, { timeout: 180_000 }).toBeGreaterThanOrEqual(1);
      say('the host on lap 2');
      const watcher = await racePage(racing, { width: 1280, height: 720 });
      // Light: drawn whole beside two racing pages it took 1.8 s a frame here.
      await watcher.goto(`${link}&${LIGHT_RACE}&name=Kiri`);
      await expect(body(watcher)).toHaveAttribute('data-screen', 'watching', { timeout: 30_000 });
      await expect(body(watcher)).toHaveAttribute('data-online-race', 'watching', { timeout: 60_000 });
      await expect(watcher.getByTestId('watch-card')).toBeVisible();
      await expect(watcher.getByTestId('race-card')).toBeHidden();
      await expect(watcher.getByTestId('watch-place')).toHaveCount(4);
      await expect.poll(async () => (await raceState(watcher))!.watched, { timeout: 15_000 }).not.toBeNull();
      const watched = (await raceState(watcher))!;
      expect(watched.yours).toBe(-1);
      expect([1, 2]).toContain(watched.watched);
      await expect(watcher.getByTestId('watch-name')).toHaveText(new RegExp(`^(Tane|Sam) · Lap [1-3] / 3$`));
      await watcher.keyboard.press('ArrowRight');
      await expect.poll(async () => (await raceState(watcher))!.watched).not.toBe(watched.watched);
      // The watcher tags both players.
      await expect.poll(async () => [...(await raceState(watcher))!.tags].sort()).toEqual(['Sam', 'Tane']);
      await watcher.screenshot({ path: 'test-results/screens/race-00007-watching.png' });
      // Seen from the host's lobby list: three in the room.
      expect((await state(host)).room?.players.map((p) => p.name)).toEqual(['Tane', 'Sam', 'Kiri']);

      // The first player to finish starts the 60 s clock on everyone's race card (or every player is in at once).
      await expect
        .poll(async () => (await raceState(host))?.endsAt ?? (await raceState(guest))?.endsAt ?? null, { timeout: 300_000 })
        .not.toBeNull();
      // The results: the same 4 karts in the same order on both players' pages and the watcher's, with the times.
      say('the race ends in 60 s');
      for (const page of [host, guest, watcher]) await serverResults(page, 120_000);
      say('the results');
      // Your row in the accent (checked before the room goes back to its lobby, `online.resultsFor` later).
      await expect(guest.getByTestId('results-row').filter({ hasText: 'Sam (you)' })).toHaveClass(/world-race-accent/);
      const rows = await resultRows(host);
      expect(rows).toHaveLength(4);
      expect(await resultRows(guest)).toEqual(rows);
      expect(await resultRows(watcher)).toEqual(rows);
      expect(rows.map((r) => r.name).sort()).toEqual([...hostRace0.names].sort());
      // The first player in has a time; a player more than 60 s behind (a page drawing slowly in software) is placed by
      // distance with none.
      const playerRows = rows.filter((r) => r.name === 'Tane' || r.name === 'Sam');
      expect(playerRows[0]!.time).toMatch(/^\d:\d\d\.\d\d\d$/);
      for (const row of rows) expect(row.time).toMatch(/^(\d:\d\d\.\d\d\d|No time)$/);
      const frames = async (page: Page) => (await page.evaluate(() => window.seedCircuit.view!.frames())).median.toFixed(1);
      console.log(`results ${JSON.stringify(rows)}; median frame ms: Chromium host ${await frames(host)}, Firefox guest ${await frames(guest)}, watcher ${await frames(watcher)}`);

      // Then everyone is back in the lobby: the watcher too, now a player for the next race.
      for (const page of [host, guest, watcher]) await expect(body(page)).toHaveAttribute('data-screen', 'lobby', { timeout: 30_000 });
      await expect(host.getByTestId('room-players')).toHaveText('Players 3/8');
      await expect(status(host, 2)).toHaveText('ready', { timeout: 30_000 });
      expect(await raceState(watcher)).toBeNull();
      say('back in the lobby');
      await host.context().close();
      await watcher.context().close();
      say('closed the Chromium pages');
    } finally {
      // Firefox closed with a bound: a closing that hangs must not take the test's time.
      await Promise.race([foxes.close(), new Promise((resolve) => setTimeout(resolve, 30_000))]);
      await done();
      say('closed Firefox');
    }
  });

  test('the host’s page closed on lap 2: the guest takes over the racers, which carry on and finish', async ({ browser, browserName }) => {
    test.setTimeout(900_000);
    const { racing, done } = await racingBrowser(browser, browserName);
    const host = await racePage(racing);
    const guest = await racePage(racing);
    // Hard racers and an Easy stand-in for the guest, so the racers are in before the guest ends the race.
    const { link } = await hostRace(host, 7, 'Tane', '&standin=normal', 2, 'Hard');
    await joinRace(guest, link, 'Sam', '&standin=easy', 2);
    await startRace(host, [host, guest], 2);
    const racers = (await raceState(guest))!.slots.flatMap((slot, k) => (slot === 1 || slot === 2 ? [] : [k]));
    expect(racers).toHaveLength(2);
    await expect.poll(async () => (await yourKart(host)).laps, { timeout: 180_000 }).toBeGreaterThanOrEqual(1);
    const before = (await raceState(guest))!;
    expect(before.host).toBe(false);
    await host.context().close();

    // The server hands the host to the guest at once (its socket closed): the guest's page drives the racers on.
    await expect.poll(async () => (await raceState(guest))!.host, { timeout: 15_000 }).toBe(true);
    const after = (await raceState(guest))!;
    for (const k of racers) expect(after.driven[k]).toBe(true);
    // They carry on: each further round the lap a few seconds later.
    const along = async (k: number) => (await raceState(guest))!.karts[k]!;
    for (const k of racers) {
      const was = await along(k);
      await expect
        .poll(async () => {
          const now = await along(k);
          return now.phase === 'finished' || now.laps > was.laps || Math.hypot(now.position.x - was.position.x, now.position.z - was.position.z) > 20;
        }, { timeout: 15_000 })
        .toBe(true);
    }
    // And finish: the results list both racers with a time; the host who left is listed as left.
    await serverResults(guest, 420_000);
    const rows = await resultRows(guest);
    expect(rows).toHaveLength(4);
    const names = (await raceState(guest))?.names ?? after.names;
    for (const k of racers) expect(rows.find((r) => r.name === names[k])!.time).toMatch(/^\d:\d\d\.\d\d\d$/);
    expect(rows.find((r) => r.name === 'Tane')!.time).toMatch(/^(Left|No time)$/);
    await guest.context().close();
    await done();
  });

  test('the guest’s page reloaded on lap 2 is back in the race where it was, and finishes', async ({ browser, browserName }) => {
    test.setTimeout(900_000);
    const { racing, done } = await racingBrowser(browser, browserName);
    const host = await racePage(racing);
    const guest = await racePage(racing);
    const { link } = await hostRace(host, 7, 'Tane', '&standin=normal', 2, 'Normal');
    await joinRace(guest, link, 'Sam', '&standin=normal', 2);
    await startRace(host, [host, guest], 2);
    await expect.poll(async () => (await yourKart(guest)).laps, { timeout: 180_000 }).toBeGreaterThanOrEqual(1);
    const was = await yourKart(guest);
    await guest.reload();
    // Back in its slot and in the race, its kart taken over from the server's last record of it.
    await expect(body(guest)).toHaveAttribute('data-screen', 'online', { timeout: 30_000 });
    await expect(body(guest)).toHaveAttribute('data-online-race', 'racing', { timeout: 60_000 });
    expect((await state(guest)).slot).toBe(2);
    const back = await yourKart(guest);
    expect(back.slot).toBe(2);
    expect(back.laps).toBe(was.laps);
    expect(['racing', 'finished']).toContain(back.phase);
    // Where it was when the page went (the server's record of it is at most a send old), not on the grid.
    expect(Math.hypot(back.position.x - was.position.x, back.position.z - was.position.z)).toBeLessThan(30);
    // It races on and finishes, with its time on the results.
    await serverResults(guest, 420_000);
    const rows = await resultRows(guest);
    expect(rows).toHaveLength(4);
    expect(rows.find((r) => r.slot === '2')!.time).toMatch(/^\d:\d\d\.\d\d\d$/);
    await serverResults(host, 60_000);
    expect(await resultRows(host)).toEqual(rows);
    await host.context().close();
    await guest.context().close();
    await done();
  });

  test('Esc’s card open when "go" comes holds your kart with nothing pressed while the race clock runs; the host’s tab hidden for 3 s hands the racers on for good', async ({ browser, browserName }) => {
    test.setTimeout(300_000);
    const { racing, done } = await racingBrowser(browser, browserName);
    const host = await racePage(racing);
    const guest = await racePage(racing);
    const { link } = await hostRace(host, 7, 'Tane', '&standin=normal', 2, 'Normal');
    // The guest drives by its keys (no stand-in), and presses none.
    await joinRace(guest, link, 'Sam', '', 2);
    await startRace(host, [host, guest], 2);
    // Esc during the countdown: the room's card, and the race goes on underneath.
    expect((await yourKart(guest)).phase).toBe('countdown');
    await guest.keyboard.press('Escape');
    await expect(body(guest)).toHaveAttribute('data-screen', 'onlineMenu');
    await expect(choices(guest)).toHaveText(['Resume', 'Settings', 'Leave room']);
    await expect.poll(async () => (await yourKart(guest)).phase, { timeout: 30_000 }).toBe('racing');
    // Nothing pressed, W held or not (the kart may still be shoved by a racer leaving the grid: on this computer the
    // others are solid); the race clock running on the shared clock.
    await guest.keyboard.down('w');
    await guest.waitForTimeout(2000);
    expect(await guest.evaluate(() => window.seedCircuit.drive!.state()!.input)).toEqual({ throttle: 0, brake: 0, steer: 0, drift: 0, reset: 0, item: 0 });
    await guest.keyboard.up('w');
    await expect(body(guest)).toHaveAttribute('data-screen', 'onlineMenu');
    const clock = await guest.evaluate(() => window.seedCircuit.drive!.state()!.race!.clock);
    expect(clock).toBeGreaterThan(60);
    await expect(guest.getByTestId('race-time')).not.toHaveText('0:00.000');
    // Online the big time is the race's since "go", with this lap's under it (Tane, M8 preview).
    await expect(guest.getByTestId('race-this-lap')).toBeVisible();
    await expect(guest.getByTestId('race-this-lap')).toHaveText(/^This lap \d+:\d\d\.\d{3}$/);
    await guest.keyboard.press('Escape');
    await expect(body(guest)).toHaveAttribute('data-screen', 'online');

    // The host's tab hidden for 3 s: within the 2 s the guest's page runs the racers.
    const racers = (await raceState(guest))!.slots.flatMap((slot, k) => (slot === 1 || slot === 2 ? [] : [k]));
    await host.evaluate(() => window.seedCircuit.view!.online.hide(3000));
    await expect.poll(async () => (await raceState(guest))!.host, { timeout: 10_000 }).toBe(true);
    for (const k of racers) expect((await raceState(guest))!.driven[k]).toBe(true);
    // Back, the old host's page has let them go and drives only its own kart; the racers stay with the new host.
    await host.waitForTimeout(3000);
    await expect.poll(async () => (await raceState(host))!.host, { timeout: 10_000 }).toBe(false);
    const hostNow = (await raceState(host))!;
    for (const k of racers) expect(hostNow.driven[k]).toBe(false);
    await host.waitForTimeout(3000);
    expect((await raceState(guest))!.host).toBe(true);
    expect((await raceState(host))!.host).toBe(false);
    // The racers keep going, seen moving on both pages.
    for (const k of racers) {
      const slot = hostNow.slots[k]!;
      await expect.poll(() => drawnMoves(host, slot, 1500), { timeout: 15_000 }).toBeGreaterThan(5);
    }
    await host.context().close();
    await guest.context().close();
    await done();
  });

  test('pictures of a pack with name tags, the 60 s clock and the results on seeds 1, 7 and 42', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'pictures in Chromium only');
    test.setTimeout(1_800_000);
    const FULL = { width: 1280, height: 720 };
    const { racing, done } = await racingBrowser(browser, browserName);
    for (const seed of [1, 7, 42]) {
      // The host's stand-in races on a light page; the guest's page is drawn whole and takes the pictures, its kart
      // parked (no stand-in, nothing pressed): it sees the pack leave it, then the host's finish starts the 60 s clock on
      // its race card, and when the clock runs out its results come, its own kart placed by distance.
      // Both drawn on the graphics card: a page drawing a frame a second takes 5 steps a frame and holds its kart, so
      // its own countdown would lag the others'.
      const host = await racePage(racing);
      const guest = await racePage(racing, FULL);
      const { link } = await hostRace(host, seed, 'Tane', '&standin=normal', 2, 'Normal');
      await joinRace(guest, link, 'Sam', '', 2, RACE);
      await startRace(host, [host, guest], 2);
      // On the grid in the countdown, the pack with the other player's tag.
      await expect(guest.getByTestId('race-lights')).toBeVisible();
      await guest.screenshot({ path: `test-results/screens/race-${pad(seed)}-grid.png` });
      console.log(`seed ${seed}: tags seen on the grid ${JSON.stringify(await guest.locator('[data-testid="name-tag"]:visible').allTextContents())}`);
      // A few seconds after "go", the pack away from the guest's parked kart.
      await expect.poll(async () => (await yourKart(host)).phase, { timeout: 30_000 }).toBe('racing');
      await guest.waitForTimeout(3000);
      await guest.screenshot({ path: `test-results/screens/race-${pad(seed)}-pack.png` });
      console.log(`seed ${seed}: tags seen leaving ${JSON.stringify(await guest.locator('[data-testid="name-tag"]:visible').allTextContents())}`);
      // The host in: the guest, still racing, sees the race's end counting down.
      await expect(body(host)).toHaveAttribute('data-screen', 'onlineResults', { timeout: 600_000 });
      await expect(guest.getByTestId('race-ends')).toHaveText(/^Race ends in 0:[0-5]\d$/, { timeout: 30_000 });
      await guest.waitForTimeout(1500);
      await guest.screenshot({ path: `test-results/screens/race-${pad(seed)}-clock.png` });
      // The clock run out: the server's results on both, the parked kart with no time.
      await serverResults(guest, 90_000);
      await expect(guest.getByTestId('results-row')).toHaveCount(4);
      await expect(guest.getByTestId('results-row').filter({ hasText: 'Sam (you)' }).locator('.world-results-time')).toHaveText('No time');
      await guest.screenshot({ path: `test-results/screens/race-${pad(seed)}-results.png` });
      await host.context().close();
      await guest.context().close();
    }
    await done();
  });
});
