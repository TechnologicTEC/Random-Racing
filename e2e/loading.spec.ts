import { expect, test, type Page } from '@playwright/test';

/**
 * The loading order (M6.7c): on a slow connection everything fetched before the engine is in holds back the moment
 * Race can be picked, so the bot's race (its worker) and the drift effects' pictures wait until the car is drivable.
 */

interface Marks {
  drivable?: number;
  workers: Array<{ url: string; at: number }>;
}

/**
 * Opens a page that notes, on the page's own clock, when the car became drivable and when each worker was made. The
 * engine's file is held back 3 s, as on a slow connection: from the dev server it comes so soon that anything would
 * seem to wait for it.
 */
async function openNoting(page: Page, address: string): Promise<void> {
  await page.route(/\/rapier3d-[0-9a-f]{8}\.wasm$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue();
  });
  await page.addInitScript(() => {
    // A page lists 250 files unless told; the dev server's hundreds of modules fill that before the pictures come (M9.12).
    performance.setResourceTimingBufferSize(2000);
    const marks: Marks = { workers: [] };
    (window as unknown as { loadingMarks: Marks }).loadingMarks = marks;
    const Made = window.Worker;
    window.Worker = class extends Made {
      constructor(url: string | URL, options?: WorkerOptions) {
        marks.workers.push({ url: String(url), at: performance.now() });
        super(url, options);
      }
    };
    new MutationObserver(() => {
      if (document.body?.dataset.driveStep !== undefined) marks.drivable ??= performance.now();
    }).observe(document, { attributes: true, childList: true, subtree: true });
  });
  await page.goto(address);
}

const marksOf = (page: Page): Promise<Marks> => page.evaluate(() => (window as unknown as { loadingMarks: Marks }).loadingMarks);
/** When the page first asked for each of the effects' pictures, on the same clock. */
const effectRequests = (page: Page): Promise<number[]> =>
  page.evaluate(() => performance.getEntriesByType('resource').filter((entry) => entry.name.includes('/effects/')).map((entry) => entry.startTime));

test.describe('the loading order (M6.7c)', () => {
  test("the bot's worker starts only once the car is drivable, and its ghost still comes", async ({ page }) => {
    // The bot's whole race in its worker, behind a held-back engine: 33 to 46 s alone, past 60 s with three browsers at
    // once on the laptop (M7.1b, M7.2), so it has longer than the usual limit.
    test.setTimeout(120_000);
    await openNoting(page, '/?seed=7');
    await expect(page.locator('body')).toHaveAttribute('data-bot-ghost', 'ready', { timeout: 90_000 });
    const marks = await marksOf(page);
    const bot = marks.workers.filter((worker) => worker.url.includes('bot.worker'));
    expect(bot, 'one bot worker').toHaveLength(1);
    expect(marks.drivable, 'the car drivable').toBeGreaterThan(0);
    expect(bot[0]!.at, "the bot's worker made after the car was drivable").toBeGreaterThanOrEqual(marks.drivable!);
  });

  test("the effects' pictures are asked for only once the car is drivable, and still come", async ({ page }) => {
    await openNoting(page, '/?seed=7&mode=free&still=1');
    await expect(page.locator('body')).toHaveAttribute('data-effects', 'ready', { timeout: 60_000 });
    await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 60_000 });
    const marks = await marksOf(page);
    const asked = await effectRequests(page);
    expect(asked.length, 'the pictures asked for (four files: the streak and the glow share one)').toBe(4);
    expect(Math.min(...asked), 'the first asked for after the car was drivable').toBeGreaterThanOrEqual(marks.drivable!);
  });
});
