import { expect, test, type Page } from '@playwright/test';
import { config } from '../src/config';
import { generateWorld } from '../src/gen';
import type { KartRecord } from '../src/net/types';
import { createFrameMeter } from '../src/render/frameMeter';
import { NEUTRAL_INPUT } from '../src/sim/input';
import { loadRapier } from '../src/sim/physics/rapier';
import { createRacing, type RacingSetup } from '../src/sim/racers';
import { recordRace, type RecordedKart } from '../src/testing/perfRoom';
import { slideTo } from './drifting';

declare const process: { env: Record<string, string | undefined> };

/**
 * Frame times on a real graphics card. Not part of `npm run e2e`: run it with `npm run perf`,
 * which opens a real browser window (headless browsers draw in software) with the frame limit off.
 * Leave the window in front while it runs, with the laptop plugged in and little else open.
 *
 * Options: `$env:SEEDS = "7,8"` for other seeds; `$env:PARTS = "0"` to skip the runs with parts switched off;
 * `$env:EXTRA = "shadows=off"` to add an address option to every run. The race of 8 alone (M7.6, about 8 minutes):
 * `npm run perf -- -g "race of 8"`. The online race alone (M8.9, about 10 minutes): `npm run perf -- -g "online race"`.
 */
const seeds = process.env.SEEDS ? process.env.SEEDS.split(',').map(Number) : [1, 7, 8, 20, 2024];
const withParts = process.env.PARTS !== '0';
const extra = process.env.EXTRA ? `&${process.env.EXTRA}` : '';

/** The views measured: flying the lap, circling the island from above, and the close view of the lap's highest point; and driving (10b). */
const views: Record<string, string> = { fly: 'cam=fly&lap=0', circle: 'cam=orbit', summit: 'look=summit' };

/** Parts of the picture switched off in turn on the flying view, to see what each costs. */
const parts: Record<string, string> = {
  'no grass': 'grass=off',
  'no scenery': 'decor=off',
  'no sea surface': 'water=off',
  'none of the three': 'grass=off&decor=off&water=off',
};

interface Row {
  screen: string;
  seed: number;
  view: string;
  options: string;
  median: number;
  p95: number;
  worst: number;
  slow: number;
  triangles: number;
  calls: number;
}
const rows: Row[] = [];
let card = '';

/**
 * The drift's effects in the driving view (6h-5): a slide held at tier 3, with the bloom, without it, and with no
 * effects at all (M6.5e, `effects=off`). The difference between the first two is what the bloom costs (it draws
 * nothing while no effect is shown); between the first and the last, what all the effects cost.
 */
const drift: Record<string, string> = { bloom: 'still=1', 'no bloom': 'still=1&bloom=0', 'no effects': 'still=1&effects=off' };

/**
 * Brings the car into a tier 3 slide and keeps it there (`still=1` holds it). A held picture is drawn only when
 * something changes, so the clock is set every frame: every frame is then drawn, with the sparks on it.
 */
async function holdSlide(page: Page): Promise<void> {
  await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
  expect(await slideTo(page, 3), 'a slide reaching tier 3').toBe(true);
  await page.evaluate(() => {
    const again = (): void => {
      window.seedCircuit.view!.setClock(0);
      requestAnimationFrame(again);
    };
    requestAnimationFrame(again);
  });
}

/**
 * The driving view (10b): the chase camera behind the car, with W held from the start line so the car drives off and
 * the camera follows it for the whole measurement, as a player sees the island.
 */
async function holdThrottle(page: Page): Promise<void> {
  await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1000);
  const speed = await page.evaluate(() => window.seedCircuit.drive!.state()!.speed);
  expect(speed, 'the car drives off with W held').toBeGreaterThan(3);
}

/** A frame of a race as the page drew it (M7.6): how long it took, the step after it, the screen, and what was drawn. */
interface RaceFrame {
  ms: number;
  step: number;
  screen: string;
  /** Karts sliding, read every sixth frame (reading every kart's state costs a little). */
  sliding: number;
  triangles: number;
  calls: number;
}

const SPS = config.sim.stepsPerSecond;
const COUNTDOWN = config.sim.race.countdown * SPS;
/** How long the race of 8 is timed after "go", in seconds: past the pack's first slides on seeds 1, 7 and 8 (13.5, 5 and 10 s). */
const RACE_TIMED = 25;
const QUALITIES = { High: 'high', Low: 'low' } as const;
/** The races are timed with items (M9.11), dealt from one seed so every run draws the same: Items is on unless a player turns it off. */
const ITEMS_SEED = 7;
const WITH_ITEMS = `items=1&itemseed=${ITEMS_SEED}`;

/**
 * Times every frame the page draws until `stop` says so, from the page's own frames (`requestAnimationFrame`): with
 * `sync=1` the time between two is what a frame cost, the steps taken in it included. Gives up after 90 s.
 */
async function timeFrames(page: Page, until: { step: number } | 'run-on over'): Promise<RaceFrame[]> {
  return page.evaluate(
    (until) =>
      new Promise<RaceFrame[]>((done) => {
        const frames: RaceFrame[] = [];
        const from = performance.now();
        let before = -1;
        let n = 0;
        let sliding = 0;
        let triangles = 0;
        let calls = 0;
        let over = false;
        const tick = (now: number): void => {
          const drive = window.seedCircuit.drive!;
          const screen = document.body.dataset.screen ?? '';
          const step = drive.state()?.step ?? 0;
          if (n % 6 === 0) {
            const racing = drive.racing();
            sliding = racing ? racing.states.filter((state) => state.drift.phase === 'slide').length : 0;
            over = screen === 'results' && !!racing?.over;
            ({ triangles, calls } = window.seedCircuit.view!.stats());
          }
          n++;
          if (before >= 0) frames.push({ ms: now - before, step, screen, sliding, triangles, calls });
          before = now;
          const stop = until === 'run-on over' ? over : step >= until.step;
          if (stop || now - from > 90_000) done(frames);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    until,
  );
}

/** Opens a race against the racers and checks it is drawn on a graphics card. */
async function openRace(page: Page, seed: number, query: string): Promise<string> {
  await page.goto(`/?seed=${seed}&time=13:00&sync=1&bot=off&mode=racers&racers=7&${WITH_ITEMS}&${query}${extra}`);
  await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
  await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
  card = await page.evaluate(() => window.seedCircuit.view!.graphics());
  expect(card, 'this browser is drawing in software, not on a graphics card').not.toMatch(/swiftshader|llvmpipe|software|basic render/i);
  return page.evaluate(() => {
    const canvas = document.querySelector('canvas')!;
    return `${canvas.width} by ${canvas.height}`;
  });
}

/** A row from some of a race's frames, summed up as the page's frame meter sums them. */
function raceRow(screen: string, seed: number, view: string, options: string, frames: readonly RaceFrame[]): Row {
  expect(frames.length, `${view}: frames timed`).toBeGreaterThan(30);
  const meter = createFrameMeter(frames.length, config.render.frames.target);
  for (const frame of frames) meter.add(frame.ms);
  const stats = meter.stats();
  return {
    screen,
    seed,
    view,
    options: `${options}, ${stats.count} frames`,
    median: stats.median,
    p95: stats.p95,
    worst: stats.worst,
    slow: stats.slow,
    triangles: Math.max(...frames.map((frame) => frame.triangles)),
    calls: Math.max(...frames.map((frame) => frame.calls)),
  };
}

/**
 * A race of 8 (M7.6): 7 racers at Hard, your kart driven by a Hard racer (`standin=hard`) from the back of the grid, so
 * the chase camera follows it in the pack. Every frame timed from "go" for `RACE_TIMED` seconds; and on its own the
 * turn-one crowd, from a second before the first kart slides to 4 s after, when the pack slides through together and
 * the smoke is thickest.
 */
async function raceOf8(page: Page, seed: number, quality: string, level: string): Promise<void> {
  const screen = await openRace(page, seed, `skill=hard&grid=8&standin=hard&quality=${level}`);
  const frames = (await timeFrames(page, { step: COUNTDOWN + RACE_TIMED * SPS })).filter((frame) => frame.step > COUNTDOWN);
  rows.push(raceRow(screen, seed, 'race of 8', `${quality}, ${RACE_TIMED} s from go`, frames));
  const first = frames.find((frame) => frame.sliding > 0);
  expect(first, `a kart slides in the first ${RACE_TIMED} s`).toBeDefined();
  const turn = frames.filter((frame) => frame.step >= first!.step - SPS && frame.step <= first!.step + 4 * SPS);
  const most = Math.max(...turn.map((frame) => frame.sliding));
  rows.push(raceRow(screen, seed, 'turn one', `${quality}, up to ${most} sliding, ${((first!.step - COUNTDOWN) / SPS).toFixed(1)} s from go`, turn));
}

/** Where your kart finishes in the run-on's race, a step from the start: worked out in Node once a seed. */
const finishes = new Map<number, number>();
const RUN_ON: RacingSetup = { racers: 7, skill: 'easy', yourSlot: 0, standIn: 'hard', items: { seed: ITEMS_SEED } };

/**
 * The race running on behind the results card (M7.5b, at up to `racers.results.speed` times real time, its steps in a
 * frame held to `racers.results.budget` since M7.6): 7 Easy racers and your kart driven by a Hard racer from the front
 * (`standin=hard`), so the racers finish well after you (37 to 39 s of race on seeds 1, 7 and 8 before items). Jumped
 * to a second before your finish, then every frame timed from the results card until the race stops running on, and
 * how long that took. The camera circles the track behind the card.
 */
async function runOn(page: Page, seed: number, quality: string, level: string): Promise<void> {
  if (!finishes.has(seed)) {
    const racing = createRacing(await loadRapier(), generateWorld(seed, config), config, RUN_ON);
    let step = 0;
    while (racing.field.states()[0]!.race!.phase !== 'finished' && step < 600 * SPS) {
      racing.step(NEUTRAL_INPUT);
      step++;
    }
    racing.free();
    finishes.set(seed, step);
  }
  const screen = await openRace(page, seed, `skill=easy&grid=1&standin=hard&quality=${level}`);
  await page.evaluate((target) => {
    const drive = window.seedCircuit.drive!;
    drive.run(Math.max(0, target - drive.state()!.step));
  }, finishes.get(seed)! - SPS);
  const frames = (await timeFrames(page, 'run-on over')).filter((frame) => frame.screen === 'results');
  const steps = frames.length > 0 ? frames.at(-1)!.step - frames[0]!.step : 0;
  const took = frames.reduce((sum, frame) => sum + frame.ms, 0) / 1000;
  rows.push(raceRow(screen, seed, 'run-on', `${quality}, ${(steps / SPS).toFixed(1)} s of race in ${took.toFixed(1)} s`, frames));
}

/** How long the online race is timed after "go" (s), and its later spell, past the pack's start (s from go). */
const ONLINE_TIMED = 55;
const ONLINE_LATER = [40, 55] as const;
/** Each seed's race the friends' karts come from (`recordRace`, the same in Node as in the page), worked out once. */
const recorded = new Map<number, RecordedKart[]>();
const SEND = config.online.sendEvery;

/**
 * An online race (M8.9), with no game server: the room played in the page (`fakeroom=1`, `src/testing/perfRoom.ts`),
 * seven friends' karts arriving as kart records through the fake relay, 60 ms ± 20 ms late, from M7.6's race of 8
 * recorded in the page; the page's own kart driven by a Hard racer (`standin=hard`) from the back of the grid, so the
 * chase camera follows it in the pack. The page does an online race's work every frame: the session stepped on the
 * shared clock, the friends' karts smoothed and drawn with their name tags, the places. Every frame timed from "go" for
 * `ONLINE_TIMED` seconds: the first `RACE_TIMED` as M7.6's race, turn one (from a second before a friend's kart first
 * slides to 4 s after, read from the recorded race), and a later spell (`ONLINE_LATER`), with how many friends' karts
 * were within 50 m of yours in the recorded race. The race has items (M9.11), more of them than its boxes would give, so
 * that there is something of every kind to draw (`EXTRA_EVERY`, `perfRoom.ts`).
 */
async function onlineRace(page: Page, seed: number, quality: string, level: string): Promise<void> {
  if (!recorded.has(seed)) recorded.set(seed, recordRace(await loadRapier(), generateWorld(seed, config), config, ONLINE_TIMED, true));
  const karts = recorded.get(seed)!;
  await page.goto(`/?seed=${seed}&time=13:00&sync=1&bot=off&dev=1&room=PERF&name=You&fakeroom=1&standin=hard&items=1&quality=${level}${extra}`);
  const body = page.locator('body');
  await expect(body).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
  // The race recorded in the page and the room started: "go" is about 4 s off.
  await expect(body).toHaveAttribute('data-online-race', 'racing', { timeout: 60_000 });
  await expect(body).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
  card = await page.evaluate(() => window.seedCircuit.view!.graphics());
  expect(card, 'this browser is drawing in software, not on a graphics card').not.toMatch(/swiftshader|llvmpipe|software|basic render/i);
  const screen = await page.evaluate(() => {
    const canvas = document.querySelector('canvas')!;
    return `${canvas.width} by ${canvas.height}`;
  });
  const frames = (await timeFrames(page, { step: COUNTDOWN + ONLINE_TIMED * SPS })).filter((frame) => frame.step > COUNTDOWN);
  const race = await page.evaluate(() => window.seedCircuit.view!.online.race());
  expect(race?.drawn.length, 'the seven friends drawn').toBe(7);
  // The recorded race at a step: the friends' karts sliding, and within 50 m of yours (kart 0, driven in the page).
  const at = (step: number): KartRecord[] => karts.map((kart) => kart.records[Math.max(0, Math.floor(step / SEND) - 1)]!);
  const sliding = (step: number): number => at(step).filter((record, k) => k > 0 && record.drift.phase === 'slide').length;
  const near = (step: number): number => {
    const records = at(step);
    const you = records[0]!.position;
    return records.filter((record, k) => k > 0 && Math.hypot(record.position.x - you.x, record.position.z - you.z) < 50).length;
  };
  const opening = frames.filter((frame) => frame.step <= COUNTDOWN + RACE_TIMED * SPS);
  rows.push(raceRow(screen, seed, 'online race', `${quality}, ${RACE_TIMED} s from go`, opening));
  const first = opening.find((frame) => sliding(frame.step) > 0);
  expect(first, `a friend's kart slides in the first ${RACE_TIMED} s`).toBeDefined();
  const turn = frames.filter((frame) => frame.step >= first!.step - SPS && frame.step <= first!.step + 4 * SPS);
  const most = Math.max(...turn.map((frame) => sliding(frame.step)));
  rows.push(raceRow(screen, seed, 'online turn one', `${quality}, up to ${most} sliding, ${((first!.step - COUNTDOWN) / SPS).toFixed(1)} s from go`, turn));
  const later = frames.filter((frame) => frame.step > COUNTDOWN + ONLINE_LATER[0] * SPS && frame.step <= COUNTDOWN + ONLINE_LATER[1] * SPS);
  const nearby = later.map((frame) => near(frame.step));
  const spell = `${ONLINE_LATER[0]} to ${ONLINE_LATER[1]} s from go, ${Math.min(...nearby)} to ${Math.max(...nearby)} within 50 m`;
  rows.push(raceRow(screen, seed, 'online later', `${quality}, ${spell}`, later));
}

/** Opens a view, lets it settle, then times three spells of three seconds and keeps the middle one. */
async function measure(page: Page, seed: number, view: string, options: string, query: string, prepare?: (page: Page) => Promise<void>): Promise<void> {
  // sync=1: the page waits for the graphics card to finish each frame, so the time between frames is what a frame costs.
  await page.goto(`/?seed=${seed}&time=13:00&sync=1&mode=free&${query}${extra}`);
  await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
  if (prepare) await prepare(page);
  card = await page.evaluate(() => window.seedCircuit.view!.graphics());
  // A headless or software-drawn browser would give numbers that mean nothing.
  expect(card, 'this browser is drawing in software, not on a graphics card').not.toMatch(/swiftshader|llvmpipe|software|basic render/i);
  await page.waitForTimeout(1500);
  const spells: Array<Omit<Row, 'screen' | 'seed' | 'view' | 'options'>> = [];
  for (let k = 0; k < 3; k++) {
    await page.evaluate(() => window.seedCircuit.view!.resetFrames());
    await page.waitForTimeout(3000);
    spells.push(
      await page.evaluate(() => {
        const frames = window.seedCircuit.view!.frames();
        const stats = window.seedCircuit.view!.stats();
        return { median: frames.median, p95: frames.p95, worst: frames.worst, slow: frames.slow, triangles: stats.triangles, calls: stats.calls };
      }),
    );
  }
  spells.sort((a, b) => a.median - b.median);
  const size = await page.evaluate(() => {
    const canvas = document.querySelector('canvas')!;
    return `${canvas.width} by ${canvas.height}`;
  });
  expect(spells[1]!.median).toBeGreaterThan(0);
  rows.push({ screen: size, seed, view, options, ...spells[1]! });
}

test.describe.configure({ mode: 'serial' });

test.describe('at 1080p', () => {
  for (const seed of seeds) {
    for (const [view, query] of Object.entries(views)) {
      test(`seed ${seed}, ${view}`, async ({ page }) => {
        await measure(page, seed, view, 'whole', query);
      });
    }
    test(`seed ${seed}, driving`, async ({ page }) => {
      await measure(page, seed, 'drive', 'whole', 'cam=chase', holdThrottle);
    });
  }
  if (withParts) {
    for (const seed of seeds.slice(0, 3)) {
      for (const [name, query] of Object.entries(parts)) {
        test(`seed ${seed}, fly, ${name}`, async ({ page }) => {
          await measure(page, seed, 'fly', name, `${views.fly}&${query}`);
        });
      }
    }
  }
  for (const seed of seeds.slice(0, 3)) {
    for (const [name, query] of Object.entries(drift)) {
      test(`seed ${seed}, a tier 3 slide, ${name}`, async ({ page }) => {
        await measure(page, seed, 'slide', name, query, holdSlide);
      });
    }
  }
  // A race of 8 (M7.6), at High and Low: the pack and turn one, then the run-on behind the results card.
  for (const seed of seeds.slice(0, 3)) {
    for (const [quality, level] of Object.entries(QUALITIES)) {
      test(`seed ${seed}, race of 8, ${quality}`, async ({ page }) => {
        test.setTimeout(180_000);
        await raceOf8(page, seed, quality, level);
      });
      test(`seed ${seed}, race of 8, run-on, ${quality}`, async ({ page }) => {
        test.setTimeout(240_000);
        await runOn(page, seed, quality, level);
      });
    }
  }
  // An online race (M8.9), at High and Low: seven friends' karts from the network, turn one, then later on.
  for (const seed of seeds.slice(0, 3)) {
    for (const [quality, level] of Object.entries(QUALITIES)) {
      test(`seed ${seed}, online race, ${quality}`, async ({ page }) => {
        test.setTimeout(240_000);
        await onlineRace(page, seed, quality, level);
      });
    }
  }
});

test.describe('at 2880 by 1800', () => {
  // The laptop's own screen, full: 1440 by 900 CSS pixels at two pixels each.
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  for (const seed of seeds.slice(0, 3)) {
    for (const [view, query] of Object.entries(views)) {
      test(`seed ${seed}, ${view}`, async ({ page }) => {
        await measure(page, seed, view, 'whole', query);
      });
    }
    test(`seed ${seed}, driving`, async ({ page }) => {
      await measure(page, seed, 'drive', 'whole', 'cam=chase', holdThrottle);
    });
  }
});

test.afterAll(() => {
  const lines = [
    `Graphics: ${card}`,
    '| Pixels | Seed | View | Parts | Median ms | 95th ms | Worst ms | Over 16.7 ms | Triangles | Calls |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| ${row.screen} | ${row.seed} | ${row.view} | ${row.options} | ${row.median.toFixed(1)} | ${row.p95.toFixed(1)} | ${row.worst.toFixed(1)} | ${Math.round(row.slow * 100)}% | ${Math.round(row.triangles / 1000)}k | ${row.calls} |`,
    ),
  ];
  console.log(`\n${lines.join('\n')}\n`);
});
