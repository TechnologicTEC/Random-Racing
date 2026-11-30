import { expect, test, type Page } from '@playwright/test';
import { config } from '../src/config';
import { GROUND_KINDS } from '../src/audio/sound';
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
