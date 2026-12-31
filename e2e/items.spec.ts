import { expect, test, type Page } from '@playwright/test';
import { ITEM_HINTS, ITEM_NAMES } from '../src/app/itemCard';
import { config } from '../src/config';
import { generateWorld } from '../src/gen';
import { encodeMessage, PROTOCOL } from '../src/net/protocol';
import { NEUTRAL_INPUT, packInput } from '../src/sim/input';
import type { ItemNews } from '../src/sim/items/types';
import { loadRapier } from '../src/sim/physics/rapier';
import { createRacing } from '../src/sim/racers';
import { openRaceCard, startTimeTrial } from './menus';

/**
 * A race with items on the page (M9.9): seed 7's race of 8, its items dealt from seed 7 (`itemseed=`), driven by the
 * inputs of a racer standing in for you in Node, so a box is taken, you are hit and your item is used on the same steps
 * as there; E and the left bumper; the card, the sounds, the boxes drawn, no shader built mid-race, the quality changed
 * mid-race, and races without items.
 */
const body = (page: Page) => page.locator('body');
const racing = async (page: Page) => (await page.evaluate(() => window.seedCircuit.drive!.racing()))!;
const drawn = (page: Page) => page.evaluate(() => window.seedCircuit.view!.stats());
const played = (page: Page) => page.evaluate(() => window.seedCircuit.sound!.status().items.played);
const card = (page: Page) => page.getByTestId('item-card');
const run = (page: Page, steps: number) => page.evaluate((count) => window.seedCircuit.drive!.run(count), steps);

/** Seed 7, 7 Normal racers, grid place 4, items from seed 7: kart 0 takes a Coconut, is hit by a Gull holding it, then uses it. */
const SEED_7 = 'seed=7&bot=off&mode=racers&racers=7&skill=normal&grid=4&items=1&itemseed=7';
const TAKEN = 775;
const HIT = 918;
const USED = 979;

async function open(page: Page, query: string, screen = 'race'): Promise<void> {
  await page.goto(`/?${query}`);
  await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
  await expect(body(page)).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
  await expect(body(page)).toHaveAttribute('data-screen', screen);
}

const frames = (page: Page, count: number) =>
  page.evaluate(async (n) => {
    for (let k = 0; k < n; k++) await new Promise<void>((done) => requestAnimationFrame(() => done()));
  }, count);

/** The first `steps` steps of that race in Node: what the stand-in pressed, everything that happened with the items, the fingerprint. */
async function inNode(steps: number): Promise<{ inputs: number[]; news: ItemNews[]; hash: string }> {
  const race = createRacing(await loadRapier(), generateWorld(7, config), config, { racers: 7, skill: 'normal', yourSlot: 3, standIn: true, items: { seed: 7 } });
  const inputs: number[] = [];
  for (let step = 0; step < steps; step++) {
    race.step(NEUTRAL_INPUT);
    inputs.push(packInput(race.field.states()[0]!.input));
  }
  const out = { inputs, news: race.tell(), hash: race.hash() };
  race.free();
  return out;
}

/** Packed inputs replayed on the page, `piece` steps at a time with a frame of its own after each, for the sounds. */
async function feed(page: Page, inputs: readonly number[], piece = 600): Promise<void> {
  for (let from = 0; from < inputs.length; from += piece) {
    await page.evaluate((list) => window.seedCircuit.drive!.replay(list), inputs.slice(from, from + piece));
    await frames(page, 2);
  }
}

test('a box taken, a hit and an item used, each drawn, said on the card and heard, on the steps they happen in Node', async ({ page, browserName }) => {
  test.setTimeout(240_000);
  const node = await inNode(1000);
  const yours = node.news.filter((item) => item.kart === 0).map(({ type, clock }) => [type, clock]);
  expect(yours).toEqual([['take', TAKEN], ['hit', HIT], ['use', USED]]);

  await open(page, `${SEED_7}&still=1`);
  const first = (await racing(page)).items!;
  expect(first.seed).toBe(7);
  await expect(card(page)).toBeHidden();
  await expect(page.getByTestId('world-hint')).toContainText('E uses an item.');
  // Every box drawn from the start.
  expect((await drawn(page)).items.shown).toBe(first.boxes.length);
  // A key starts the sound, and its files are waited for.
  await page.keyboard.press('Shift');
  await expect.poll(() => page.evaluate(() => Object.values(window.seedCircuit.sound!.status().items.files)), { timeout: 30_000 }).toEqual(Array(6).fill('ready'));

  let at = 0;
  const to = async (step: number, piece: number): Promise<void> => {
    await feed(page, node.inputs.slice(at, step), piece);
    at = step;
  };
  await to(TAKEN - 5, 300);
  expect((await played(page)).box).toBe(0);
  await expect(card(page)).toBeHidden();

  // The box taken: gone from the road, its item on the card with its key and what it does, its sound once.
  await to(TAKEN + 15, 20);
  expect((await racing(page)).items!.state.karts[0]!.held).toBe('coconut');
  await expect(page.getByTestId('item-name')).toHaveText(ITEM_NAMES.coconut);
  await expect(page.getByTestId('item-key')).toHaveText('E');
  await expect(page.getByTestId('item-hint')).toHaveText(ITEM_HINTS.coconut);
  await expect(page.getByTestId('item-alert')).toBeHidden();
  expect((await played(page)).box).toBe(1);
  const { state } = (await racing(page)).items!;
  const standing = state.boxes.filter((box) => box.backAt <= state.clock).length;
  expect(standing).toBeLessThan(first.boxes.length);
  expect((await drawn(page)).items.shown).toBe(standing + state.things.length + state.karts.filter((kart) => state.clock < kart.bubbleUntil).length);

  // Hit by a gull: said on the card, the item kept, a knock and a cry heard.
  const before = await played(page);
  await to(HIT + 5, 20);
  await expect(page.getByTestId('item-alert')).toHaveText('Hit!');
  await expect(page.getByTestId('item-name')).toHaveText(ITEM_NAMES.coconut);
  expect((await played(page)).gull).toBeGreaterThan(before.gull);
  expect((await played(page)).coconut).toBeGreaterThan(before.coconut);

  // The coconut let go: on the road, and off the card.
  await to(USED + 5, 20);
  expect((await racing(page)).items!.state.things.filter((thing) => thing.owner === 0).map((thing) => thing.kind)).toEqual(['coconut']);
  await expect(card(page)).toBeHidden();

  await to(node.inputs.length, 20);
  expect(await page.evaluate(() => window.seedCircuit.drive!.hash()), `after ${at} steps in ${browserName}`).toBe(node.hash);
  expect((await racing(page)).items!.news).toEqual(node.news);

  // Paused, nothing more is heard.
  const heard = await played(page);
  await page.keyboard.press('Escape');
  await expect(body(page)).toHaveAttribute('data-screen', 'paused');
  await frames(page, 3);
  expect(await played(page)).toEqual(heard);
});

/** Whether kart 0 has used its item. */
const hasUsed = async (page: Page): Promise<boolean> => (await racing(page)).items!.news.some((item) => item.type === 'use' && item.kart === 0);

test('E tapped between two frames uses the item held', async ({ page }) => {
  test.setTimeout(150_000);
  const node = await inNode(TAKEN + 5);
  // Not held still: the page's own loop takes the steps.
  await open(page, SEED_7);
  // Down and up again with no frame between: replayed and tapped in one go.
  await page.evaluate((list) => {
    window.seedCircuit.drive!.reset();
    window.seedCircuit.drive!.replay(list);
    for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyE', key: 'e' }));
  }, node.inputs);
  await expect.poll(() => hasUsed(page), { timeout: 20_000 }).toBe(true);
  expect((await racing(page)).items!.state.karts[0]!.held).toBeNull();
});

test('the left bumper uses the item held, and the card names it while a controller is used', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    const pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => 0) };
    (window as unknown as { testPad: typeof pad }).testPad = pad;
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => [{ connected: true, mapping: 'standard', axes: pad.axes, buttons: pad.buttons.map((value) => ({ value, pressed: value > 0.5 })) }],
    });
  });
  const press = (button: number, value: number) => page.evaluate(([b, v]) => ((window as unknown as { testPad: { buttons: number[] } }).testPad.buttons[b!] = v!), [button, value]);
  const node = await inNode(TAKEN + 5);
  await open(page, SEED_7);
  await page.evaluate((list) => {
    window.seedCircuit.drive!.reset();
    window.seedCircuit.drive!.replay(list);
  }, node.inputs);
  await expect(page.getByTestId('item-key')).toHaveText('E');
  // The right trigger, then the bumper.
  await press(7, 1);
  await expect(page.getByTestId('item-key')).toHaveText('LB');
  // Tapped, not held, until it is used: the race runs on by itself here, and a press while spun out (hit at step 918, for
  // a second) is lost for as long as the button is down.
  await expect(async () => {
    await press(4, 1);
    await frames(page, 2);
    await press(4, 0);
    await frames(page, 2);
    expect(await hasUsed(page)).toBe(true);
  }).toPass({ timeout: 20_000 });
});

test('builds no shader once the race is drawn, through boxes, seaweed, gulls, coconuts, hits and gales; and the quality changed mid-race keeps the items', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, 'seed=42&still=1&bot=off&mode=racers&racers=7&skill=normal&grid=4&standin=normal&items=1&itemseed=7');
  await expect(body(page)).toHaveAttribute('data-item-models', 'ready', { timeout: 60_000 });
  await expect(body(page)).toHaveAttribute('data-effects', 'ready', { timeout: 60_000 });
  await frames(page, 3);
  const atStart = (await drawn(page)).programs;
  const seen = new Set<string>();
  /** What acts now, for the test to have seen each kind. */
  const look = async (): Promise<void> => {
    const { state } = (await racing(page)).items!;
    for (const thing of state.things) seen.add(thing.kind);
    for (const kart of state.karts) {
      if (state.clock < kart.gustUntil) seen.add('gust');
      if (state.clock < kart.galeUntil) seen.add('gale');
      if (state.clock < kart.bubbleUntil) seen.add('bubble');
      if (kart.hitAt >= 0 && state.clock < kart.hitAt + config.items.hit.time * config.sim.stepsPerSecond) seen.add('hit');
    }
  };
  await run(page, 900);
  for (let piece = 0; piece < 28; piece++) {
    await run(page, 75);
    await look();
    expect((await drawn(page)).programs, `shaders built by step ${900 + 75 * (piece + 1)}`).toBe(atStart);
  }
  expect([...seen].sort()).toEqual(['bubble', 'coconut', 'gale', 'gull', 'gust', 'hit', 'seaweed']);

  // The view is another at the other quality: the same items in it, and the race as it was.
  const before = { items: (await drawn(page)).items.shown, hash: await page.evaluate(() => window.seedCircuit.drive!.hash()), hidden: await card(page).isHidden() };
  expect(before.items).toBeGreaterThan(10);
  await page.keyboard.press('q');
  await expect(body(page)).toHaveAttribute('data-world-quality', 'low');
  await frames(page, 2);
  expect({ items: (await drawn(page)).items.shown, hash: await page.evaluate(() => window.seedCircuit.drive!.hash()), hidden: await card(page).isHidden() }).toEqual(before);
});

test('each race and each restart deals other items; with Items off, and in a time trial, there are none', async ({ page }) => {
  test.setTimeout(150_000);
  await open(page, 'seed=7&still=1&bot=off', 'title');
  expect((await drawn(page)).items.shown).toBe(0);
  await openRaceCard(page);
  await page.keyboard.press('Enter');
  await expect(body(page)).toHaveAttribute('data-screen', 'race');
  const first = (await racing(page)).items!;
  expect((await drawn(page)).items.shown).toBe(first.boxes.length);
  await page.keyboard.press('Escape');
  await page.getByTestId('menu-choice').filter({ hasText: 'Restart' }).click();
  await expect(body(page)).toHaveAttribute('data-screen', 'race');
  const again = (await racing(page)).items!;
  expect(again.seed).not.toBe(first.seed);
  expect(again.boxes).toEqual(first.boxes);

  // Quit: no boxes behind the title. Items turned off on the Race card (up from Start): none in the race.
  await page.keyboard.press('Escape');
  await page.getByTestId('menu-choice').filter({ hasText: 'Quit to title' }).click();
  await expect(body(page)).toHaveAttribute('data-screen', 'title');
  await frames(page, 2);
  expect((await drawn(page)).items.shown).toBe(0);
  await openRaceCard(page);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('setting-value')).toHaveText(['7', 'Normal', 'Off']);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(body(page)).toHaveAttribute('data-screen', 'race');
  expect((await racing(page)).items).toBeNull();
  await run(page, 700);
  expect((await drawn(page)).items.shown).toBe(0);
  await expect(card(page)).toBeHidden();
  await expect(page.getByTestId('world-hint')).not.toContainText('item');

  await page.keyboard.press('Escape');
  await page.getByTestId('menu-choice').filter({ hasText: 'Quit to title' }).click();
  await expect(body(page)).toHaveAttribute('data-screen', 'title');
  await startTimeTrial(page);
  await run(page, 300);
  expect((await drawn(page)).items.shown).toBe(0);
  await expect(card(page)).toBeHidden();
});

/** Moments of races a stand-in drives for you, worked out in Node: the race's items' seed, the step, and what the card then shows. */
const MOMENTS: { seed: number; itemSeed: number; shots: [step: number, name: string, shows: string | null][] }[] = [
  { seed: 7, itemSeed: 7, shots: [[737, 'row', null], [790, 'held', 'Coconut'], [930, 'hit', 'Hit!'], [990, 'used', null]] },
  { seed: 7, itemSeed: 11, shots: [[1330, 'bubble', 'Bubble']] },
  { seed: 1, itemSeed: 7, shots: [[514, 'row', null], [1870, 'held', 'Gale'], [2010, 'gale', 'Gale']] },
  { seed: 42, itemSeed: 11, shots: [[894, 'row', null], [950, 'held', 'Gull'], [1624, 'gull', 'Gull behind you!'], [1638, 'hit', 'Hit!']] },
  { seed: 2024, itemSeed: 2, shots: [[533, 'row', null], [2915, 'gull', 'Gull behind you!'], [2950, 'hit', 'Hit!']] },
  { seed: 2024, itemSeed: 8, shots: [[3640, 'gust', 'Gust'], [4070, 'held', 'Coconut']] },
];

test.describe('pictures of a race with items (M9.9)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Screenshots are taken in Chromium only');
  for (const { seed, itemSeed, shots } of MOMENTS) {
    test(`the card and the road on seed ${seed}, items from seed ${itemSeed}`, async ({ page }) => {
      test.setTimeout(240_000);
      await open(page, `seed=${seed}&still=1&bot=off&mode=racers&racers=7&skill=normal&grid=4&standin=normal&items=1&itemseed=${itemSeed}`);
      await expect(body(page)).toHaveAttribute('data-item-models', 'ready', { timeout: 60_000 });
      await expect(body(page)).toHaveAttribute('data-effects', 'ready', { timeout: 60_000 });
      let at = 0;
      for (const [step, name, shows] of shots) {
        await run(page, step - at);
        at = step;
        if (shows) await expect(card(page)).toContainText(shows);
        await page.screenshot({ path: `test-results/screens/race-items-${String(seed).padStart(5, '0')}-${name}.png` });
      }
    });
  }
});

/** The heights the cards must fit: the suite's window, and what a browser leaves of a 1366 by 768 laptop's screen. */
const HEIGHTS = [800, 640];

/** A player that is not a page (as `online.spec.ts`): Node's WebSocket, welcomed into the room. */
async function joinBare(code: string, name: string): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:8787/rooms/${code}`, { headers: { Origin: 'http://127.0.0.1:5173' } } as unknown as string[]);
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('The WebSocket did not open'));
  });
  ws.send(encodeMessage({ type: 'hello', protocol: PROTOCOL, name }));
  return ws;
}

/** The menu card's top and bottom on the screen: all of it to be seen, with nothing to scroll to. */
async function fits(page: Page, height: number, what: string): Promise<void> {
  await page.setViewportSize({ width: 1280, height });
  const box = (await page.getByTestId('menu').boundingBox())!;
  expect(box.y, `${what}: its top at ${height}`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${what}: its bottom at ${height}`).toBeLessThanOrEqual(height);
  expect(await page.getByTestId('menu').evaluate((menu) => menu.scrollHeight - menu.clientHeight), `${what}: left to scroll at ${height}`).toBeLessThanOrEqual(0);
}

test('the settings card, the Race card and a full lobby fit the screen, at 1280 by 800 and on a small laptop', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough for the sizes');
  test.setTimeout(150_000);
  const shot = (name: string) => page.screenshot({ path: `test-results/screens/fits-${name}.png` });
  await open(page, 'seed=7&still=1&quality=low&bot=off&dev=1&name=Tane', 'title');
  await openRaceCard(page);
  for (const height of HEIGHTS) {
    await fits(page, height, 'the Race card');
    await shot(`race-${height}`);
  }
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByTestId('menu-choice').filter({ hasText: 'Settings' }).click();
  for (const height of HEIGHTS) {
    await fits(page, height, 'the settings card');
    await shot(`settings-${height}`);
  }
  await page.keyboard.press('Escape');

  // The host's lobby with seven more in it, each a bare connection as `online.spec.ts` makes them.
  await page.getByTestId('menu-choice').filter({ hasText: 'Multiplayer' }).click();
  await page.getByTestId('menu-choice').filter({ hasText: 'Host a room' }).click();
  await expect(body(page)).toHaveAttribute('data-screen', 'lobby');
  await expect.poll(() => page.evaluate(() => window.seedCircuit.view!.online.state().status)).toBe('open');
  const code = await page.evaluate(() => window.seedCircuit.view!.online.state().code!);
  const friends = await Promise.all(Array.from({ length: 7 }, (_, k) => joinBare(code, `Friend ${k + 2}`)));
  await expect(page.getByTestId('lobby-player')).toHaveCount(8);
  for (const height of HEIGHTS) {
    await fits(page, height, 'a full lobby');
    await shot(`lobby-${height}`);
  }
  for (const friend of friends) friend.close();
});
