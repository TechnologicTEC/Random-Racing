import { expect, test, type Page } from '@playwright/test';

/**
 * Pictures of karts from the network and their name tags (M8.7b), with no network: the test address `look=pack` (with
 * `dev=1`) puts 7 made-up karts on the grid round yours, `names=1` tags three of them, `fade=5` fades kart 5 and
 * `watch=3` puts the camera behind kart 3. Screenshots only, in Chromium, to look at against `docs/VISUAL_BAR.md`.
 */
const shots = 'test-results/screens';

/** Opens the address with the chase camera at a distance (the Camera setting), waits for the karts and their effects, and draws once more. */
async function openPack(page: Page, query: string, camera: 'near' | 'middle' | 'far' = 'middle'): Promise<void> {
  await page.addInitScript((distance) => window.localStorage.setItem('seedCircuit.settings', JSON.stringify({ camera: distance })), camera);
  await page.goto(`/?${query}`);
  await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-drive-car', 'shown', { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-effects', 'ready', { timeout: 60_000 });
  // The effects' pictures came after the last drawing: drawn again with them, no step taken.
  await page.evaluate(() => window.seedCircuit.drive!.run(0));
}

/** The name tags shown on the picture now, by their text. */
async function tagsShown(page: Page): Promise<string[]> {
  return page.locator('[data-testid="name-tag"]:visible').allTextContents();
}

test.describe('karts from the network and name tags (M8.7b)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'pictures are taken in Chromium');

  for (const seed of [1, 7, 42]) {
    test(`a pack of 8 with 3 tags on seed ${seed}, near, middle and far`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width: 1280, height: 720 });
      const name = String(seed).padStart(5, '0');
      for (const camera of ['near', 'middle', 'far'] as const) {
        await openPack(page, `seed=${seed}&still=1&dev=1&look=pack&names=1`, camera);
        await expect(page.locator('[data-testid="name-tag"]')).toHaveCount(3);
        console.log(`seed ${seed} ${camera}: tags shown ${JSON.stringify(await tagsShown(page))}`);
        await page.screenshot({ path: `${shots}/pack-${name}-${camera}.png` });
      }
      await openPack(page, `seed=${seed}&still=1&dev=1&look=pack&names=1&watch=3`);
      console.log(`seed ${seed} watching kart 3: tags shown ${JSON.stringify(await tagsShown(page))}`);
      await page.screenshot({ path: `${shots}/pack-${name}-watch3.png` });
    });
  }

  test('a faded kart, and the address without developer mode', async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await openPack(page, 'seed=7&still=1&dev=1&look=pack&names=1&fade=5');
    console.log(`seed 7 kart 5 faded: tags shown ${JSON.stringify(await tagsShown(page))}`);
    await page.screenshot({ path: `${shots}/pack-00007-fade5.png` });
    // Kart 5 is drawn see-through and its tag with it.
    const faded = page.locator('[data-testid="name-tag"]', { hasText: 'Alex' });
    if (await faded.isVisible()) expect(Number(await faded.evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(0.6);

    // Without dev=1 the address is the ordinary page: no made-up karts, no tags.
    await openPack(page, 'seed=7&still=1&look=pack&names=1');
    await expect(page.locator('[data-testid="name-tags"]')).toHaveCount(0);
    await page.screenshot({ path: `${shots}/pack-00007-no-dev.png` });
  });
});
