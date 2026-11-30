import { expect, test, type Page } from '@playwright/test';
import { config } from '../src/config';
import { GROUND_KINDS } from '../src/audio/sound';
import { generateWorld } from '../src/gen';
import { loadRapier } from '../src/sim/physics/rapier';
import type { RunRecord } from '../src/sim/record';
import { botRecord } from '../src/testing/botDriver';
import { letGo, offRoad, slideTo } from './drifting';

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
    if (message.type() === 'error') errors.push(message.text());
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
    expect(await status(page)).toMatchObject({ started: false, context: 'none' });
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'waiting');

    await page.keyboard.press('w');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    await expect.poll(async () => (await status(page)).context).toBe('running');
    await expect.poll(async () => (await status(page)).heard).toBe(true);
    expect((await status(page)).targets).not.toHaveProperty('engine');

    await page.evaluate(() => window.seedCircuit.drive!.run(240, { throttle: 1 }));
    await expect.poll(async () => (await status(page)).targets!.master).toBe(config.sound.master);
    expect(await loudestGround(page)).toEqual({ kind: 'none', gain: 0 });
    expect((await status(page)).targets!.screech.gain).toBe(0);
    expect(errors).toEqual([]);
  });

  test('plays the ground off the road, and none back on it (M6.4c)', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await openDriving(page, 'seed=42');
    await page.keyboard.press('w');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    const ground = await offRoad(page, 42);
    expect(ground, 'a way off the road').not.toBeNull();
    await expect.poll(async () => (await loudestGround(page)).gain).toBeGreaterThan(0);
    expect(['grass', 'sand', 'rock', 'snow']).toContain((await loudestGround(page)).kind);
    // Coasting to a stop (held brake would reverse), the ground falls silent.
    await page.evaluate(() => window.seedCircuit.drive!.run(900, {}));
    await expect.poll(async () => (await loudestGround(page)).gain).toBe(0);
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

  test('beeps for each red light of the countdown, then plays "go"', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/?seed=7&still=1&mode=race&bot=off');
    await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
    await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
    await page.mouse.click(640, 360);
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    // Held still, the countdown waits on its first light until it is stepped. That light came on before the click
    // started the sound (`mode=race` starts the countdown at once), so its beep was not heard; from the title, the
    // Enter that starts a race starts the sound too.
    await expect.poll(async () => (await status(page)).heard).toBe(true);
    expect((await cues(page)).beep).toBe(0);
    for (const beeps of [1, 2]) {
      await page.evaluate((steps) => window.seedCircuit.drive!.run(steps), SPS);
      await expect.poll(async () => (await cues(page)).beep).toBe(beeps);
    }
    expect((await cues(page)).go).toBe(0);
    await page.evaluate((steps) => window.seedCircuit.drive!.run(steps), SPS);
    await expect.poll(async () => (await cues(page)).go).toBe(1);
    expect(errors).toEqual([]);
  });

  test('chimes each lap, then plays the finish and, for a first best, the brighter jingle', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/?seed=7&still=1&mode=race&bot=off');
    await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
    await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
    await page.mouse.click(640, 360);
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    const inputs = Array.from(race.inputs);
    for (let from = 0; from < inputs.length; from += 600) {
      await page.evaluate((list) => window.seedCircuit.drive!.replay(list), inputs.slice(from, from + 600));
      // A frame drawn between the chunks, so the page hears each lap.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    }
    await expect.poll(async () => (await cues(page)).finish).toBe(1);
    expect((await cues(page)).lap).toBe(config.sim.race.laps - 1);
    await page.evaluate((steps) => window.seedCircuit.drive!.run(steps), config.sim.race.finishedFor * SPS + 1);
    await expect(page.locator('body')).toHaveAttribute('data-screen', 'results');
    await expect(page.locator('body')).toHaveAttribute('data-saved', 'true');
    await expect.poll(async () => (await cues(page)).best).toBe(1);
    expect(errors).toEqual([]);
  });

  test('blips as the choice moves on a card, and plays its pick note on Enter', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/?seed=42&still=1');
    await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    await expect.poll(async () => (await cues(page)).move).toBe(1);
    await page.keyboard.press('ArrowUp');
    await expect.poll(async () => (await cues(page)).move).toBe(2);
    expect((await cues(page)).pick).toBe(0);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await cues(page)).pick).toBe(1);
    expect(errors).toEqual([]);
  });
});
