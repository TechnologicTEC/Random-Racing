import { expect, type Page } from '@playwright/test';

/**
 * The way from the title to a drive (M7.5a): the title offers Single player, whose card offers its three modes, Race
 * (against the racers), Time trial and Free drive, and Back. Race opens the Race card (M7.7a): the Racers and Skill
 * settings, Start and Back. The time trial and free driving are what the title's Race and Free drive were before.
 */

/** The Single player card's choices, in order. */
export const SINGLE_CHOICES = ['Race', 'Time trial', 'Free drive', 'Back'] as const;

/** From the title, with its first choice chosen: Enter opens the Single player card. */
export async function openSingle(page: Page): Promise<void> {
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'single');
}

/** From the title, by the keys: Single player, then Time trial (the title's Race before M7.5a). */
export async function startTimeTrial(page: Page): Promise<void> {
  await openSingle(page);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'race');
}

/** From the title, by the keys: Single player, then Free drive (the title's Free drive before M7.5a). */
export async function startFreeDrive(page: Page): Promise<void> {
  await openSingle(page);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'free');
}

/** From the title, by the keys: Single player, then Race, which opens the Race card (M7.7a), on its Start. */
export async function openRaceCard(page: Page): Promise<void> {
  await openSingle(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'raceSetup');
}

/** From the title, by the keys: Single player, Race, then Start on the Race card: a race against the racers (M7.5a). */
export async function startRacers(page: Page): Promise<void> {
  await openRaceCard(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'race');
}

/**
 * From the title, by the keys: Multiplayer (M8.7c, after Single player), its card open on the name box until a name is
 * kept, then on Host a room.
 */
export async function openMultiplayer(page: Page): Promise<void> {
  await expect(page.getByTestId('menu-choice').nth(1)).toHaveText('Multiplayer');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'multiplayer');
}

/** From the title, by clicks: Single player, then a choice of its card by its name. */
export async function clickSingle(page: Page, label: (typeof SINGLE_CHOICES)[number]): Promise<void> {
  await page.getByTestId('menu-choice').filter({ hasText: 'Single player' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-screen', 'single');
  await page.getByTestId('menu-choice').filter({ has: page.locator('.world-setting-label', { hasText: new RegExp(`^${label}$`) }) }).click();
}
