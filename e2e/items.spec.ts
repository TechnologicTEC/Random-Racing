import { expect, test, type Page } from '@playwright/test';
import { ITEM_HINTS, ITEM_ICONS, ITEM_NAMES, rollPicture } from '../src/app/itemCard';
import { ITEM_SOUNDS } from '../src/audio/soundFiles';
import { config } from '../src/config';
import { generateWorld } from '../src/gen';
import { encodeMessage, PROTOCOL } from '../src/net/protocol';
import { NEUTRAL_INPUT, packInput } from '../src/sim/input';
import { ITEM_KINDS, type ItemNews, type ThingKind } from '../src/sim/items/types';
import { loadRapier } from '../src/sim/physics/rapier';
import { createRacing } from '../src/sim/racers';
import { openRaceCard, startTimeTrial } from './menus';

/**
 * A race with items on the page (M9.9), all ten of them and the roll (M9.19): seed 7's race of 8, its items dealt from a
 * seed of their own (`itemseed=`), driven by the inputs of a racer standing in for you in Node, so a box is taken, its
 * item lands and is used on the same steps as there; E and the left bumper; each new item, a robbery both ways and a
 * wave's warning in races found in Node; the card, the sounds, the boxes drawn, no shader built mid-race, the quality
 * changed mid-race, and races without items.
 */
const body = (page: Page) => page.locator('body');
const racing = async (page: Page) => (await page.evaluate(() => window.seedCircuit.drive!.racing()))!;
const drawn = (page: Page) => page.evaluate(() => window.seedCircuit.view!.stats());
const played = (page: Page) => page.evaluate(() => window.seedCircuit.sound!.status().items.played);
const card = (page: Page) => page.getByTestId('item-card');
/** The item card's main part while an item rolls (M9.16). */
const rolling = (page: Page) => card(page).locator('[data-rolling]');
const run = (page: Page, steps: number) => page.evaluate((count) => window.seedCircuit.drive!.run(count), steps);

/**
 * Seed 7, 7 Normal racers, grid place 4, items from seed 4: kart 0 takes a Conch, which lands two seconds later, and blows
 * it 97 steps after that, beside two others. No kart uses anything before, so nothing disturbs a test in between.
 */
const ITEMS_7 = 4;
const SEED_7 = `seed=7&bot=off&mode=racers&racers=7&skill=normal&grid=4&items=1&itemseed=${ITEMS_7}`;
/** The same drawn light, for a race that runs by itself (whole, in software, it takes 2 steps a second beside two other pages), and one stopped at often. */
const LIVE_7 = `${SEED_7}&quality=low&decor=off&grass=off&water=off&shadows=off`;
const TAKEN = 775;
const LANDED = TAKEN + config.items.roll * config.sim.stepsPerSecond;
const USED = 992;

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
  const race = createRacing(await loadRapier(), generateWorld(7, config), config, { racers: 7, skill: 'normal', yourSlot: 3, standIn: true, items: { seed: ITEMS_7 } });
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

/** Notes the icons a page fetches from now on, by their file names. */
function iconsFetched(page: Page): Set<string> {
  const seen = new Set<string>();
  page.on('requestfinished', (request) => {
    const file = /items\/icons\/([^/?]+)$/.exec(request.url())?.[1];
    if (file) seen.add(file);
  });
  return seen;
}

/** The picture the card shows now, by its file name. */
const picture = async (page: Page) => /icons\/([^"/]+)"/.exec(await page.getByTestId('item-icon').evaluate((icon) => (icon as HTMLElement).style.maskImage))?.[1];

/** How far a thing on the road is drawn from kart `k`, on the map, in metres. */
async function fromKart(page: Page, kind: ThingKind, k: number): Promise<number> {
  const { items, states } = await racing(page);
  const { position } = items!.shown!.things.find((thing) => thing.kind === kind)!;
  return Math.hypot(position.x - states[k]!.position.x, position.z - states[k]!.position.z);
}

test('a box taken, its item rolling, landed and used, each drawn, said on the card and heard, on the steps they happen in Node', async ({ page, browserName }) => {
  test.setTimeout(240_000);
  const node = await inNode(1060);
  const yours = node.news.filter((item) => item.kart === 0).map(({ type, clock, item }) => [type, clock, item]);
  expect(yours).toEqual([['take', TAKEN, 'conch'], ['use', USED, 'conch']]);

  const icons = iconsFetched(page);
  await open(page, `${LIVE_7}&still=1`);
  const first = (await racing(page)).items!;
  expect(first.seed).toBe(ITEMS_7);
  await expect(card(page)).toBeHidden();
  await expect(page.getByTestId('world-hint')).toContainText('E uses an item.');
  // Every box drawn from the start.
  expect((await drawn(page)).items.shown).toBe(first.boxes.length);
  // A key starts the sound, and its files are waited for. The roll's ten pictures are in before any box is reached (M9.19).
  await page.keyboard.press('Shift');
  await expect.poll(() => page.evaluate(() => Object.values(window.seedCircuit.sound!.status().items.files)), { timeout: 30_000 }).toEqual(Array(Object.keys(ITEM_SOUNDS).length).fill('ready'));
  await expect.poll(() => [...icons].sort(), { timeout: 15_000 }).toEqual(Object.values(ITEM_ICONS).sort());

  let at = 0;
  const to = async (step: number, piece: number): Promise<void> => {
    await feed(page, node.inputs.slice(at, step), piece);
    at = step;
  };
  await to(TAKEN - 5, 300);
  expect(await played(page)).toMatchObject({ box: 0, tick: 0, land: 0 });
  await expect(card(page)).toBeHidden();

  // The box taken: gone from the road, its sound once; its item rolls (M9.19): a picture and nothing that says which it is.
  await to(TAKEN + 15, 5);
  expect((await racing(page)).items!.state.karts[0]!).toMatchObject({ held: 'conch', readyAt: LANDED });
  await expect(rolling(page)).toBeVisible();
  for (const part of ['item-name', 'item-key', 'item-hint', 'item-alert']) await expect(page.getByTestId(part)).toBeHidden();
  expect(await played(page)).toMatchObject({ box: 1, land: 0 });
  const { state } = (await racing(page)).items!;
  const standing = state.boxes.filter((box) => box.backAt <= state.clock).length;
  expect(standing).toBeLessThan(first.boxes.length);
  expect((await drawn(page)).items.shown).toBe(standing + state.things.length + state.karts.filter((kart) => state.clock < kart.bubbleUntil).length);
  // The picture of each moment, the same as worked out here, and a tick for each new one.
  const shown = new Set<string>();
  for (let step = TAKEN + 20; step < LANDED; step += 5) {
    await to(step, 5);
    const { kind, count } = rollPicture({ held: 'conch', tookAt: TAKEN, readyAt: LANDED }, step)!;
    expect(await picture(page), `the picture at step ${step}`).toBe(ITEM_ICONS[kind]);
    expect((await played(page)).tick, `ticks by step ${step}`).toBeLessThanOrEqual(count);
    shown.add(kind);
  }
  expect(shown.size).toBeGreaterThan(5);
  expect((await played(page)).tick).toBeGreaterThan(10);

  // Landed on the item dealt: its name, its key and what it does, a chime once, and no more ticks.
  await to(LANDED + 5, 5);
  await expect(rolling(page)).toHaveCount(0);
  expect(await picture(page)).toBe(ITEM_ICONS.conch);
  await expect(page.getByTestId('item-name')).toHaveText(ITEM_NAMES.conch);
  await expect(page.getByTestId('item-key')).toHaveText('E');
  await expect(page.getByTestId('item-hint')).toHaveText(ITEM_HINTS.conch);
  const { tick, land, box } = await played(page);
  expect({ land, box }).toEqual({ land: 1, box: 1 });

  // The Conch blown: heard once, off the card, its blast on your kart as it drives on, and the karts near you hit.
  await to(USED + 2, 2);
  await expect(card(page)).toBeHidden();
  expect((await racing(page)).items!.state.things.filter((thing) => thing.owner === 0).map((thing) => thing.kind)).toEqual(['conch']);
  expect(await fromKart(page, 'conch', 0)).toBeLessThan(1);
  await to(USED + 20, 5);
  expect(await fromKart(page, 'conch', 0)).toBeLessThan(1);
  expect(node.news.filter((item) => item.type === 'hit' && item.other === 0).length).toBeGreaterThan(0);
  expect((await played(page)).conch).toBeGreaterThan(0);
  expect(await played(page)).toMatchObject({ tick, land, box });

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

test('nothing of a roll is heard while paused; it goes on from there', async ({ page }) => {
  test.setTimeout(150_000);
  // Short of the box by more than a frame's steps (5 at most): nothing is heard of what falls in the replay's jump of the clock.
  const node = await inNode(TAKEN - 15);
  // Not held still: the page's own loop takes the steps, so that only the pause can stop them.
  await open(page, LIVE_7);
  await page.keyboard.press('Shift');
  await expect.poll(() => page.evaluate(() => Object.values(window.seedCircuit.sound!.status().items.files).every((file) => file === 'ready')), { timeout: 30_000 }).toBe(true);
  await page.evaluate((list) => {
    window.seedCircuit.drive!.reset();
    window.seedCircuit.drive!.replay(list);
  }, node.inputs);
  await page.waitForFunction(() => window.seedCircuit.sound!.status().items.played.tick > 0, null, { polling: 'raf', timeout: 60_000 });
  await page.keyboard.press('Escape');
  await expect(body(page)).toHaveAttribute('data-screen', 'paused');
  await frames(page, 2);
  const heard = await played(page);
  const at = await clockNow(page);
  expect(heard).toMatchObject({ box: 1, land: 0 });
  await page.waitForTimeout(1000);
  expect(await clockNow(page)).toBe(at);
  expect(await played(page)).toEqual(heard);
  await page.keyboard.press('Escape');
  await expect(body(page)).toHaveAttribute('data-screen', 'race');
  await expect.poll(async () => (await played(page)).land, { timeout: 60_000 }).toBe(1);
  const after = await played(page);
  expect(after.tick).toBeGreaterThan(heard.tick);
  expect(after.box).toBe(1);
});

/** Whether kart 0 has used its item. */
const hasUsed = async (page: Page): Promise<boolean> => (await racing(page)).items!.news.some((item) => item.type === 'use' && item.kart === 0);
/** Inputs replayed, then E down and up again with no frame between, in one go. */
const replayAndTap = (page: Page, inputs: readonly number[]) =>
  page.evaluate((list) => {
    window.seedCircuit.drive!.reset();
    window.seedCircuit.drive!.replay(list);
    for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyE', key: 'e' }));
  }, [...inputs]);
const clockNow = async (page: Page): Promise<number> => (await racing(page)).items!.state.clock;

test('E tapped between two frames uses the item held', async ({ page }) => {
  test.setTimeout(150_000);
  const node = await inNode(LANDED + 5);
  // Not held still: the page's own loop takes the steps.
  await open(page, LIVE_7);
  await replayAndTap(page, node.inputs);
  await expect.poll(() => hasUsed(page), { timeout: 20_000 }).toBe(true);
  expect((await racing(page)).items!.state.karts[0]!.held).toBeNull();
});

test('E tapped or held while the item rolls is lost: it is not used by itself once it lands, and the next tap uses it (M9.19)', async ({ page }) => {
  test.setTimeout(240_000);
  const node = await inNode(TAKEN + 5);
  await open(page, LIVE_7);
  await replayAndTap(page, node.inputs);
  await expect.poll(() => clockNow(page), { timeout: 60_000 }).toBeGreaterThan(LANDED + 20);
  expect((await racing(page)).items!.state.karts[0]).toMatchObject({ held: 'conch', usedAt: -1 });
  await expect(page.getByTestId('item-name')).toHaveText(ITEM_NAMES.conch);
  await page.keyboard.press('e');
  await expect.poll(() => hasUsed(page), { timeout: 20_000 }).toBe(true);

  // Held from the roll till after it has landed: nothing either, until it is let go and pressed.
  await page.evaluate((list) => {
    window.seedCircuit.drive!.reset();
    window.seedCircuit.drive!.replay(list);
  }, node.inputs);
  await page.keyboard.down('e');
  await expect.poll(() => clockNow(page), { timeout: 60_000 }).toBeGreaterThan(LANDED + 20);
  expect(await hasUsed(page)).toBe(false);
  await page.keyboard.up('e');
  await page.keyboard.press('e');
  await expect.poll(() => hasUsed(page), { timeout: 20_000 }).toBe(true);
});

test('E held on the pause card is not a press as the race goes on, though the key repeats (M9.19)', async ({ page }) => {
  test.setTimeout(150_000);
  const node = await inNode(LANDED + 5);
  await open(page, LIVE_7);
  await page.evaluate((list) => {
    window.seedCircuit.drive!.reset();
    window.seedCircuit.drive!.replay(list);
  }, node.inputs);
  await page.keyboard.press('Escape');
  await expect(body(page)).toHaveAttribute('data-screen', 'paused');
  await page.keyboard.down('e');
  await page.getByTestId('menu-choice').filter({ hasText: 'Resume' }).click();
  await expect(body(page)).toHaveAttribute('data-screen', 'race');
  await page.waitForFunction(() => document.activeElement === document.body);
  const from = await clockNow(page);
  // Down again without having been let go: its repeats.
  for (let k = 0; k < 3; k++) await page.keyboard.down('e');
  await expect.poll(() => clockNow(page), { timeout: 20_000 }).toBeGreaterThan(from + 10);
  expect(await hasUsed(page)).toBe(false);
  await page.keyboard.up('e');
  await page.keyboard.press('e');
  await expect.poll(() => hasUsed(page), { timeout: 20_000 }).toBe(true);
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
  const node = await inNode(LANDED + 5);
  await open(page, LIVE_7);
  await page.evaluate((list) => {
    window.seedCircuit.drive!.reset();
    window.seedCircuit.drive!.replay(list);
  }, node.inputs);
  await expect(page.getByTestId('item-key')).toHaveText('E');
  // The right trigger, then the bumper.
  await press(7, 1);
  await expect(page.getByTestId('item-key')).toHaveText('LB');
  // Tapped, not held, until it is used: the race runs on by itself here, and a press while spun out is lost for as long as
  // the button is down.
  await expect(async () => {
    await press(4, 1);
    await frames(page, 2);
    await press(4, 0);
    await frames(page, 2);
    expect(await hasUsed(page)).toBe(true);
  }).toPass({ timeout: 20_000 });
});

/**
 * Races a racer drives for you (`standin=`), each found in Node to have what a test wants at the steps named; `drive.run`
 * takes them there. `grid=4` and Normal throughout; the items from their own seed.
 */
const standIn = (seed: number, itemSeed: number) => `seed=${seed}&still=1&bot=off&mode=racers&racers=7&skill=normal&grid=4&standin=normal&items=1&itemseed=${itemSeed}`;

/** Opens such a race with its sound on, and gives what takes it to a step: a frame every `piece` steps for the last 60, so what happens there is heard. */
async function openStandIn(page: Page, seed: number, itemSeed: number): Promise<(step: number) => Promise<void>> {
  await open(page, standIn(seed, itemSeed));
  await page.keyboard.press('Shift');
  await expect.poll(() => page.evaluate(() => Object.values(window.seedCircuit.sound!.status().items.files).every((file) => file === 'ready')), { timeout: 30_000 }).toBe(true);
  let at = 0;
  return async (step) => {
    const quiet = Math.max(at, step - 60);
    if (quiet > at) await run(page, quiet - at);
    await frames(page, 2);
    for (at = quiet; at < step; at = Math.min(step, at + 10)) {
      await run(page, Math.min(10, step - at));
      await frames(page, 2);
    }
  };
}
const kart = async (page: Page, k = 0) => (await racing(page)).items!.state.karts[k]!;

test('a Crab dropped behind you scuttles across the road (M9.19)', async ({ page }) => {
  test.setTimeout(240_000);
  const to = await openStandIn(page, 7, 2);
  await to(1790);
  await expect(page.getByTestId('item-name')).toHaveText(ITEM_NAMES.crab);
  const before = (await played(page)).crab;
  await to(1800);
  const place = async () => (await racing(page)).items!.shown!.things.find((thing) => thing.kind === 'crab')!.position;
  expect((await kart(page)).used).toBe('crab');
  await expect(card(page)).toBeHidden();
  expect((await played(page)).crab).toBe(before + 1);
  const from = await place();
  expect((await drawn(page)).items.shown).toBeGreaterThan((await racing(page)).items!.boxes.length - 8);
  await to(1860);
  const now = await place();
  // A second at 4 m/s, less a turn at the road's edge.
  expect(Math.hypot(now.x - from.x, now.z - from.z)).toBeGreaterThan(1);
  expect(Math.hypot(now.x - from.x, now.z - from.z)).toBeLessThan(4.5);
});

test('your Parrot flies to a kart and brings its item, ready at once: no roll (M9.19)', async ({ page }) => {
  test.setTimeout(240_000);
  const to = await openStandIn(page, 7, 1);
  await to(1550);
  await expect(page.getByTestId('item-name')).toHaveText(ITEM_NAMES.parrot);
  const heard = await played(page);
  await to(1560);
  await expect(card(page)).toBeHidden();
  expect((await played(page)).parrot).toBe(heard.parrot + 1);
  expect(await fromKart(page, 'parrot', 0)).toBeLessThan(await fromKart(page, 'parrot', 1));
  await to(1612);
  expect(await fromKart(page, 'parrot', 1)).toBeLessThan(2);
  expect((await kart(page, 1)).held).toBe('coconut');
  await to(1620);
  expect((await kart(page, 1)).held).toBeNull();
  expect(await kart(page)).toMatchObject({ held: 'coconut', tookAt: 1616, readyAt: 1616 });
  await expect(rolling(page)).toHaveCount(0);
  await expect(page.getByTestId('item-name')).toHaveText(ITEM_NAMES.coconut);
  await expect(page.getByTestId('item-key')).toHaveText('E');
  // Its first time: what it does is said.
  await expect(page.getByTestId('item-hint')).toHaveText(ITEM_HINTS.coconut);
  expect(await played(page)).toMatchObject({ parrot: heard.parrot + 2, box: heard.box, tick: heard.tick, land: heard.land });
});

test('another kart’s Parrot takes the item off your card (M9.19)', async ({ page }) => {
  test.setTimeout(240_000);
  const to = await openStandIn(page, 1, 5);
  await to(2355);
  await expect(page.getByTestId('item-name')).toHaveText(ITEM_NAMES.wave);
  // About to take it: over your kart as it is drawn.
  expect(await fromKart(page, 'parrot', 0)).toBeLessThan(2);
  const heard = (await played(page)).parrot;
  await to(2360);
  expect(await kart(page)).toMatchObject({ held: null, robbedAt: 2356 });
  expect((await kart(page, 2)).held).toBe('wave');
  await expect(page.getByTestId('item-name')).toBeHidden();
  expect((await played(page)).parrot).toBe(heard + 1);
});

test('your Big Wave rolls ahead over the whole road and goes on past a kart it hits (M9.19)', async ({ page }) => {
  test.setTimeout(240_000);
  const to = await openStandIn(page, 42, 1);
  await to(1340);
  await expect(page.getByTestId('item-name')).toHaveText(ITEM_NAMES.wave);
  const heard = (await played(page)).wave;
  await to(1350);
  await expect(card(page)).toBeHidden();
  expect((await played(page)).wave).toBe(heard + 1);
  const wave = async () => (await racing(page)).items!.shown!.things.find((thing) => thing.kind === 'wave');
  expect((await wave())!.half).toBeGreaterThan(5);
  // Your own is not warned of.
  await expect(page.getByTestId('item-alert')).toBeHidden();
  await to(1440);
  expect((await kart(page, 6)).hitAt).toBe(1433);
  expect(await wave()).toBeDefined();
});

test('a wave coming is warned of on the card and heard, then hits (M9.19)', async ({ page }) => {
  test.setTimeout(240_000);
  const to = await openStandIn(page, 1, 9);
  await to(1910);
  await expect(page.getByTestId('item-alert')).toBeHidden();
  const heard = await played(page);
  await to(1930);
  await expect(page.getByTestId('item-alert')).toHaveText('Wave behind you!');
  expect((await played(page)).wave).toBe(heard.wave + 1);
  // Said once, however long it comes (it hits a kart near you at step 2006, and breaks: another sound of it).
  await to(2000);
  await expect(page.getByTestId('item-alert')).toHaveText('Wave behind you!');
  expect((await played(page)).wave).toBe(heard.wave + 1);
  await to(2025);
  await expect(page.getByTestId('item-alert')).toHaveText('Hit!');
  expect((await kart(page)).hitAt).toBe(2016);
});

/** Seed 42, items from seed 1: a step at which each of the ten is in use, and one with karts hit. */
const ALL_TEN = [842, 1349, 1408, 1440, 1566, 1702, 2054, 2072, 2616, 2817, 3969];

test('builds no shader once the race is drawn, through boxes, all ten items and hits; and the quality changed mid-race keeps the items', async ({ page }) => {
  test.setTimeout(300_000);
  await open(page, standIn(42, 1));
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
  let at = 0;
  for (const step of ALL_TEN) {
    // Drawn on the way too, not only there.
    while (at < step) {
      const next = Math.min(step, at + 150);
      await run(page, next - at);
      at = next;
      expect((await drawn(page)).programs, `shaders built by step ${at}`).toBe(atStart);
    }
    await look();
  }
  expect([...seen].sort()).toEqual([...ITEM_KINDS, 'hit'].sort());

  // The view is another at the other quality: the same items in it, and the race as it was.
  const before = { items: (await drawn(page)).items.shown, hash: await page.evaluate(() => window.seedCircuit.drive!.hash()), hidden: await card(page).isHidden() };
  expect(before.items).toBeGreaterThan(10);
  await page.keyboard.press('q');
  await expect(body(page)).toHaveAttribute('data-world-quality', 'low');
  await frames(page, 2);
  expect({ items: (await drawn(page)).items.shown, hash: await page.evaluate(() => window.seedCircuit.drive!.hash()), hidden: await card(page).isHidden() }).toEqual(before);
});

test('a tunnel, and the items in it, are as dark after the quality is changed as on a page opened at it (M9.19)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'one browser is enough for how bright a picture is');
  test.setTimeout(240_000);
  /** Seed 11's longest tunnel with a row of boxes in it (`look=items`), at Low: the picture's mean colour. */
  const mean = async (opened: 'low' | 'high'): Promise<number[]> => {
    await page.goto(`/?seed=11&still=1&dev=1&look=items&view=tunnel&quality=${opened}`);
    await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 60_000 });
    await expect(body(page)).toHaveAttribute('data-item-models', 'ready', { timeout: 60_000 });
    await expect(body(page)).toHaveAttribute('data-effects', 'ready', { timeout: 60_000 });
    if (opened === 'high') await page.keyboard.press('q');
    await expect(body(page)).toHaveAttribute('data-world-quality', 'low');
    await page.evaluate(() => window.seedCircuit.drive!.run(0));
    return (await page.evaluate(() => window.seedCircuit.view!.pixelCounts())).mean;
  };
  const opened = await mean('low');
  const changed = await mean('high');
  changed.forEach((value, k) => expect(Math.abs(value - opened[k]!), `colour ${k}: ${changed.join(' ')} against ${opened.join(' ')}`).toBeLessThan(1));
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

/**
 * Moments of races a stand-in drives for you, worked out in Node: the race's items' seed, the step, and what the card then
 * says; `''` while an item rolls, null for no card. A roll, a landing, each new item in use and from a kart it catches, a
 * robbery both ways, a gull and a wave coming, and hits.
 */
const MOMENTS: { seed: number; itemSeed: number; shots: [step: number, name: string, says: string | null][] }[] = [
  { seed: 7, itemSeed: 4, shots: [[737, 'row', null], [800, 'roll', ''], [850, 'roll-later', ''], [900, 'landed', 'Conch'], [1000, 'conch', null]] },
  { seed: 7, itemSeed: 1, shots: [[1564, 'parrot-away', null], [1612, 'parrot-there', null], [1622, 'parrot-brought', 'Coconut']] },
  { seed: 7, itemSeed: 2, shots: [[1803, 'crab', null]] },
  { seed: 1, itemSeed: 9, shots: [[1960, 'wave-behind', 'Wave behind you!'], [2025, 'wave-hit', 'Hit!'], [3570, 'crab-ahead', null], [3586, 'crab-hit', 'Hit!']] },
  { seed: 1, itemSeed: 3, shots: [[842, 'conch-caught', 'Hit!'], [4325, 'crab-ahead', null]] },
  { seed: 1, itemSeed: 5, shots: [[1810, 'gale', 'Gale'], [2340, 'parrot-coming', 'Big Wave'], [2353, 'parrot-over-you', 'Big Wave']] },
  { seed: 42, itemSeed: 1, shots: [[960, 'roll', ''], [1356, 'wave', null], [2072, 'gust', 'Gust']] },
  { seed: 42, itemSeed: 2, shots: [[1741, 'gull', 'Gull behind you!'], [1755, 'hit', 'Hit!'], [2230, 'held', 'Gale']] },
  { seed: 2024, itemSeed: 5, shots: [[2300, 'roll', ''], [2510, 'parrot-away', null], [3140, 'held', 'Big Wave'], [3450, 'wave', null]] },
  { seed: 2024, itemSeed: 4, shots: [[3074, 'gull', 'Gull behind you!'], [3090, 'hit', 'Hit!']] },
];

test.describe('pictures of a race with items (M9.9, M9.19)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Screenshots are taken in Chromium only');
  for (const { seed, itemSeed, shots } of MOMENTS) {
    test(`the card and the road on seed ${seed}, items from seed ${itemSeed}`, async ({ page }) => {
      test.setTimeout(240_000);
      await open(page, standIn(seed, itemSeed));
      await expect(body(page)).toHaveAttribute('data-item-models', 'ready', { timeout: 60_000 });
      await expect(body(page)).toHaveAttribute('data-effects', 'ready', { timeout: 60_000 });
      let at = 0;
      for (const [step, name, says] of shots) {
        await run(page, step - at);
        at = step;
        if (says === null) await expect(card(page)).toBeHidden();
        else if (says === '') await expect(rolling(page)).toBeVisible();
        else await expect(card(page)).toContainText(says);
        await page.screenshot({ path: `test-results/screens/race-items-${String(seed).padStart(5, '0')}-${itemSeed}-${name}.png` });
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
