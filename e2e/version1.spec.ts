import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { musicFor } from '../src/audio/music';
import { formatRaceTime } from '../src/app/raceCard';
import { config } from '../src/config';
import { generateWorld } from '../src/gen';
import { loadRapier } from '../src/sim/physics/rapier';
import type { RunRecord } from '../src/sim/record';
import { botRecord } from '../src/testing/botDriver';
import { letGo, slideTo } from './drifting';

/**
 * The brief's "Version 1 scope" table, line by line (M6.9c), in the installed Chrome and Edge and in Firefox, on the
 * game as it is hosted: built for GitHub Pages (`npm run build:pages`) and served under `/Random-Racing/`. Run with
 * `npm run version1`; not part of `npm run e2e`. Each test is one line of the table; the last line, the three browsers,
 * is the run itself. A picture of each screen per browser lands in `test-results/screens/v1-<browser>-*.png`.
 * A controller is made up in the page (`navigator.getGamepads`), as `settings.spec.ts` does; Tane checks a real one.
 */
const SPS = config.sim.stepsPerSecond;
const FINISHED_FOR = config.sim.race.finishedFor * SPS;
const BASE = '/Random-Racing/';

let race: RunRecord;
test.beforeAll(async () => {
  race = botRecord(await loadRapier(), generateWorld(7, config), config)!;
});

const body = (page: Page) => page.locator('body');
const choices = (page: Page) => page.getByTestId('menu-choice');

/** Every page error and console error, checked empty at the end of each test. */
const errorsOf = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  errorsOf.set(page, errors);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const at = message.location();
    errors.push(at.url ? `${message.text()} (${new URL(at.url).pathname}:${at.lineNumber})` : message.text());
  });
  // The address of a missing file, which the browser's console line leaves out. (Chrome's ask for `/favicon.ico` at the
  // site's root reached the console only; `index.html` names no icon since M6.9c, so none is asked for.)
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${new URL(response.url()).pathname}`);
  });
});
test.afterEach(({ page }) => {
  expect(errorsOf.get(page), 'errors on the page').toEqual([]);
});

async function open(page: Page, query: string, screen: string): Promise<void> {
  await page.goto(`${BASE}${query ? `?${query}` : ''}`);
  await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 90_000 });
  await expect(body(page)).toHaveAttribute('data-drive-step', /\d+/, { timeout: 60_000 });
  await expect(body(page)).toHaveAttribute('data-screen', screen);
}

async function shot(page: Page, info: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: `test-results/screens/v1-${info.project.name}-${name}.png` });
}

/** The race of the bot of seed 7, fed in 600 steps at a time, then two seconds of "Finished": the results. */
async function finishRace(page: Page): Promise<void> {
  const inputs = Array.from(race.inputs);
  for (let from = 0; from < inputs.length; from += 600) {
    await page.evaluate((list) => window.seedCircuit.drive!.replay(list), inputs.slice(from, from + 600));
  }
  await expect(page.getByTestId('race-lap')).toHaveText('Finished');
  await page.evaluate((steps) => window.seedCircuit.drive!.run(steps), FINISHED_FOR + 1);
  await expect(body(page)).toHaveAttribute('data-screen', 'results');
}

const speedShown = async (page: Page): Promise<number> => Number(await page.getByTestId('world-speed').textContent());

test.describe('version 1', () => {
  test.setTimeout(300_000);

  test('1. a world and track from a random seed, a typed seed and a share code', async ({ page }, info) => {
    await open(page, '', 'title');
    const random = Number(await body(page).getAttribute('data-world-seed'));
    expect(random).toBeGreaterThan(0);
    await expect(page).toHaveTitle(/ · Random Racing$/);
    await shot(page, info, 'title-random');

    await page.getByTestId('seed-input').fill('48213');
    await page.getByTestId('seed-input').press('Enter');
    await expect(body(page)).toHaveAttribute('data-world-seed', '48213', { timeout: 90_000 });
    await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 90_000 });
    await expect(page.getByTestId('menu-heading')).toHaveText(generateWorld(48213, config).track.name);
    await expect(page.getByTestId('menu-code')).toHaveText('Seed 48213 · v1-48213');
    expect(new URL(page.url()).pathname).toBe(BASE);

    await page.getByTestId('seed-input').fill('v1-42');
    await page.getByTestId('seed-input').press('Enter');
    await expect(body(page)).toHaveAttribute('data-world-seed', '42', { timeout: 90_000 });
    await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 90_000 });
    await expect(page.getByTestId('menu-heading')).toHaveText(generateWorld(42, config).track.name);
    await shot(page, info, 'title-42');
  });

  test('2. one car with drift-boost: a slide charges the three tiers, and letting go boosts', async ({ page }, info) => {
    await open(page, 'seed=7&still=1&mode=free&bot=off', 'free');
    await expect(body(page)).toHaveAttribute('data-drive-car', 'shown', { timeout: 30_000 });
    expect(await slideTo(page, 3, 7), 'a slide reaching tier 3').toBe(true);
    const sliding = (await page.evaluate(() => window.seedCircuit.drive!.state()))!;
    expect(sliding.drift.phase).toBe('slide');
    expect(sliding.drift.tier).toBe(3);
    await shot(page, info, 'drive-slide');
    await letGo(page);
    const boosting = (await page.evaluate(() => window.seedCircuit.drive!.state()))!;
    expect(boosting.drift.boostLeft).toBeGreaterThan(0);
    expect(boosting.drift.boostTier).toBe(3);
    await shot(page, info, 'drive-boost');
  });

  test('3. a 3-lap time trial from the title: countdown, lap and sector times, results', async ({ page }, info) => {
    await open(page, 'seed=7&still=1&bot=off', 'title');
    await page.keyboard.press('Enter');
    await expect(body(page)).toHaveAttribute('data-screen', 'race');
    await expect(page.getByTestId('race-lap')).toHaveText('Lap 1/3');
    expect((await page.evaluate(() => window.seedCircuit.drive!.state()))!.race?.phase).toBe('countdown');
    // The bot's race: two seconds and a bit into the countdown, the lights; then three laps, each lap's sectors on the
    // card, the results the simulation's.
    const inputs = Array.from(race.inputs);
    const lights = 2 * SPS + 6;
    await page.evaluate((list) => window.seedCircuit.drive!.replay(list), inputs.slice(0, lights));
    await expect(page.getByTestId('race-lights')).toBeVisible();
    await shot(page, info, 'race-countdown');
    const lapTwo = config.sim.race.countdown * SPS + race.laps[0]! + 10 * SPS;
    await page.evaluate((list) => window.seedCircuit.drive!.replay(list), inputs.slice(lights, lapTwo));
    await expect(page.getByTestId('race-lap')).toHaveText('Lap 2/3');
    await expect(page.getByTestId('race-sector')).toHaveCount(config.sim.race.sectors);
    await expect(page.getByTestId('race-last')).toHaveText(formatRaceTime(race.laps[0]!, SPS));
    await shot(page, info, 'race-lap2');
    for (let from = lapTwo; from < inputs.length; from += 600) {
      await page.evaluate((list) => window.seedCircuit.drive!.replay(list), inputs.slice(from, Math.min(from + 600, inputs.length)));
    }
    await expect(page.getByTestId('race-lap')).toHaveText('Finished');
    await expect(page.getByTestId('race-time')).toHaveText(formatRaceTime(race.total, SPS));
    await expect(page.getByTestId('race-lap-time')).toHaveText(race.laps.map((steps) => formatRaceTime(steps, SPS)));
    await page.evaluate((steps) => window.seedCircuit.drive!.run(steps), FINISHED_FOR + 1);
    await expect(body(page)).toHaveAttribute('data-screen', 'results');
    await expect(choices(page)).toHaveText(['Race again', '☆ Favourite', 'New island', 'Title']);
    await shot(page, info, 'results');
  });

  test('4. the ghost of your best on the seed, after a reload', async ({ page }, info) => {
    await open(page, 'seed=7&still=1&mode=race&bot=off', 'race');
    await expect(body(page)).toHaveAttribute('data-ghost', 'none');
    await finishRace(page);
    await expect(page.getByTestId('menu-saved')).toHaveText('New best, ghost saved');
    await expect.poll(() => page.evaluate(() => window.seedCircuit.store!.getGhost('v1-7'))).not.toBeNull();
    await page.reload();
    await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 90_000 });
    await expect(body(page)).toHaveAttribute('data-ghost', 'current');
    await expect(body(page)).toHaveAttribute('data-ghost-driver', 'player');
    await page.evaluate(() => window.seedCircuit.drive!.run(600));
    expect(await page.evaluate(() => window.seedCircuit.ghost!.visible())).toBe(true);
    await shot(page, info, 'race-ghost');
  });

  test('5. favourites: starred on the results, listed, raced and removed', async ({ page }, info) => {
    await open(page, 'seed=7&still=1&mode=race&bot=off', 'race');
    await finishRace(page);
    // The ghost is written to the browser's store as the results come up; left before it is, Firefox reports the write cut off.
    await expect.poll(() => page.evaluate(() => window.seedCircuit.store!.getGhost('v1-7'))).not.toBeNull();
    await choices(page).filter({ hasText: 'Favourite' }).click();
    await expect(choices(page).nth(1)).toHaveText('★ Favourite');
    // The click started the sound; the page is left at once (M6.9c: Firefox once reported the sound's resume cut off).
    await open(page, 'seed=7&still=1&bot=off', 'title');
    await choices(page).filter({ hasText: 'Favourites' }).click();
    await expect(body(page)).toHaveAttribute('data-screen', 'favourites');
    const rows = page.getByTestId('favourite-row');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('v1-7');
    await expect(rows.first()).toContainText(formatRaceTime(race.total, SPS));
    await shot(page, info, 'favourites');
    await page.keyboard.press('Enter');
    await expect(body(page)).toHaveAttribute('data-screen', 'race');
    await page.keyboard.press('Escape');
    await choices(page).filter({ hasText: 'Quit to title' }).click();
    await choices(page).filter({ hasText: 'Favourites' }).click();
    await page.keyboard.press('x');
    await expect(rows).toHaveCount(0);
    await expect(page.getByTestId('favourites-empty')).toBeVisible();
  });

  test('6. keyboard and controller: the menus, driving and pausing with each', async ({ page }, info) => {
    await page.addInitScript(() => {
      const pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => 0) };
      (window as unknown as { testPad: typeof pad }).testPad = pad;
      Object.defineProperty(navigator, 'getGamepads', {
        value: () => [{ connected: true, mapping: 'standard', axes: pad.axes, buttons: pad.buttons.map((value) => ({ value, pressed: value > 0.5 })) }],
      });
    });
    const set = (button: number, value: number) =>
      page.evaluate(([b, v]) => ((window as unknown as { testPad: { buttons: number[] } }).testPad.buttons[b!] = v!), [button, value]);
    const tap = async (button: number): Promise<void> => {
      await set(button, 1);
      await page.waitForTimeout(150);
      await set(button, 0);
      await page.waitForTimeout(150);
    };
    const [A, B, RIGHT_TRIGGER, START, DOWN] = [0, 1, 7, 9, 13];

    // The keyboard: Free drive from the title, W drives, Esc pauses, Enter resumes.
    await open(page, 'seed=7&bot=off', 'title');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(body(page)).toHaveAttribute('data-screen', 'free');
    await page.keyboard.down('w');
    await expect.poll(() => speedShown(page), { timeout: 20_000 }).toBeGreaterThan(20);
    await page.keyboard.up('w');
    await shot(page, info, 'drive-keyboard');
    await page.keyboard.press('Escape');
    await expect(body(page)).toHaveAttribute('data-screen', 'paused');
    await page.keyboard.press('Enter');
    await expect(body(page)).toHaveAttribute('data-screen', 'free');

    // The controller: the D-pad and A on the title, the right trigger drives, Start pauses, B goes back.
    await open(page, 'seed=7&bot=off', 'title');
    await tap(DOWN);
    await tap(A);
    await expect(body(page)).toHaveAttribute('data-screen', 'free');
    await set(RIGHT_TRIGGER, 1);
    await expect.poll(() => speedShown(page), { timeout: 20_000 }).toBeGreaterThan(20);
    await set(RIGHT_TRIGGER, 0);
    await shot(page, info, 'drive-controller');
    await tap(START);
    await expect(body(page)).toHaveAttribute('data-screen', 'paused');
    await tap(B);
    await expect(body(page)).toHaveAttribute('data-screen', 'free');
  });

  test('7. menus: new island, enter seed, restart, pause, settings', async ({ page }, info) => {
    // Pause and restart in a race.
    await open(page, 'seed=7&still=1&bot=off', 'title');
    await page.keyboard.press('Enter');
    await expect(body(page)).toHaveAttribute('data-screen', 'race');
    await page.evaluate(() => window.seedCircuit.drive!.run(600, { throttle: 1 }));
    await page.keyboard.press('Escape');
    await expect(body(page)).toHaveAttribute('data-screen', 'paused');
    await expect(choices(page)).toHaveText(['Resume', 'Restart', '☆ Favourite', 'Settings', 'Quit to title']);
    await shot(page, info, 'paused');
    await choices(page).filter({ hasText: 'Restart' }).click();
    await expect(body(page)).toHaveAttribute('data-screen', 'race');
    const restarted = (await page.evaluate(() => window.seedCircuit.drive!.state()))!;
    expect(restarted.step).toBe(0);
    expect(restarted.race?.phase).toBe('countdown');

    // Settings from the title: the camera set to Far, kept after a reload.
    await page.keyboard.press('Escape');
    await choices(page).filter({ hasText: 'Quit to title' }).click();
    await expect(body(page)).toHaveAttribute('data-screen', 'title');
    await choices(page).filter({ hasText: 'Settings' }).click();
    await expect(body(page)).toHaveAttribute('data-screen', 'settings');
    await shot(page, info, 'settings');
    for (let k = 0; k < 5; k++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('setting-value').nth(5)).toHaveText('Far');
    await page.keyboard.press('Escape');
    await expect(body(page)).toHaveAttribute('data-screen', 'title');
    await page.reload();
    await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 90_000 });
    expect((await page.evaluate(() => window.seedCircuit.view!.settings.now())).camera).toBe('far');

    // New island: another seed, on the title card. (Entering a seed is line 1.)
    await page.getByTestId('world-new').click();
    await expect(body(page)).not.toHaveAttribute('data-world-seed', '7', { timeout: 90_000 });
    await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 90_000 });
    await expect(body(page)).toHaveAttribute('data-screen', 'title');
    expect(new URL(page.url()).pathname).toBe(BASE);
  });

  test('8. sound: the files load and the island’s music plays after the first key', async ({ page }) => {
    const status = () => page.evaluate(() => window.seedCircuit.sound!.status());
    await open(page, 'seed=7&still=1&bot=off', 'title');
    await page.keyboard.press('ArrowDown');
    await expect(body(page)).toHaveAttribute('data-sound', 'on');
    await expect.poll(async () => (await status()).files, { timeout: 30_000 }).toEqual({ countdown: 'ready', gravel: 'ready', finish: 'ready' });
    await expect.poll(async () => (await status()).music.track).toBe(musicFor(7).path);
    await expect.poll(async () => (await status()).music.playing, { timeout: 30_000 }).toBe(true);
  });
});
