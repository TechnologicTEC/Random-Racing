import { expect, test, type Page } from '@playwright/test';

/**
 * Developer mode (Tane after M6.6b: "There are certain things the players shouldn't be able to see"): the tuning panel
 * (T), the frame times (F), the lab (L) and the lab's and contact sheets' addresses only with `dev=1` in the address.
 */

const body = (page: Page) => page.locator('body');

/** Opens the 3D page and waits until its island and simulation are in. */
async function open(page: Page, query: string, screen: string): Promise<void> {
  await page.goto(`/?${query}`);
  await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
  await expect(body(page)).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
  await expect(body(page)).toHaveAttribute('data-screen', screen);
}

/** Opens the Controls card from the title and gives its rows' text. */
async function controlsCard(page: Page): Promise<string[]> {
  const labels = await page.getByTestId('menu-choice').allTextContents();
  for (let k = 0; k < labels.indexOf('Settings'); k++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(body(page)).toHaveAttribute('data-screen', 'settings');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(body(page)).toHaveAttribute('data-screen', 'controls');
  return page.getByTestId('controls-row').allTextContents();
}

test.describe('for players, without dev=1', () => {
  test('T shows no tuning panel in a race or driving freely, F no frame times, and L stays on the page', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, 'seed=7&still=1&mode=race', 'race');
    await expect(body(page)).toHaveAttribute('data-dev', 'false');
    await page.keyboard.press('t');
    await page.keyboard.press('f');
    await page.waitForTimeout(300);
    await expect(page.getByTestId('tuning-panel')).toHaveCount(0);
    await expect(page.getByTestId('world-frames')).toBeHidden();
    await open(page, 'seed=7&still=1&mode=free', 'free');
    await page.keyboard.press('t');
    await page.keyboard.press('l');
    await page.waitForTimeout(800);
    await expect(page.getByTestId('tuning-panel')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.has('lab')).toBe(false);
    await expect(body(page)).toHaveAttribute('data-world-ready', 'true');
  });

  test('the lab’s and the contact sheets’ addresses open the game', async ({ page }) => {
    test.setTimeout(120_000);
    for (const query of ['lab=1&seed=7', 'sheet=20&from=1', 'seeds=5,99', 'seed=7&candidate=3']) {
      await page.goto(`/?${query}`);
      await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
      await expect(body(page)).not.toHaveAttribute('data-lab-ready', /./);
    }
  });

  test('neither the hints nor the Controls card name T, F or L', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, 'seed=7&still=1&mode=free', 'free');
    const hint = page.getByTestId('world-hint');
    await expect(hint).toContainText('Esc pauses');
    await expect(hint).not.toContainText('T tunes');
    await expect(hint).not.toContainText('opens the lab');
    await open(page, 'seed=7&still=1', 'title');
    await expect(hint).not.toContainText('opens the lab');
    const rows = await controlsCard(page);
    expect(rows.some((row) => row.includes('Accelerate'))).toBe(true);
    for (const name of ['Tune the car', 'Frame times', 'The track lab']) expect(rows.some((row) => row.includes(name))).toBe(false);
  });
});

test.describe('for us, with dev=1', () => {
  test('T opens the tuning panel, F the frame times, the Controls card names them, and L opens the lab and comes back', async ({ page }) => {
    test.setTimeout(150_000);
    await open(page, 'seed=7&still=1&mode=free&dev=1', 'free');
    await expect(body(page)).toHaveAttribute('data-dev', 'true');
    await expect(page.getByTestId('world-hint')).toContainText('T tunes the car');
    await page.keyboard.press('t');
    await expect(page.getByTestId('tuning-panel')).toBeVisible();
    await page.keyboard.press('t');
    await page.keyboard.press('f');
    await expect(page.getByTestId('world-frames')).toBeVisible();
    await page.keyboard.press('f');
    await open(page, 'seed=7&still=1&dev=1', 'title');
    const rows = await controlsCard(page);
    for (const name of ['Tune the car', 'Frame times', 'The track lab']) expect(rows.some((row) => row.includes(name))).toBe(true);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(body(page)).toHaveAttribute('data-screen', 'title');
    await page.keyboard.press('l');
    await expect(body(page)).toHaveAttribute('data-lab-ready', 'true', { timeout: 45_000 });
    expect(new URL(page.url()).searchParams.get('dev')).toBe('1');
    await expect(page.getByTestId('sheet-link')).toHaveAttribute('href', /dev=1/);
    await page.getByTestId('track-canvas').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('l');
    await expect(body(page)).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
    expect(new URL(page.url()).searchParams.get('dev')).toBe('1');
  });
});
