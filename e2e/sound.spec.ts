import { expect, test, type Page } from '@playwright/test';
import { config } from '../src/config';
import { musicFor } from '../src/audio/music';
import { GROUND_KINDS } from '../src/audio/sound';
import { RESULTS_LOOP } from '../src/audio/soundFiles';
import { generateWorld } from '../src/gen';
import { loadRapier } from '../src/sim/physics/rapier';
import type { RunRecord } from '../src/sim/record';
import { botRecord } from '../src/testing/botDriver';
import { letGo, offRoad, slideTo } from './drifting';
import { isError } from './errors';

/**
 * The sound on the 3D page (M6.4b; no engine since M6.4c). Browsers allow no sound before the first key or click, so
 * nothing is built before one. What the sound is set to is read from `window.seedCircuit.sound`, not listened to.
 */

/** Opens the 3D page driving freely, the car held still, and waits until its simulation is built. */
async function openDriving(page: Page, query: string): Promise<void> {
  await page.goto(`/?${query}&mode=free&still=1`);
  await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
  await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
}

/** Watches for errors on the page. */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (isError(message)) errors.push(message.text());
  });
  return errors;
}

const status = (page: Page) => page.evaluate(() => window.seedCircuit.sound!.status());

/** The loudest of the ground's sounds now, and which it is. */
async function loudestGround(page: Page): Promise<{ kind: string; gain: number }> {
  const targets = (await status(page)).targets;
  let loudest = { kind: 'none', gain: 0 };
  for (const kind of GROUND_KINDS) {
    const gain = targets?.ground[kind].gain ?? 0;
    if (gain > loudest.gain) loudest = { kind, gain };
  }
  return loudest;
}

test.describe('sound', () => {
  test('is built only after the first key; no engine: silent driving along the road', async ({ page }) => {
    const errors = collectErrors(page);
    await openDriving(page, 'seed=42');
    // A moment for anything that would wrongly start it.
    await page.waitForTimeout(500);
    expect(await status(page)).toMatchObject({ started: false, context: 'none', files: { countdown: 'none', gravel: 'none', finish: 'none' } });
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'waiting');

    await page.keyboard.press('w');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    await expect.poll(async () => (await status(page)).context).toBe('running');
    await expect.poll(async () => (await status(page)).heard).toBe(true);
    expect((await status(page)).targets).not.toHaveProperty('engine');
    // The sound files are fetched and decoded only now, after the first key (M6.4g).
    await expect.poll(async () => (await status(page)).files).toEqual({ countdown: 'ready', gravel: 'ready', finish: 'ready' });

    await page.evaluate(() => window.seedCircuit.drive!.run(240, { throttle: 1 }));
    await expect.poll(async () => (await status(page)).targets!.master).toBe(config.sound.master);
    expect(await loudestGround(page)).toEqual({ kind: 'none', gain: 0 });
    expect((await status(page)).targets!.screech.gain).toBe(0);
    expect(errors).toEqual([]);
  });

  test('plays the gravel recording off the road onto rock, and none once stopped (M6.4g)', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await openDriving(page, 'seed=12');
    await page.keyboard.press('w');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    await expect.poll(async () => (await status(page)).files.gravel).toBe('ready');
    // Seed 12 has a way off the road onto rock near the start.
    expect(await offRoad(page, 12, ['rock']), 'a way onto rock').toContain('rock');
    await expect.poll(async () => (await loudestGround(page)).kind).toBe('rock');
    const fast = (await status(page)).targets!.ground.rock.rate;
    expect(fast).toBeGreaterThan(config.sound.ground.rock.rate[0]);
    // Coasting to a stop (held brake would reverse), the rock falls silent.
    await page.evaluate(() => window.seedCircuit.drive!.run(900, {}));
    await expect.poll(async () => (await loudestGround(page)).gain).toBe(0);
    expect(errors).toEqual([]);
  });

  test('is silent off the road on grass (Tane, M6.4f: only rock and snow have a sound)', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await openDriving(page, 'seed=42');
    await page.keyboard.press('w');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    // Seed 42's way off the road is onto grass.
    expect(await offRoad(page, 42), 'a way off the road').toContain('grass');
    await expect.poll(async () => (await status(page)).heard).toBe(true);
    await page.waitForTimeout(300);
    expect(await loudestGround(page)).toEqual({ kind: 'none', gain: 0 });
    expect(errors).toEqual([]);
  });

  test('starts on a click as well as a key', async ({ page }) => {
    const errors = collectErrors(page);
    await openDriving(page, 'seed=42');
    expect((await status(page)).started).toBe(false);
    await page.mouse.click(640, 360);
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    expect(errors).toEqual([]);
  });

  test('screeches in a slide and whooshes when its boost starts', async ({ page }) => {
    const errors = collectErrors(page);
    await openDriving(page, 'seed=7');
    await page.keyboard.press('w');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    expect(await slideTo(page, 1, 7)).toBe(true);
    await expect.poll(async () => (await status(page)).targets!.screech.gain).toBeGreaterThan(0);
    const before = (await status(page)).whooshes;
    await letGo(page);
    await expect.poll(async () => (await status(page)).whooshes).toBe(before + 1);
    await expect.poll(async () => (await status(page)).targets!.screech.gain).toBe(0);
    expect(errors).toEqual([]);
  });

  test('M mutes everything and M again brings it back', async ({ page }) => {
    const errors = collectErrors(page);
    await openDriving(page, 'seed=42');
    await page.keyboard.press('w');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    await expect(page.getByTestId('world-hint')).toContainText('M mutes');
    await page.keyboard.press('m');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'muted');
    await expect.poll(async () => (await status(page)).targets!.master).toBe(0);
    await page.keyboard.press('m');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    await expect.poll(async () => (await status(page)).targets!.master).toBe(config.sound.master);
    expect(errors).toEqual([]);
  });

  test('falls silent while paused, and plays again on resuming', async ({ page }) => {
    const errors = collectErrors(page);
    await openDriving(page, 'seed=42');
    await page.keyboard.press('w');
    await expect.poll(async () => (await status(page)).heard).toBe(true);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await status(page)).heard).toBe(false);
    expect(await loudestGround(page)).toEqual({ kind: 'none', gain: 0 });
    expect((await status(page)).targets!.screech.gain).toBe(0);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await status(page)).heard).toBe(true);
    expect(errors).toEqual([]);
  });

  test('is silent behind the title card', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/?seed=42&still=1');
    await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    await expect.poll(async () => (await status(page)).heard).toBe(false);
    expect(await loudestGround(page)).toEqual({ kind: 'none', gain: 0 });
    expect(errors).toEqual([]);
  });
});

/**
 * The race's and the menus' cues (M6.4e): counted as they are played, from `seedCircuit.sound.status().cues`. The race
 * is the bot's race of seed 7, worked out in Node and fed in through `drive.replay` as if the player had driven it.
 */
test.describe('cues', () => {
  test.setTimeout(240_000);
  const SPS = config.sim.stepsPerSecond;
  let race: RunRecord;
  test.beforeAll(async () => {
    race = botRecord(await loadRapier(), generateWorld(7, config), config)!;
  });
  const cues = async (page: Page) => (await status(page)).cues;

  test('plays the countdown file once, from where the countdown has got to (M6.4g)', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/?seed=7&still=1&mode=race&bot=off');
    await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
    await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
    await page.mouse.click(640, 360);
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    // Held still, the countdown waits on its first light until it is stepped. The click came after that light, so the
    // file is played from where the countdown had got to, once its file is ready.
    await expect.poll(async () => (await status(page)).played.countdown).toBe(1);
    for (let second = 0; second < 4; second++) await page.evaluate((steps) => window.seedCircuit.drive!.run(steps), SPS);
    await page.waitForTimeout(200);
    expect((await status(page)).played.countdown).toBe(1);
    expect(await cues(page)).toEqual({ lap: 0 });
    expect(errors).toEqual([]);
  });

  test('lowers the music while the countdown file plays, and raises it once the file has played out (M6.4i)', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/?seed=7&still=1&mode=race&bot=off');
    await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
    await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
    await page.mouse.click(640, 360);
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    const lowered = config.sound.music * config.sound.countdownMusic;
    await expect.poll(async () => (await status(page)).music.track).toBe(musicFor(7).path);
    expect((await status(page)).music.level).toBeCloseTo(lowered, 9);
    // Past "go", but the file still ringing: still lowered.
    await page.evaluate((steps) => window.seedCircuit.drive!.run(steps), config.sim.race.countdown * SPS + 2);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect((await status(page)).music.level).toBeCloseTo(lowered, 9);
    // The file played out: back to the music's own volume.
    await page.evaluate((steps) => window.seedCircuit.drive!.run(steps), Math.ceil(config.sound.countdownTail * SPS));
    await expect.poll(async () => (await status(page)).music.level).toBe(config.sound.music);
    expect((await status(page)).music.track).toBe(musicFor(7).path);
    expect(errors).toEqual([]);
  });

  test('chimes each lap, then plays the finish file (M6.4g)', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/?seed=7&still=1&mode=race&bot=off');
    await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
    await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
    await page.mouse.click(640, 360);
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    await expect.poll(async () => (await status(page)).files.finish).toBe('ready');
    const inputs = Array.from(race.inputs);
    for (let from = 0; from < inputs.length; from += 600) {
      await page.evaluate((list) => window.seedCircuit.drive!.replay(list), inputs.slice(from, from + 600));
      // A frame drawn between the chunks, so the page hears each lap.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    }
    await expect.poll(async () => (await cues(page)).lap).toBe(config.sim.race.laps - 1);
    // Over the finish line, before the results card: the island's track stops with the finish jingle (M6.4i).
    await expect.poll(async () => (await status(page)).played.finish).toBe(1);
    await expect(page.locator('body')).toHaveAttribute('data-screen', 'race');
    await expect.poll(async () => (await status(page)).music).toMatchObject({ track: null, playing: false, level: 0 });
    await page.evaluate((steps) => window.seedCircuit.drive!.run(steps), config.sim.race.finishedFor * SPS + 1);
    await expect(page.locator('body')).toHaveAttribute('data-screen', 'results');
    expect(await cues(page)).toEqual({ lap: config.sim.race.laps - 1 });
    expect((await status(page)).played.finish).toBe(1);
    // The results card plays MintoDog's Best loop in place of the island's track (M6.4h).
    await expect.poll(async () => (await status(page)).music.track).toBe(RESULTS_LOOP.path);
    await expect.poll(async () => (await status(page)).music.playing).toBe(true);
    expect(errors).toEqual([]);
  });

  test('plays nothing as the choice moves on a card (Tane, M6.4f: no menu sounds)', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/?seed=42&still=1');
    await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(300);
    const played = await cues(page);
    expect(Object.values(played).reduce((sum, n) => sum + n, 0)).toBe(0);
    expect(played).not.toHaveProperty('move');
    expect(errors).toEqual([]);
  });
});

/**
 * The music (M6.4h): one of the six tracks Tane picked for each island, by its seed (`musicFor`), streamed after the
 * first key or click; quieter while paused.
 */
test.describe('music', () => {
  const opened = async (page: Page, query: string) => {
    await page.goto(`/?${query}`);
    await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
  };

  test("plays the island's own track behind the title once a key is pressed, the same when opened again", async ({ page }) => {
    const errors = collectErrors(page);
    await opened(page, 'seed=42&still=1');
    await page.waitForTimeout(300);
    expect((await status(page)).music).toMatchObject({ track: null, playing: false });
    await page.keyboard.press('ArrowDown');
    await expect.poll(async () => (await status(page)).music.track).toBe(musicFor(42).path);
    await expect.poll(async () => (await status(page)).music.playing).toBe(true);
    expect((await status(page)).music.level).toBe(config.sound.music);
    // Opened again in a fresh page (a reload in Firefox reports the sound still loading as an error on leaving).
    const again = await page.context().newPage();
    const errorsAgain = collectErrors(again);
    await opened(again, 'seed=42&still=1');
    await again.keyboard.press('ArrowDown');
    await expect.poll(async () => (await status(again)).music.track).toBe(musicFor(42).path);
    expect(errors).toEqual([]);
    expect(errorsAgain).toEqual([]);
  });

  test('plays another track on an island whose seed picks another', async ({ page }) => {
    const errors = collectErrors(page);
    let other = 43;
    while (musicFor(other).path === musicFor(42).path) other++;
    await opened(page, `seed=${other}&still=1`);
    await page.keyboard.press('ArrowDown');
    await expect.poll(async () => (await status(page)).music.track).toBe(musicFor(other).path);
    await expect.poll(async () => (await status(page)).music.playing).toBe(true);
    expect(errors).toEqual([]);
  });

  test('is quieter while paused, and back on resuming; M mutes it with everything else', async ({ page }) => {
    const errors = collectErrors(page);
    await openDriving(page, 'seed=42');
    await page.keyboard.press('w');
    await expect.poll(async () => (await status(page)).music.level).toBe(config.sound.music);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await status(page)).music.level).toBeCloseTo(config.sound.music * config.sound.pausedMusic, 9);
    expect((await status(page)).music.track).toBe(musicFor(42).path);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await status(page)).music.level).toBe(config.sound.music);
    await page.keyboard.press('m');
    await expect.poll(async () => (await status(page)).targets!.master).toBe(0);
    expect(errors).toEqual([]);
  });
});
