import { chromium, expect, firefox, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { ITEM_HINTS, ITEM_NAMES } from '../src/app/itemCard';
import { slotCss } from '../src/app/lobby';
import { ITEM_SOUNDS } from '../src/audio/soundFiles';
import { RACER_NAMES } from '../src/app/racersCard';
import { decodeServer, encodeMessage, PROTOCOL } from '../src/net/protocol';
import type { RoomSettings } from '../src/net/types';
import { config } from '../src/config';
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

/** From the title: Multiplayer, a name, then the room's code typed as given and Enter. The lobby shows only until the
 *  room answers, so a refusal can have put the page back on the Multiplayer card before a test looks (M9.12). */
async function joinByCode(page: Page, name: string, typed: string): Promise<void> {
  await openMultiplayer(page);
  await typeName(page, name);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('code-input')).toBeFocused();
  await page.keyboard.type(typed);
  await page.keyboard.press('Enter');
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
/** The race's items as a page has them, and as it last drew them (M9.11); null without them. */
const itemsOf = (page: Page) => page.evaluate(() => window.seedCircuit.view!.online.items());
const itemsDrawn = (page: Page) => page.evaluate(() => window.seedCircuit.view!.stats().items.shown);
const itemCard = (page: Page) => page.getByTestId('item-card');
const itemSounds = (page: Page) => page.evaluate(() => window.seedCircuit.sound!.status().items.played);

/** What a page has seen of a race's items, frame by frame (`followItems`): each thing that happened as its kart and step. */
interface ItemsSeen {
  takes: string[];
  uses: string[];
  hits: string[];
  /** Every item stolen, as the kart it was taken from and the step (M9.19). */
  robs: string[];
  /** The kinds of thing drawn on the road (M9.19). */
  things: string[];
  /** The names the item card has shown, how often it has rolled, and its warnings. */
  held: string[];
  rolls: number;
  alerts: string[];
  /** What was wrong with the card while it rolled: a name, a key or a hint shown before the item had landed (M9.19). */
  early: string[];
  /** How many shaders there were once everything was loaded and the race on, and the most since. */
  programs: number;
  most: number;
}

/** Watches a page's items from now on: a hit is cleared from the state as its kart finishes, so each is noted as it comes. */
async function followItems(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen = { takes: [] as string[], uses: [] as string[], hits: [] as string[], robs: [] as string[], things: [] as string[], held: [] as string[], rolls: 0, alerts: [] as string[], early: [] as string[], programs: 0, most: 0 };
    let rolling = false;
    (window as unknown as { itemsSeen: typeof seen }).itemsSeen = seen;
    const note = (list: string[], what: string): void => {
      if (what && !list.includes(what)) list.push(what);
    };
    const look = (): void => {
      requestAnimationFrame(look);
      const items = window.seedCircuit.view?.online.items();
      if (!items) return;
      items.state.karts.forEach((kart, k) => {
        if (kart.tookAt >= 0) note(seen.takes, `${k}@${kart.tookAt}`);
        if (kart.usedAt >= 0) note(seen.uses, `${k}@${kart.usedAt} ${kart.used}`);
        if (kart.hitAt >= 0) note(seen.hits, `${k}@${kart.hitAt}`);
        if (kart.robbedAt >= 0) note(seen.robs, `${k}@${kart.robbedAt}`);
      });
      for (const thing of items.shown?.things ?? []) note(seen.things, thing.kind);
      const text = (id: string): string => {
        const element = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
        return element.offsetParent === null ? '' : (element.textContent ?? '');
      };
      note(seen.held, text('item-name'));
      const now = document.querySelector('[data-testid="item-card"]:not([hidden]) [data-rolling]') !== null;
      if (now && !rolling) seen.rolls++;
      if (now) for (const part of ['item-name', 'item-key', 'item-hint']) note(seen.early, text(part));
      rolling = now;
      note(seen.alerts, text('item-alert'));
      const { itemModels, effects } = document.body.dataset;
      if (itemModels !== 'ready' || effects !== 'ready' || items.state.clock < 300) return;
      const { programs } = window.seedCircuit.view!.stats();
      seen.programs ||= programs;
      seen.most = Math.max(seen.most, programs);
    };
    look();
  });
}
const itemsSeen = (page: Page) => page.evaluate(() => (window as unknown as { itemsSeen: ItemsSeen }).itemsSeen);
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
 * in the lobby sets the racers and their skill, and turns the items off if asked. Gives the room's code and link.
 */
async function hostRace(page: Page, seed: number, name: string, extra: string, racers: number, skill: (typeof SKILLS)[number], drawn = LIGHT_RACE, items = true): Promise<{ code: string; link: string }> {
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
  if (!items) {
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await settled()).items).toBe(false);
  }
  await page.keyboard.press('ArrowDown');
  await expect(choices(page).filter({ hasText: 'Start race' })).toBeFocused();
  await expect(page.getByTestId('room-row-value')).toHaveText([new RegExp(`v1-${seed}$`), String(racers), skill, items ? 'On' : 'Off']);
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

/**
 * Drives your kart by its keys from the grid to the first row of boxes, steered at the nearest one, until it holds an
 * item, then lets everything go.
 */
async function driveToBox(page: Page): Promise<void> {
  await page.evaluate(() => {
    const down = new Set<string>();
    const key = (code: string, press: boolean): void => {
      if (press === down.has(code)) return;
      if (press) down.add(code);
      else down.delete(code);
      window.dispatchEvent(new KeyboardEvent(press ? 'keydown' : 'keyup', { code }));
    };
    const drive = (): void => {
      const items = window.seedCircuit.view!.online.items();
      const state = window.seedCircuit.drive!.state();
      const yours = window.seedCircuit.view!.online.race()?.yours ?? -1;
      if (!items?.shown || !state || items.state.karts[yours]?.held) {
        for (const code of [...down]) key(code, false);
        return;
      }
      const { x, y, z, w } = state.rotation;
      // The way the kart faces: its own -z turned by its rotation.
      const facing = { x: -2 * (x * z + w * y), z: -(1 - 2 * (x * x + y * y)) };
      const row = items.shown.boxes.filter((_, k) => items.boxes[k]!.row === 0).map(({ position }) => ({ x: position.x - state.position.x, z: position.z - state.position.z }));
      const to = row.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]!;
      const turn = Math.atan2(facing.x * to.z - facing.z * to.x, facing.x * to.x + facing.z * to.z);
      key('KeyW', true);
      key('KeyD', turn > 0.02);
      key('KeyA', turn < -0.02);
      requestAnimationFrame(drive);
    };
    drive();
  });
}

/**
 * Takes a picture once a page shows what is wanted, looked for every frame: `held`, your kart holding an item that has landed; `others`,
 * another kart spun out or in a bubble within 35 m in front of the camera, 8 s or more into the race.
 */
async function photograph(page: Page, want: 'held' | 'others', path: string): Promise<void> {
  await page.waitForFunction(
    (what) => {
      const view = window.seedCircuit.view!;
      const items = view.online.items();
      const race = view.online.race();
      if (!items || !race) return false;
      const { karts, clock } = items.state;
      const yours = karts[race.yours]!;
      if (what === 'held') return yours.held !== null && clock > yours.readyAt + 20;
      // Past the crowd on the grid.
      if (clock < 720) return false;
      const { eye } = view.camera();
      const { position: you } = race.karts[race.yours]!;
      const ahead = { x: you.x - eye.x, z: you.z - eye.z };
      return race.drawn.some(({ slot, position }) => {
        const kart = karts[race.slots.indexOf(slot)]!;
        const spun = kart.hitAt >= 0 && clock > kart.hitAt + 6 && clock < kart.hitAt + 25;
        const bubble = clock < kart.bubbleUntil - 30 && clock > kart.bubbleUntil - 460;
        const to = { x: position.x - eye.x, z: position.z - eye.z };
        const away = Math.hypot(to.x, to.z);
        return (spun || bubble) && away < 35 && (to.x * ahead.x + to.z * ahead.z) / (away * Math.hypot(ahead.x, ahead.z)) > 0.9;
      });
    },
    want,
    { timeout: 150_000, polling: 'raf' },
  );
  await page.screenshot({ path });
}

/** A watcher's picture: the camera moved on (right) to a kart in a bubble, a gust or a gale with a second and a half of it left. */
async function photographWatched(page: Page, path: string): Promise<void> {
  await expect(async () => {
    const { acted, watched } = await page.evaluate(() => {
      const { state } = window.seedCircuit.view!.online.items()!;
      const race = window.seedCircuit.view!.online.race()!;
      const until = state.clock + 90;
      return { acted: race.slots.filter((_, k) => Math.max(state.karts[k]!.bubbleUntil, state.karts[k]!.gustUntil, state.karts[k]!.galeUntil) > until), watched: race.watched };
    });
    expect(acted.length).toBeGreaterThan(0);
    if (!acted.includes(watched!)) await page.keyboard.press('ArrowRight');
    expect(acted).toContain(watched);
    await page.screenshot({ path });
  }).toPass({ timeout: 150_000, intervals: [50] });
}

/** E down and up again with no frame between. */
async function tapE(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyE', key: 'e' }));
  });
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
  test('two players in Chromium and Firefox race seed 7 with 2 racers: each sees the other move with their name over them, the same items and results on both; a third page joining mid-race watches, then sits in the lobby', async ({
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
      for (const page of [host, guest]) {
        await followItems(page);
        // A key starts a page's sound; its item sounds are in before the first boxes.
        await page.keyboard.press('Shift');
        await expect.poll(() => page.evaluate(() => Object.values(window.seedCircuit.sound!.status().items.files)), { timeout: 15_000 }).toEqual(Array(Object.keys(ITEM_SOUNDS).length).fill('ready'));
      }
      // Its boxes on both (M9.11), all standing, no item card yet, and its key said.
      for (const page of [host, guest]) {
        await expect.poll(() => itemsDrawn(page)).toBeGreaterThan(0);
        expect(await itemsDrawn(page)).toBe((await itemsOf(page))!.boxes.length);
        await expect(itemCard(page)).toBeHidden();
        await expect(page.getByTestId('world-hint')).toContainText('E uses an item.');
      }
      expect((await itemsOf(guest))!.boxes).toEqual((await itemsOf(host))!.boxes);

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
      // It sees the race's boxes and items (M9.11), with no card and no warnings of its own.
      await followItems(watcher);
      await expect.poll(() => itemsDrawn(watcher)).toBeGreaterThan(0);
      await expect(watcher.getByTestId('world-hint')).not.toContainText('item');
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
      const [hostSaw, guestSaw, watcherSaw] = [await itemsSeen(host), await itemsSeen(guest), await itemsSeen(watcher)];
      const [hostItems, guestItems] = [(await itemsOf(host))!, (await itemsOf(guest))!];
      const quiet = await itemSounds(host);
      // Your row in the accent (checked before the room goes back to its lobby, `online.resultsFor` later).
      await expect(guest.getByTestId('results-row').filter({ hasText: 'Sam (you)' })).toHaveClass(/world-race-accent/);
      const rows = await resultRows(host);
      expect(rows).toHaveLength(4);
      expect(await resultRows(guest)).toEqual(rows);
      expect(await resultRows(watcher)).toEqual(rows);
      expect(rows.map((r) => r.name).sort()).toEqual([...hostRace0.names].sort());
      // The same items on both players' pages, to the step (M9.11): every box taken, item used and hit, and the boxes as
      // they were left. A player whose kart took one saw it on the card and heard it (in some lanes a racer's kart takes
      // none all race: "E tapped" has a box taken for certain).
      const inOrder = ({ takes, uses, hits, robs }: ItemsSeen) => ({ takes: [...takes].sort(), uses: [...uses].sort(), hits: [...hits].sort(), robs: [...robs].sort() });
      expect(inOrder(guestSaw)).toEqual(inOrder(hostSaw));
      expect(hostSaw.takes.length).toBeGreaterThan(0);
      expect(hostSaw.uses.length).toBeGreaterThan(0);
      expect(guestItems.state.boxes).toEqual(hostItems.state.boxes);
      expect(guestItems.state.things).toEqual(hostItems.state.things);
      for (const [page, k, saw] of [[host, hostRace0.yours, hostSaw], [guest, guestRace0.yours, guestSaw]] as const) {
        const took = saw.takes.some((what) => what.startsWith(`${k}@`));
        expect(saw.held.length > 0, `kart ${k}'s items on its card`).toBe(took);
        const sounds = await itemSounds(page);
        expect(sounds.box > 0, `kart ${k}'s boxes heard`).toBe(took);
        // Each box's item rolled first (M9.19), its name kept until it landed, with ticks and a chime.
        expect(saw.rolls > 0, `kart ${k}'s rolls on its card`).toBe(took);
        expect(saw.early).toEqual([]);
        expect(sounds.tick > 0, `kart ${k}'s ticks heard`).toBe(took);
        expect(sounds.land > 0, `kart ${k}'s landings heard`).toBe(took);
        expect(saw.programs).toBeGreaterThan(0);
        expect(saw.most, 'shaders built during the race').toBe(saw.programs);
      }
      // What happened while the watcher was there it saw as they did; nothing on its card, and no box of its own to hear.
      expect(watcherSaw.takes.length + watcherSaw.uses.length).toBeGreaterThan(0);
      for (const hit of watcherSaw.hits) expect(hostSaw.hits).toContain(hit);
      expect([watcherSaw.held, watcherSaw.alerts, watcherSaw.rolls]).toEqual([[], [], 0]);
      const theirs = await itemSounds(watcher);
      expect([theirs.box, theirs.tick, theirs.land]).toEqual([0, 0, 0]);
      // Behind the results nothing more of them is heard, nor shown on a card.
      expect(await itemSounds(host)).toEqual(quiet);
      await expect(itemCard(host)).toBeHidden();
      console.log(`items: ${hostSaw.takes.length} boxes taken, ${hostSaw.uses.length} items used, ${hostSaw.hits.length} hits, ${hostSaw.robs.length} robberies, on the road ${hostSaw.things.join(' ')}; the watcher saw ${watcherSaw.hits.length}; shaders ${hostSaw.programs} and ${guestSaw.programs}`);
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
    // Its items are drawn at the race's own moment (M9.11), the shared clock's step, not its own steps since it came back.
    const again = await guest.evaluate(() => ({ items: window.seedCircuit.view!.online.items()!, step: window.seedCircuit.drive!.state()!.step }));
    expect(again.items.state.clock - again.step).toBeGreaterThan(600);
    expect(again.items.shown!.moment).toBeGreaterThanOrEqual(again.items.state.clock - 1);
    expect(again.items.shown!.moment).toBeLessThanOrEqual(again.items.state.clock);
    // The next box taken is drawn gone since the step it was taken.
    await expect
      .poll(
        () =>
          guest.evaluate((back) => {
            const { state, shown } = window.seedCircuit.view!.online.items()!;
            const k = shown!.boxes.findIndex((box) => !box.up);
            if (k < 0) return null;
            return Math.abs(shown!.boxes[k]!.since - (shown!.moment - (state.boxes[k]!.backAt - back))) < 1e-6 && shown!.boxes[k]!.since <= back;
          }, config.items.back * config.sim.stepsPerSecond),
        { timeout: 120_000 },
      )
      .toBe(true);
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

  test('a late joiner given the slot of a player who left watches the race, their kart not named after the joiner (M9.19)', async ({ browser, browserName }) => {
    test.setTimeout(240_000);
    const { racing, done } = await racingBrowser(browser, browserName);
    const host = await racePage(racing);
    // A full room: the host's page and seven players from Node, who have loaded but never drive.
    const { code, link } = await hostRace(host, 7, 'Tane', '', 0, 'Normal');
    const others: WebSocket[] = [];
    for (let slot = 2; slot <= 8; slot++) others.push(await nodePlayer(code, `Node ${slot}`));
    for (const ws of others) ws.send(encodeMessage({ type: 'loaded', seed: 7, version: 1, lapLength: 1890 }));
    await startRace(host, [host], 8);
    // The player in slot 4 leaves, and the joiner gets the slot: there is no other.
    others[2]!.send(encodeMessage({ type: 'leave' }));
    await expect.poll(async () => (await state(host)).room!.players.find((p) => p.slot === 4)?.status, { timeout: 15_000 }).toBe('left');
    const joiner = await racePage(racing);
    await joiner.goto(`${link}&${LIGHT_RACE}&name=Kiri`);
    await expect(body(joiner)).toHaveAttribute('data-screen', 'watching', { timeout: 45_000 });
    await expect(body(joiner)).toHaveAttribute('data-online-race', 'watching', { timeout: 60_000 });
    expect((await state(joiner)).slot).toBe(4);
    const race = (await raceState(joiner))!;
    expect(race.yours).toBe(-1);
    expect(race.names[race.slots.indexOf(4)]).toBe('Player 4');
    expect(race.names[race.slots.indexOf(1)]).toBe('Tane');
    for (const ws of others) ws.close();
    await joiner.context().close();
    await host.context().close();
    await done();
  });

  test('E tapped uses the item held once it has landed, seen on the other page; a tap in the lobby, under the room’s card or while it rolls is not kept (M9.11, M9.19)', async ({ browser, browserName }) => {
    test.setTimeout(300_000);
    const { racing, done } = await racingBrowser(browser, browserName);
    const host = await racePage(racing);
    const guest = await racePage(racing);
    // Seed 1, whose first boxes stand down the straight ahead of the grid. Neither has a stand-in: the host stays put.
    const { link } = await hostRace(host, 1, 'Tane', '', 0, 'Normal');
    await joinRace(guest, link, 'Sam', '', 2);
    await guest.keyboard.press('e');
    await startRace(host, [host, guest], 2);
    const k = (await raceState(guest))!.yours;
    const yours = async (page: Page) => (await itemsOf(page))!.state.karts[k]!;
    // Under the room's card, where nothing pressed drives.
    const tapUnderCard = async (): Promise<void> => {
      await guest.keyboard.press('Escape');
      await expect(body(guest)).toHaveAttribute('data-screen', 'onlineMenu');
      await guest.keyboard.press('e');
      await guest.keyboard.press('Escape');
      await expect(body(guest)).toHaveAttribute('data-screen', 'online');
      // The card's button keeps the focus, and so the keys, until the browser next draws.
      await guest.waitForFunction(() => document.activeElement === document.body);
    };
    await tapUnderCard();
    await driveToBox(guest);
    // While it rolls (M9.19) the card names nothing, and a tap is lost: looked at and tapped in the first frame that shows
    // it rolling, as the shared clock does not wait for a slow page.
    const rolled = await guest.waitForFunction(
      (kart) => {
        const card = document.querySelector('[data-testid="item-card"]')!;
        if (!card.querySelector('[data-rolling]')) return null;
        const { karts, clock } = window.seedCircuit.view!.online.items()!.state;
        const named = card.querySelector('[data-testid="item-name"]')!.checkVisibility({ visibilityProperty: true });
        for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyE', key: 'e' }));
        return { clock, readyAt: karts[kart]!.readyAt, named };
      },
      k,
      { timeout: 60_000, polling: 'raf' },
    );
    const roll = (await rolled.jsonValue())!;
    expect(roll.named).toBe(false);
    expect(roll.clock).toBeLessThan(roll.readyAt);
    const taken = await yours(guest);
    expect(taken.readyAt - taken.tookAt).toBe(config.items.roll * config.sim.stepsPerSecond);
    await expect.poll(async () => (await itemsOf(guest))!.state.clock, { timeout: 10_000 }).toBeGreaterThan(taken.readyAt + 30);
    expect(await yours(guest)).toMatchObject({ held: taken.held, usedAt: -1 });
    await expect(guest.locator('[data-testid="item-card"] [data-rolling]')).toHaveCount(0);
    await expect(guest.getByTestId('item-name')).toHaveText(ITEM_NAMES[taken.held!]);
    await expect(guest.getByTestId('item-key')).toHaveText('E');
    await expect(guest.getByTestId('item-hint')).toHaveText(ITEM_HINTS[taken.held!]);
    // Kept: neither the taps before it nor one under the card now use it.
    await tapUnderCard();
    await guest.waitForTimeout(700);
    expect(await yours(guest)).toMatchObject({ held: taken.held, tookAt: taken.tookAt, usedAt: -1 });
    console.log(`the item taken: ${taken.held}`);
    if (taken.held === 'parrot') {
      // Nobody to rob: it is kept. The host then takes a box, and has an item to lose.
      await tapE(guest);
      await guest.waitForTimeout(700);
      expect(await yours(guest)).toMatchObject({ held: 'parrot', usedAt: -1 });
      await expect(itemCard(host).getByTestId('item-name')).toBeHidden();
      await driveToBox(host);
      await expect(host.getByTestId('item-name')).toBeVisible({ timeout: 60_000 });
      // Known on the guest's page too, which decides whom its Parrot flies to.
      await expect.poll(async () => (await itemsOf(guest))!.state.karts[1 - k]!.held, { timeout: 10_000 }).not.toBeNull();
      await expect.poll(async () => (await itemsOf(guest))!.state.clock > (await itemsOf(guest))!.state.karts[1 - k]!.readyAt, { timeout: 10_000 }).toBe(true);
    }
    await tapE(guest);
    await expect.poll(async () => (await yours(guest)).used, { timeout: 10_000 }).toBe(taken.held);
    const used = await yours(guest);
    if (taken.held === 'parrot') {
      // It brings the host's item, ready at once: no roll. Both pages have it so.
      await expect.poll(async () => (await yours(guest)).held, { timeout: 10_000 }).not.toBeNull();
      const brought = await yours(guest);
      expect(brought.readyAt).toBe(brought.tookAt);
      await expect(guest.getByTestId('item-name')).toHaveText(ITEM_NAMES[brought.held!]);
      await expect.poll(async () => (await yours(host)).held, { timeout: 10_000 }).toBe(brought.held);
      expect((await itemsOf(host))!.state.karts[1 - k]!).toMatchObject({ held: null, robbedAt: brought.tookAt });
    } else {
      expect(used.held).toBeNull();
      await expect(guest.getByTestId('item-name')).toBeHidden();
      // The host's page has it taken and used on the same steps, and no card of its own for it.
      await expect.poll(async () => (await yours(host)).usedAt, { timeout: 10_000 }).toBe(used.usedAt);
      expect(await yours(host)).toMatchObject({ held: null, tookAt: used.tookAt, used: used.used });
    }
    await expect(itemCard(host).getByTestId('item-name')).toBeHidden();
    await host.context().close();
    await guest.context().close();
    await done();
  });

  test('Items turned off in the lobby: no boxes, no card and nothing to use, on either page (M9.11)', async ({ browser, browserName }) => {
    test.setTimeout(300_000);
    const { racing, done } = await racingBrowser(browser, browserName);
    const host = await racePage(racing);
    const guest = await racePage(racing);
    const { link } = await hostRace(host, 1, 'Tane', '&standin=normal', 2, 'Normal', LIGHT_RACE, false);
    await joinRace(guest, link, 'Sam', '', 2);
    await startRace(host, [host, guest], 2);
    await expect.poll(async () => (await yourKart(guest)).phase, { timeout: 30_000 }).toBe('racing');
    await guest.keyboard.down('w');
    // Past the first boxes there would be, E pressed on the way.
    for (let k = 0; k < 8; k++) {
      await guest.keyboard.press('e');
      await guest.waitForTimeout(1000);
      for (const page of [host, guest]) {
        expect(await itemsOf(page)).toBeNull();
        expect(await itemsDrawn(page)).toBe(0);
        await expect(itemCard(page)).toBeHidden();
      }
    }
    await guest.keyboard.up('w');
    for (const page of [host, guest]) {
      await expect(page.getByTestId('world-hint')).not.toContainText('item');
      expect(Object.values(await itemSounds(page)).every((count) => count === 0)).toBe(true);
    }
    await host.context().close();
    await guest.context().close();
    await done();
  });

  test('the room played in the page for `npm run perf` races with items, or without when asked (M9.11)', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'npm run perf runs in Chromium');
    test.setTimeout(300_000);
    const { racing, done } = await racingBrowser(browser, browserName);
    for (const [asked, items] of [['1', true], ['0', false]] as const) {
      const page = await racePage(racing);
      await page.goto(`/?seed=7&${LIGHT_RACE}&bot=off&room=PERF&name=You&fakeroom=1&standin=hard&items=${asked}`);
      await expect(body(page)).toHaveAttribute('data-online-race', 'racing', { timeout: 90_000 });
      if (items) {
        await expect.poll(() => itemsDrawn(page), { timeout: 30_000 }).toBeGreaterThan(0);
        // The friends' items reach the page: something of theirs on the road soon after "go".
        await expect.poll(async () => (await itemsOf(page))!.shown!.things.length, { timeout: 40_000 }).toBeGreaterThan(0);
        // A friend's Conch (M9.19): its blast on the friend's kart as it is drawn, a little behind where it is in the race.
        const blast = await page.waitForFunction(
          () => {
            const items = window.seedCircuit.view!.online.items();
            const race = window.seedCircuit.view!.online.race();
            const k = items?.state.things.findIndex((thing) => thing.kind === 'conch' && thing.owner !== race!.yours) ?? -1;
            if (k < 0 || !items!.shown) return null;
            const { owner, id } = items!.state.things[k]!;
            const at = items!.shown.things.find((thing) => thing.key === `${owner}:${id}`)?.position;
            const kart = race!.drawn.find(({ slot }) => slot === race!.slots[owner]);
            if (!at || !kart) return null;
            const inRace = race!.karts[owner]!.position;
            const from = (to: { x: number; z: number }): number => Math.hypot(at.x - to.x, at.z - to.z);
            return { drawn: from(kart.position), inRace: from(inRace) };
          },
          undefined,
          { timeout: 90_000, polling: 'raf' },
        );
        const away = (await blast.jsonValue())!;
        console.log(`a friend's Conch: ${away.drawn.toFixed(2)} m from its kart as drawn, ${away.inRace.toFixed(2)} m from where it is in the race`);
        expect(away.drawn).toBeLessThan(1);
      } else {
        expect(await itemsOf(page)).toBeNull();
        expect(await itemsDrawn(page)).toBe(0);
      }
      await page.context().close();
    }
    await done();
  });

  test('pictures of an online race with items on seeds 1, 7 and 42: yours with the card, another kart hit or in a bubble, and a watcher’s (M9.11)', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'pictures in Chromium only');
    test.setTimeout(1_200_000);
    const FULL = { width: 1280, height: 720 };
    const { racing, done } = await racingBrowser(browser, browserName);
    const WHOLE = 'quality=high&still=1&dev=1';
    for (const seed of [1, 7, 42]) {
      const shots = (name: string) => `test-results/screens/online-items-${pad(seed)}-${name}.png`;
      // Your view: driven to a box, as a racer in some lanes takes none.
      const host = await racePage(racing);
      const guest = await racePage(racing, FULL);
      const first = await hostRace(host, seed, 'Tane', '&standin=normal', 0, 'Normal');
      await joinRace(guest, first.link, 'Sam', '', 2, WHOLE);
      await startRace(host, [host, guest], 2);
      await driveToBox(guest);
      await photograph(guest, 'held', shots('held'));
      for (const page of [host, guest]) await page.context().close();
      // A watcher's, of a race with racers.
      const racer = await racePage(racing);
      const watcher = await racePage(racing, FULL);
      const second = await hostRace(racer, seed, 'Tane', '&standin=normal', 7, 'Normal');
      await startRace(racer, [racer], 1);
      await watcher.goto(`${second.link}&${WHOLE}&name=Kiri`);
      await expect(body(watcher)).toHaveAttribute('data-online-race', 'watching', { timeout: 60_000 });
      await expect(body(watcher)).toHaveAttribute('data-item-models', 'ready', { timeout: 60_000 });
      await photographWatched(watcher, shots('watching'));
      for (const page of [racer, watcher]) await page.context().close();
      // Another kart's: among seven friends with items in plenty (`npm run perf`'s room), one near you is soon hit or in a bubble.
      const pack = await racePage(racing, FULL);
      await pack.goto(`/?seed=${seed}&${WHOLE}&bot=off&room=PERF&name=You&fakeroom=1&standin=hard&items=1`);
      await expect(body(pack)).toHaveAttribute('data-online-race', 'racing', { timeout: 90_000 });
      await photograph(pack, 'others', shots('others'));
      await pack.context().close();
    }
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
