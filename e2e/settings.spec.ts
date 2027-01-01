import { expect, test, type Page } from '@playwright/test';
import { controlsFor, DEFAULT_SETTINGS, SETTINGS_KEY, type Settings } from '../src/app/settings';
import { config } from '../src/config';
import { formatClock } from '../src/debug/trackLab/format';
import { generateWorld } from '../src/gen';
import { makeInput, packInput } from '../src/sim/input';
import { startFreeDrive, startTimeTrial } from './menus';
import { isError } from './errors';

/**
 * The settings (M6.6b): the card opened from the title and from the pause, each setting changed with the keys and kept
 * in `localStorage`, and the simulation untouched by any of them. Kept settings are checked in a fresh page of the same
 * browser, not by reloading: Firefox reports sound still loading as an error when a page is reloaded.
 */

const screen = (page: Page) => page.locator('body');
const choices = (page: Page) => page.getByTestId('menu-choice');
const rows = (page: Page) => page.getByTestId('settings-row');
const settingsNow = (page: Page) => page.evaluate(() => window.seedCircuit.view!.settings.now());
const status = (page: Page) => page.evaluate(() => window.seedCircuit.sound!.status());

/** Opens the 3D page and waits until its island and simulation are in. */
async function open(page: Page, query: string, screenName: string): Promise<void> {
  await page.goto(`/?${query}`);
  await expect(screen(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
  await expect(screen(page)).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
  await expect(screen(page)).toHaveAttribute('data-screen', screenName);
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

/** Moves the choice down to a card's choice by its label and picks it with Enter. */
async function pick(page: Page, label: string): Promise<void> {
  const labels = await choices(page).allTextContents();
  const index = labels.indexOf(label);
  expect(index, `${label} among ${labels.join(', ')}`).toBeGreaterThanOrEqual(0);
  for (let k = 0; k < index; k++) await page.keyboard.press('ArrowDown');
  await expect(choices(page).nth(index)).toBeFocused();
  await page.keyboard.press('Enter');
}

/** Presses a key a number of times. */
async function press(page: Page, key: string, times = 1): Promise<void> {
  for (let k = 0; k < times; k++) await page.keyboard.press(key);
}

/** How far behind the car the chase camera's eye stands, along the ground. */
async function eyeBehind(page: Page): Promise<number> {
  return page.evaluate(() => {
    const eye = window.seedCircuit.view!.camera().eye;
    const car = window.seedCircuit.drive!.state()!.position;
    return Math.hypot(eye.x - car.x, eye.z - car.z);
  });
}

test.describe('the settings card (M6.6b)', () => {
  test('opens from the title and the pause, goes back to each, and opens the controls card', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await open(page, 'seed=7&still=1', 'title');
    await expect(choices(page)).toHaveText(['Single player', 'Multiplayer', 'Favourites', 'Settings', 'New island']);
    await pick(page, 'Settings');
    await expect(screen(page)).toHaveAttribute('data-screen', 'settings');
    await expect(page.getByTestId('menu-heading')).toHaveText('Settings');
    // The racers and their skill (M7.5a) after the camera, then the items (M9.7).
    await expect(rows(page)).toHaveCount(11);
    await expect(rows(page).first()).toBeFocused();
    await expect(page.getByTestId('setting-value')).toHaveText(['High', '100%', '100%', 'On', 'Seed’s own', 'Middle', '7', 'Normal', 'On']);

    // The controls card, from the settings' Controls row; Esc goes back to the settings, then to the title.
    await press(page, 'ArrowUp', 2);
    await expect(rows(page).nth(9)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(screen(page)).toHaveAttribute('data-screen', 'controls');
    await expect(page.getByTestId('menu-heading')).toHaveText('Controls');
    await expect(page.getByTestId('controls-row')).toHaveCount(controlsFor(false).length);
    await expect(page.getByTestId('controls-row').filter({ hasText: 'Drift' })).toContainText('Space or Shift (hold)');
    await page.keyboard.press('Escape');
    await expect(screen(page)).toHaveAttribute('data-screen', 'settings');
    await page.keyboard.press('Escape');
    await expect(screen(page)).toHaveAttribute('data-screen', 'title');
    await expect(choices(page).first()).toBeFocused();

    // From the pause of a race, and back to it; Back goes back too. No steps are taken on the card.
    await startTimeTrial(page);
    await page.keyboard.press('Escape');
    await expect(screen(page)).toHaveAttribute('data-screen', 'paused');
    await expect(choices(page)).toHaveText(['Resume', 'Restart', '☆ Favourite', 'Settings', 'Quit to title']);
    const stepWas = await screen(page).getAttribute('data-drive-step');
    await pick(page, 'Settings');
    await expect(screen(page)).toHaveAttribute('data-screen', 'settings');
    await page.waitForTimeout(300);
    await expect(screen(page)).toHaveAttribute('data-drive-step', stepWas!);
    await page.keyboard.press('Escape');
    await expect(screen(page)).toHaveAttribute('data-screen', 'paused');
    await pick(page, 'Settings');
    await page.keyboard.press('ArrowUp');
    await expect(rows(page).nth(10)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(screen(page)).toHaveAttribute('data-screen', 'paused');
    await page.keyboard.press('Escape');
    await expect(screen(page)).toHaveAttribute('data-screen', 'race');
    expect(errors).toEqual([]);
  });

  test('changes each setting with the keys and with a click, and keeps each in a fresh page', async ({ page }) => {
    test.setTimeout(150_000);
    const errors = collectErrors(page);
    await open(page, 'seed=7&still=1', 'title');
    await pick(page, 'Settings');
    await expect(screen(page)).toHaveAttribute('data-sound', 'on');
    const value = (k: number) => page.getByTestId('setting-value').nth(k);

    // Quality: right flips it, and the page draws at Low at once.
    await page.keyboard.press('ArrowRight');
    await expect(value(0)).toHaveText('Low');
    await expect(screen(page)).toHaveAttribute('data-world-quality', 'low');
    // Music down three steps; the effects down five, the lap's chime heard each time to judge it by.
    await page.keyboard.press('ArrowDown');
    await press(page, 'ArrowLeft', 3);
    await expect(value(1)).toHaveText('70%');
    await page.keyboard.press('ArrowDown');
    const chimes = (await status(page)).cues.lap;
    await press(page, 'ArrowLeft', 5);
    await expect(value(2)).toHaveText('50%');
    await expect.poll(async () => (await status(page)).cues.lap).toBe(chimes + 5);
    // The sound muted with Enter (a step forward), then the time of day three steps on: dawn, morning, midday (M6.6c).
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(value(3)).toHaveText('Muted');
    await expect(screen(page)).toHaveAttribute('data-sound', 'muted');
    await page.keyboard.press('ArrowDown');
    await press(page, 'ArrowRight', 3);
    await expect(value(4)).toHaveText('Midday');
    await expect(screen(page)).toHaveAttribute('data-world-time', '13:00');
    await expect(page.getByTestId('world-time-period')).toHaveText('Time: Midday');
    // The camera made farther with a click on its ▶.
    await page.getByTestId('setting-more').nth(5).click();
    await expect(value(5)).toHaveText('Far');
    // Two racers fewer with the keys, and the skill made harder with a click (M7.5a).
    await rows(page).nth(6).focus();
    await press(page, 'ArrowLeft', 2);
    await expect(value(6)).toHaveText('5');
    await page.getByTestId('setting-more').nth(7).click();
    await expect(value(7)).toHaveText('Hard');
    // The items turned off with a click (M9.7).
    await page.getByTestId('setting-more').nth(8).click();
    await expect(value(8)).toHaveText('Off');

    const wanted: Settings = { quality: 'low', music: 70, effects: 50, muted: true, time: 'midday', camera: 'far', racers: 5, skill: 'hard', items: false, name: '' };
    expect(await settingsNow(page)).toEqual(wanted);
    const levels = { effects: (config.sound.effects * 50) / 100, music: (config.sound.music * 70) / 100 };
    expect((await status(page)).levels).toEqual(levels);
    expect((await status(page)).muted).toBe(true);
    expect(await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)!), SETTINGS_KEY)).toEqual(wanted);
    expect(errors).toEqual([]);

    // A fresh page on another island, driving freely: every setting kept.
    const second = await page.context().newPage();
    const secondErrors = collectErrors(second);
    await open(second, 'seed=42&mode=free&still=1', 'free');
    expect(await settingsNow(second)).toEqual(wanted);
    await expect(screen(second)).toHaveAttribute('data-world-quality', 'low');
    // The time chosen, not the seed's own, on this island too.
    expect(formatClock(generateWorld(42, config).sky.hour)).not.toBe('13:00');
    await expect(screen(second)).toHaveAttribute('data-world-time', '13:00');
    await second.keyboard.press('w');
    await expect(screen(second)).toHaveAttribute('data-sound', 'muted');
    expect((await status(second)).levels).toEqual(levels);
    await expect.poll(async () => (await status(second)).targets?.master).toBe(0);
    // The chase camera stands farther back: 1.3 of the middle's distance.
    await second.evaluate(() => window.seedCircuit.drive!.run(1));
    expect(Math.abs((await eyeBehind(second)) - config.camera.chase.back * config.settings.camera.far)).toBeLessThan(0.2);
    expect(secondErrors).toEqual([]);
  });

  test('keeps M’s mute, Q’s quality and the title’s time button; the address’s time is used but not kept', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, 'seed=7&still=1&time=10:00', 'title');
    await expect(screen(page)).toHaveAttribute('data-world-time', '10:00');
    expect((await settingsNow(page)).time).toBeNull();
    await page.keyboard.press('m');
    await page.keyboard.press('q');
    await expect(screen(page)).toHaveAttribute('data-world-quality', 'low');
    await page.getByTestId('world-time-period').click();
    await page.getByTestId('world-time-period').click();
    await expect(page.getByTestId('world-time-period')).toHaveText('Time: Morning');
    await expect(screen(page)).toHaveAttribute('data-world-time', '09:00');
    expect(await settingsNow(page)).toEqual({ ...DEFAULT_SETTINGS, muted: true, quality: 'low', time: 'morning' });

    const second = await page.context().newPage();
    await open(second, 'seed=42&still=1', 'title');
    await expect(screen(second)).toHaveAttribute('data-world-time', '09:00');
    await expect(second.getByTestId('world-time-period')).toHaveText('Time: Morning');
    expect(new URL(second.url()).searchParams.get('time')).toBe('09:00');
    await expect(screen(second)).toHaveAttribute('data-world-quality', 'low');
    // Round to the seed's own time again, kept as that.
    for (let k = 0; k < 3; k++) await second.getByTestId('world-time-period').click();
    await expect(second.getByTestId('world-time-period')).toHaveText('Time: Seed’s own');
    await expect(screen(second)).toHaveAttribute('data-world-time', formatClock(generateWorld(42, config).sky.hour));
    expect((await settingsNow(second)).time).toBeNull();
    expect(new URL(second.url()).searchParams.get('time')).toBeNull();
  });

  test('keeps the exact time slider for developer mode, for the visit only (M6.6c)', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, 'seed=7&still=1&dev=1', 'title');
    await expect(page.getByTestId('world-time-slider')).toBeVisible();
    await page.getByTestId('world-time-slider').fill(String(17.5 * 60));
    await expect(screen(page)).toHaveAttribute('data-world-time', '17:30');
    expect(new URL(page.url()).searchParams.get('time')).toBe('17:30');
    expect((await settingsNow(page)).time).toBeNull();
  });

  test('changes a setting with the controller’s D-pad', async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      const pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => 0) };
      (window as unknown as { testPad: typeof pad }).testPad = pad;
      Object.defineProperty(navigator, 'getGamepads', {
        value: () => [{ connected: true, mapping: 'standard', axes: pad.axes, buttons: pad.buttons.map((value) => ({ value, pressed: value > 0.5 })) }],
      });
    });
    const tap = async (button: number): Promise<void> => {
      await page.evaluate((b) => ((window as unknown as { testPad: { buttons: number[] } }).testPad.buttons[b] = 1), button);
      await page.waitForTimeout(150);
      await page.evaluate((b) => ((window as unknown as { testPad: { buttons: number[] } }).testPad.buttons[b] = 0), button);
      await page.waitForTimeout(150);
    };
    const [A, B, DOWN, LEFT, RIGHT] = [0, 1, 13, 14, 15];
    await open(page, 'seed=7&still=1', 'title');
    // Settings is the title's fourth choice since M8.7c (Single player, Multiplayer, Favourites, Settings, New island).
    for (let k = 0; k < 3; k++) await tap(DOWN);
    await tap(A);
    await expect(screen(page)).toHaveAttribute('data-screen', 'settings');
    for (let k = 0; k < 5; k++) await tap(DOWN);
    await tap(LEFT);
    await expect(page.getByTestId('setting-value').nth(5)).toHaveText('Near');
    await tap(RIGHT);
    await tap(RIGHT);
    await expect(page.getByTestId('setting-value').nth(5)).toHaveText('Far');
    await tap(B);
    await expect(screen(page)).toHaveAttribute('data-screen', 'title');
    expect((await settingsNow(page)).camera).toBe('far');
  });
});

test('the simulation’s fingerprint is the same with every setting changed (M6.6b)', async ({ page }) => {
  test.setTimeout(150_000);
  // Ten seconds of driving: on, a long slide to the left, then on again.
  const inputs = Array.from({ length: 600 }, (_, k) =>
    packInput(makeInput({ throttle: 1, steer: k > 200 && k < 380 ? -0.7 : 0, drift: k > 240 && k < 360 })),
  );
  const drive = async (p: Page): Promise<string> => {
    await open(p, 'seed=7&mode=free&still=1&bot=off', 'free');
    await p.evaluate((list) => window.seedCircuit.drive!.replay(list), inputs);
    return (await p.evaluate(() => window.seedCircuit.drive!.hash()))!;
  };
  const plain = await drive(page);
  const changed: Settings = { quality: 'low', music: 0, effects: 0, muted: true, time: 'sunset', camera: 'near', racers: 2, skill: 'easy', items: false, name: '' };
  await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [SETTINGS_KEY, JSON.stringify(changed)] as const);
  const second = await page.context().newPage();
  const withSettings = await drive(second);
  expect(await settingsNow(second)).toEqual(changed);
  expect(withSettings).toBe(plain);
});

test.describe('pictures of the settings (M6.6b)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Screenshots are taken in Chromium only');
  for (const seed of [7, 42, 2024]) {
    test(`the settings and controls cards and the camera's distances on seed ${seed}`, async ({ page }) => {
      test.setTimeout(150_000);
      const shot = (name: string) => page.screenshot({ path: `test-results/screens/settings-${String(seed).padStart(5, '0')}-${name}.png` });
      await open(page, `seed=${seed}&still=1`, 'title');
      // The title at each time of day (M6.6c), stepped with the title bar's button, then back to the seed's own.
      for (const period of ['dawn', 'morning', 'midday', 'sunset']) {
        await page.getByTestId('world-time-period').click();
        await expect(page.getByTestId('world-time-period')).toHaveText(new RegExp(period, 'i'));
        await shot(`time-${period}`);
      }
      await page.getByTestId('world-time-period').click();
      await choices(page).first().focus();
      await pick(page, 'Settings');
      await shot('title');
      await press(page, 'ArrowUp', 2);
      await page.keyboard.press('Enter');
      await expect(screen(page)).toHaveAttribute('data-screen', 'controls');
      await shot('controls');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(choices(page).first()).toBeFocused();
      await startFreeDrive(page);
      await page.keyboard.press('Escape');
      await pick(page, 'Settings');
      await shot('paused');
      // The camera at each distance, back in the driving view, straight behind the car.
      for (const [name, steps] of [['near', -1], ['far', 2]] as const) {
        await rows(page).nth(5).focus();
        await press(page, steps < 0 ? 'ArrowLeft' : 'ArrowRight', Math.abs(steps));
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await expect(screen(page)).toHaveAttribute('data-screen', 'free');
        await page.evaluate(() => window.seedCircuit.drive!.run(1));
        await shot(`camera-${name}`);
        await page.keyboard.press('Escape');
        await pick(page, 'Settings');
      }
    });
  }
});
