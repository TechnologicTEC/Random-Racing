import { expect, test, type Browser, type Page } from '@playwright/test';
import { slotCss } from '../src/app/lobby';
import { decodeServer, encodeMessage, PROTOCOL } from '../src/net/protocol';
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
  await expect(host.getByTestId('room-row-value')).toHaveText([/^Halmore Speedway · v1-7$/, '7', 'Normal']);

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
  await expect(guest.getByTestId('room-setting-value')).toHaveText([/v1-7$/, '6', 'Normal']);

  // The host's racers and skill, shown on the guest's card. The host's choice is on Start race: up to Racers.
  await expect(choices(host).filter({ hasText: 'Start race' })).toBeFocused();
  await host.keyboard.press('ArrowUp');
  await host.keyboard.press('ArrowUp');
  await host.keyboard.press('ArrowLeft');
  await host.keyboard.press('ArrowLeft');
  await host.keyboard.press('ArrowDown');
  await host.keyboard.press('ArrowRight');
  await expect(host.getByTestId('room-row-value')).toHaveText([/v1-7$/, '4', 'Hard']);
  await expect(guest.getByTestId('room-setting-value')).toHaveText([/v1-7$/, '4', 'Hard']);

  // The host changes the island twice while the guest is still loading the first: the guest loads the newest only.
  await host.keyboard.press('ArrowUp');
  await host.keyboard.press('ArrowUp');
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

  // Start race: the server says go, and the page moves to the race (M8.7d races there).
  await expect(choices(host).filter({ hasText: 'Start race' })).toBeFocused();
  await host.keyboard.press('Enter');
  await expect(body(host)).toHaveAttribute('data-screen', 'online', { timeout: 15_000 });
  await expect(host.getByTestId('menu-heading')).toHaveText('Race starting…');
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
