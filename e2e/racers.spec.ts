import { expect, test, type Page } from '@playwright/test';
import { formatRaceTime } from '../src/app/raceCard';
import { RACER_NAMES } from '../src/app/racersCard';
import { config } from '../src/config';
import { generateWorld } from '../src/gen';
import { loadRapier } from '../src/sim/physics/rapier';
import { gridPoses } from '../src/sim/grid';
import { NEUTRAL_INPUT } from '../src/sim/input';
import { createRacing } from '../src/sim/racers';
import { standInRace, type StandInRace } from '../src/testing/racingRuns';
import { openRaceCard } from './menus';

/**
 * A race against the computer racers on the page (M7.5b): from the Single player card with the racers chosen there,
 * Restart keeping your place and the racers, the racers and skill kept after a reload, a whole race of 8 driven by
 * inputs recorded in Node (a racer standing in for you there) giving Node's race to the bit and its 8 places on the
 * results, and the loop's step cap holding with 8 karts when a frame comes late (a tab hidden mid-race).
 */
const SPS = config.sim.stepsPerSecond;
const FINISHED_FOR = config.sim.race.finishedFor * SPS;
const body = (page: Page) => page.locator('body');
const choices = (page: Page) => page.getByTestId('menu-choice');
const racing = (page: Page) => page.evaluate(() => window.seedCircuit.drive!.racing());

async function open(page: Page, query: string, screen: string): Promise<void> {
  await page.goto(`/?${query}`);
  await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
  await expect(body(page)).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
  await expect(body(page)).toHaveAttribute('data-screen', screen);
}

/** Packed inputs fed to the page's race 600 at a time, as a ghost's are. */
async function feed(page: Page, inputs: readonly number[]): Promise<void> {
  for (let from = 0; from < inputs.length; from += 600) {
    await page.evaluate((list) => window.seedCircuit.drive!.replay(list), inputs.slice(from, from + 600));
  }
}

test('races from the Race card with the racers chosen there, and Restart keeps your place and the racers', async ({ page }) => {
  test.setTimeout(150_000);
  await open(page, 'seed=7&still=1&bot=off', 'title');
  await openRaceCard(page);
  // Up from Start to Racers, four fewer: 3 racers, 4 karts. Down to Start, and Enter.
  for (let k = 0; k < 3; k++) await page.keyboard.press('ArrowUp');
  for (let k = 0; k < 4; k++) await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('setting-value').first()).toHaveText('3');
  for (let k = 0; k < 3; k++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(body(page)).toHaveAttribute('data-screen', 'race');
  const first = (await racing(page))!;
  expect(first.states).toHaveLength(4);
  expect(first.setup).toMatchObject({ racers: 3, skill: 'normal', items: true });
  expect(first.setup.yourSlot).toBeGreaterThanOrEqual(0);
  expect(first.setup.yourSlot).toBeLessThan(4);
  expect(first.names).toEqual(['You', ...RACER_NAMES.slice(0, 3)]);
  // Your place on the race card, among the 4; no ghost.
  await expect(page.getByTestId('race-place')).toHaveText(/^\d(st|nd|rd|th) \/ 4$/);
  await expect(page.getByTestId('race-ghost-row')).toBeHidden();

  // Driven a while, then Restart from the pause: the same place, the same racers, the countdown again.
  await page.evaluate(() => window.seedCircuit.drive!.run(600, { throttle: 1 }));
  await page.keyboard.press('Escape');
  await choices(page).filter({ hasText: 'Restart' }).click();
  await expect(body(page)).toHaveAttribute('data-screen', 'race');
  const again = (await racing(page))!;
  expect(again.setup).toEqual(first.setup);
  expect(again.states).toHaveLength(4);
  expect(again.states[0]!.step).toBe(0);
  expect(again.states[0]!.position).toEqual(first.states[0]!.position);
  expect(again.states.map((s) => s.position)).toEqual(first.states.map((s) => s.position));
});

test('keeps the racers, their skill and the items after a reload', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 'seed=7&still=1&bot=off', 'title');
  await openRaceCard(page);
  for (let k = 0; k < 3; k++) await page.keyboard.press('ArrowUp');
  for (let k = 0; k < 5; k++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('setting-value')).toHaveText(['2', 'Easy', 'Off']);
  await page.reload();
  await expect(body(page)).toHaveAttribute('data-screen', 'title', { timeout: 45_000 });
  expect(await page.evaluate(() => window.seedCircuit.view!.settings.now())).toMatchObject({ racers: 2, skill: 'easy', items: false });
  await openRaceCard(page);
  await expect(page.getByTestId('setting-value')).toHaveText(['2', 'Easy', 'Off']);
});

let race7: StandInRace | null = null;

test('a whole race of 8 at Hard from grid place 4, driven by inputs recorded in Node, ends as Node’s with 8 places, and Race again keeps the grid', async ({ page, browserName }) => {
  test.setTimeout(420_000);
  const setup = { racers: 7, skill: 'hard' as const, yourSlot: 3, standIn: true };
  const world = generateWorld(7, config);
  race7 ??= standInRace(await loadRapier(), world, config, setup);
  expect(race7.totals.every((total) => total !== null), 'every kart finished in Node').toBe(true);

  await open(page, 'seed=7&still=1&bot=off&mode=racers&racers=7&skill=hard&grid=4&items=0', 'race');
  const start = (await racing(page))!;
  expect(start.setup).toEqual({ racers: 7, skill: 'hard', yourSlot: 3, items: false });
  const grid = gridPoses(world, config, 8);
  // Your kart in the fourth slot (the second row's middle), at rest on the grid.
  expect(Math.hypot(start.states[0]!.position.x - grid[3]!.position.x, start.states[0]!.position.z - grid[3]!.position.z)).toBeLessThan(0.05);
  await expect(page.getByTestId('race-place')).toHaveText('4th / 8');
  if (browserName === 'chromium') await page.screenshot({ path: 'test-results/screens/racers-00007-grid.png' });

  await feed(page, race7.inputs);
  expect(await page.evaluate(() => window.seedCircuit.drive!.hash())).toBe(race7.hash);
  // "Finished" for its two seconds (here every racer is in before they are up), then the results: the whole race, eight
  // rows in Node's order, with Node's times.
  await page.evaluate((steps) => window.seedCircuit.drive!.run(steps), FINISHED_FOR + 1);
  await expect(body(page)).toHaveAttribute('data-screen', 'results');
  const ended = (await racing(page))!;
  expect(ended.places).toEqual(race7.places);
  const order = race7.places.map((_, k) => k).sort((a, b) => race7!.places[a]! - race7!.places[b]!);
  const rows = page.getByTestId('results-row');
  await expect(rows).toHaveCount(8);
  await expect(rows.locator('.world-results-name')).toHaveText(order.map((k) => (k === 0 ? 'You' : RACER_NAMES[k - 1]!)));
  await expect(rows.locator('.world-results-time')).toHaveText(order.map((k) => formatRaceTime(race7!.totals[k]!, SPS)));
  if (browserName === 'chromium') await page.screenshot({ path: 'test-results/screens/racers-00007-results.png' });

  // Race again: the same 8 karts, you in the same slot.
  await choices(page).filter({ hasText: 'Race again' }).click();
  await expect(body(page)).toHaveAttribute('data-screen', 'race');
  const again = (await racing(page))!;
  expect(again.setup).toEqual(start.setup);
  expect(again.states.map((s) => s.position)).toEqual(start.states.map((s) => s.position));
});

test('drives your kart by a racer of the skill standin= asks for (M7.6, for npm run perf), as Node does', async ({ page }) => {
  test.setTimeout(120_000);
  const setup = { racers: 7, skill: 'easy' as const, yourSlot: 0, standIn: 'hard' as const };
  await open(page, 'seed=7&still=1&bot=off&mode=racers&racers=7&skill=easy&grid=1&standin=hard&items=0', 'race');
  expect((await racing(page))!.setup).toEqual({ ...setup, items: false });
  // Through the countdown and 10 s of racing with nothing pressed on the page: the stand-in drives your kart.
  const steps = (config.sim.race.countdown + 10) * SPS;
  await page.evaluate((count) => window.seedCircuit.drive!.run(count), steps);
  const node = createRacing(await loadRapier(), generateWorld(7, config), config, setup);
  for (let step = 0; step < steps; step++) node.step(NEUTRAL_INPUT);
  const hash = node.hash();
  node.free();
  expect(await page.evaluate(() => window.seedCircuit.drive!.hash())).toBe(hash);
  expect((await racing(page))!.states[0]!.speed).toBeGreaterThan(10);
});

test('has every shader the drift’s effects need built before go, so none is built mid-race at the first slide (M7.6)', async ({ page }) => {
  test.setTimeout(120_000);
  // Seed 7's pack of 8, Hard, slides together about 5 s after go (npm run perf's turn one); held still, stepped by hand.
  await open(page, 'seed=7&still=1&bot=off&mode=racers&racers=7&skill=hard&grid=8&standin=hard', 'race');
  const frames = (count: number) =>
    page.evaluate(async (n) => {
      for (let k = 0; k < n; k++) await new Promise<void>((done) => requestAnimationFrame(() => done()));
    }, count);
  await frames(3);
  const programs = () => page.evaluate(() => window.seedCircuit.view!.stats().programs);
  const atGo = await programs();
  let slid = 0;
  // Into the slides, through their sparks, and out into the boosts and speed lines; a few frames drawn at each.
  for (const seconds of [8.4, 9, 9.8, 10.6, 11.5, 13]) {
    const step = (await racing(page))!.states[0]!.step;
    await page.evaluate((count) => window.seedCircuit.drive!.run(count), Math.round(seconds * SPS) - step);
    await frames(3);
    slid = Math.max(slid, (await racing(page))!.states.filter((state) => state.drift.phase === 'slide').length);
    expect(await programs(), `shaders built by ${seconds} s`).toBe(atGo);
  }
  expect(slid).toBeGreaterThanOrEqual(4);
});

test('holds the loop to its step cap with 8 karts when a frame comes late, as in a tab hidden mid-race', async ({ page }) => {
  test.setTimeout(120_000);
  // Not held still: the page's own loop takes the steps. A second into the race at once; the frame after takes none.
  await open(page, 'seed=7&bot=off&mode=racers&racers=7&skill=normal&grid=1', 'race');
  await page.evaluate((steps) => window.seedCircuit.drive!.run(steps, { throttle: 1 }), (config.sim.race.countdown + 1) * SPS);
  const taken = await page.evaluate(async () => {
    await new Promise<void>((done) => requestAnimationFrame(() => done()));
    const before = window.seedCircuit.drive!.state()!.step;
    // Two seconds with the page busy: the next frame comes two seconds late.
    const from = performance.now();
    while (performance.now() - from < 2000) {
      // busy
    }
    await new Promise<void>((done) => requestAnimationFrame(() => done()));
    return window.seedCircuit.drive!.state()!.step - before;
  });
  expect(taken).toBeGreaterThan(0);
  expect(taken).toBeLessThanOrEqual(config.sim.maxStepsPerFrame);
  // And the race goes on afterwards, every kart still in it.
  const later = (await racing(page))!;
  expect(later.states).toHaveLength(8);
  await expect.poll(async () => (await racing(page))!.states[1]!.step, { timeout: 30_000 }).toBeGreaterThan(later.states[1]!.step + 60);
});
