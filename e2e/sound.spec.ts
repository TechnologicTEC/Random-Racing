import { expect, test, type Page } from '@playwright/test';
import { config } from '../src/config';
import { letGo, slideTo } from './drifting';

/**
 * The sound on the 3D page (M6.4b). Browsers allow no sound before the first key or click, so nothing is built
 * before one. What the sound is set to is read from `window.seedCircuit.sound`, not listened to.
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

test.describe('sound', () => {
  test('is built only after the first key, then plays the engine, higher as the car speeds up', async ({ page }) => {
    const errors = collectErrors(page);
    await openDriving(page, 'seed=42');
    // A moment for anything that would wrongly start it.
    await page.waitForTimeout(500);
    expect(await status(page)).toMatchObject({ started: false, context: 'none' });
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'waiting');

    await page.keyboard.press('w');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    await expect.poll(async () => (await status(page)).context).toBe('running');
    // Standing on the start line: the engine idles.
    await expect.poll(async () => (await status(page)).targets?.engine.gain ?? 0).toBeGreaterThan(0);
    const idle = (await status(page)).targets!.engine.pitch;
    expect(idle).toBeCloseTo(config.sound.engine.low, 0);

    await page.evaluate(() => window.seedCircuit.drive!.run(240, { throttle: 1 }));
    await expect.poll(async () => (await status(page)).targets!.engine.pitch).toBeGreaterThan(idle + 20);
    expect((await status(page)).targets!.master).toBe(config.sound.master);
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
    await expect.poll(async () => (await status(page)).targets?.engine.gain ?? 0).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await status(page)).targets!.engine.gain).toBe(0);
    expect((await status(page)).heard).toBe(false);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await status(page)).targets!.engine.gain).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('is silent behind the title card', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/?seed=42&still=1');
    await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('body')).toHaveAttribute('data-sound', 'on');
    await expect.poll(async () => (await status(page)).heard).toBe(false);
    expect((await status(page)).targets?.engine.gain ?? 0).toBe(0);
    expect(errors).toEqual([]);
  });
});
