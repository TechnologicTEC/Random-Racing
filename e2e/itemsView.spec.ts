import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, type ConsoleMessage, type Page } from '@playwright/test';
import { ITEM_MODELS } from '../src/render/itemShapes';

/**
 * The item boxes and items as they are drawn (M9.5, M9.15), with no race and no rules: the test address `look=items` (with
 * `dev=1`) puts a row of boxes with one gone, one of each thing an item leaves and three friends before your kart;
 * `view=far` the row about 100 m from the camera; `view=tunnel` all of it in the lap's longest tunnel; `view=blast` your
 * own kart blowing a Conch, `view=blown` a friend ahead blowing one, `view=wave` a Big Wave about to reach a kart that looks
 * back at it; `you=bubble` (or hit, gust or gale) puts that on your own kart. Pictures in Chromium, to look at against `docs/VISUAL_BAR.md`; and the files they are drawn from, read in Node with no page, as
 * `soundFiles.spec.ts` reads the sounds.
 */
const shots = 'test-results/screens';
const root = new URL('../public/items/', import.meta.url);

test.describe('the item files (M9.5)', () => {
  const licence = readFileSync(new URL('LICENSE.md', root), 'utf8');
  /** The tables' rows: a file, what it is for, its title, author, licence, source and SHA-256; a model's, how it was changed too. */
  const rows = [...licence.matchAll(/^\| `([^`]+)` \| ([^|]+) \| ([^|]+) \| ([^|]+) \| ([^|]+) \| (\S+) \| `([0-9a-f]{64})` \|(?: ([^|]+) \|)?$/gm)].map((row) => {
    const [, file, , title, author, terms, source, sha256, changed] = row.map((part) => part?.trim());
    return { file: file!, title: title!, author: author!, terms: terms!, source: source!, sha256: sha256!, changed: changed ?? 'no' };
  });
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== 'LICENSE.md')
    .map((entry) => `${entry.parentPath}/${entry.name}`.replaceAll('\\', '/').split('/public/items/')[1]!.replace(/^\/+/, ''));

  test('are each listed with author, licence and source, and nothing else is there', () => {
    expect(rows.map((row) => row.file).sort()).toEqual([...files].sort());
    // The seven models, and the picture beside the coconut's.
    expect(rows.filter((row) => !row.file.startsWith('icons/'))).toHaveLength(8);
    for (const row of rows) {
      expect(['CC0 1.0', 'CC-BY 3.0'], row.file).toContain(row.terms);
      expect(row.source, row.file).toMatch(/^https:\/\//);
      // One that asks for credit has its author named under "Credits" too.
      if (row.terms !== 'CC0 1.0') expect(licence.split('## Credits')[1], row.file).toContain(row.author);
    }
  });

  test('say so where they were changed: from which file, its SHA-256, and what was done (M9.15)', () => {
    const cut = rows.filter((row) => row.changed !== 'no');
    expect(cut.map((row) => row.file).sort()).toEqual(['conch.glb', 'crab.glb', 'parrot.glb']);
    for (const row of cut) {
      expect(row.changed, row.file).toMatch(/^cut down from `[0-9a-f]{64}`: .{20,}/);
      expect(row.changed, row.file).not.toContain(row.sha256);
      // The file itself names its author and licence, and no picture is left in it.
      const text = readFileSync(new URL(row.file, root)).toString('latin1');
      expect(text, row.file).toContain(row.author);
      expect(text, row.file).toContain(row.terms);
      expect(text, row.file).toContain(row.source);
      expect(text, row.file).not.toContain('image/png');
    }
  });

  test('are as listed: their SHA-256, and at most 500 KB in all', () => {
    let bytes = 0;
    for (const row of rows) {
      const file = readFileSync(new URL(row.file, root));
      bytes += file.length;
      expect(createHash('sha256').update(file).digest('hex'), row.file).toBe(row.sha256);
    }
    expect(bytes).toBeLessThanOrEqual(500 * 1024);
    console.log(`public/items: ${rows.length} files, ${bytes} bytes`);
  });

  test('are the ones the drawing asks for', () => {
    for (const model of Object.values(ITEM_MODELS)) expect(files).toContain(model.file);
  });
});

/** Everything the page complains of, but for the graphics driver's own notes on how quick a screenshot was. */
function complaints(page: Page): string[] {
  const heard: string[] = [];
  page.on('console', (message: ConsoleMessage) => {
    if (message.text().includes('GL Driver Message')) return;
    if (message.type() === 'error' || message.type() === 'warning') heard.push(`${message.type()}: ${message.text()} ${message.location().url}`);
  });
  page.on('pageerror', (error) => heard.push(`thrown: ${error.message}`));
  return heard;
}

/** Opens the address with the models as wanted (`ready`, or the ones missing), and draws once more with everything in. */
async function openItems(page: Page, query: string, models = 'ready'): Promise<void> {
  await page.goto(`/?${query}&still=1&dev=1&look=items`);
  await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-drive-car', 'shown', { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-effects', 'ready', { timeout: 60_000 });
  await expect(page.locator('body')).toHaveAttribute('data-item-models', models, { timeout: 60_000 });
  // The models and the effects' pictures came after the last drawing: drawn again with them, no step taken.
  await page.evaluate(() => window.seedCircuit.drive!.run(0));
}

const drawn = (page: Page) => page.evaluate(() => window.seedCircuit.view!.stats());

test.describe('item boxes and items in the picture (M9.5)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'pictures are taken in Chromium');
  test.setTimeout(240_000);
  test.use({ viewport: { width: 1280, height: 720 } });

  for (const { seed, time } of [{ seed: 1 }, { seed: 7 }, { seed: 42 }, { seed: 2024 }, { seed: 7, time: '07:30' }]) {
    const name = `${String(seed).padStart(5, '0')}${time ? `-at-${time.replace(':', '')}` : ''}`;
    test(`a row near and at 100 m, each item and three friends on seed ${seed}${time ? ` at ${time}` : ''}`, async ({ page }) => {
      const heard = complaints(page);
      const query = `seed=${seed}${time ? `&time=${time}` : ''}`;
      await openItems(page, query);
      const near = await drawn(page);
      // Four boxes of five, six things and a bubble: a draw call a kind.
      expect(near.items.shown).toBe(11);
      expect(near.items.calls).toBe(8);
      console.log(`seed ${name} near: items ${JSON.stringify(near.items)}, in all ${near.triangles} triangles, ${near.calls} calls, ${near.programs} programs`);
      await page.screenshot({ path: `${shots}/items-${name}-near.png` });
      await openItems(page, `${query}&view=far`);
      const far = await drawn(page);
      expect(far.items.shown).toBe(10);
      console.log(`seed ${name} far: items ${JSON.stringify(far.items)}, in all ${far.triangles} triangles, ${far.calls} calls`);
      await page.screenshot({ path: `${shots}/items-${name}-far.png` });
      expect(heard).toEqual([]);
    });
  }

  for (const { seed, time } of [{ seed: 1 }, { seed: 7 }, { seed: 42 }, { seed: 2024 }, { seed: 7, time: '07:30' }]) {
    const name = `${String(seed).padStart(5, '0')}${time ? `-at-${time.replace(':', '')}` : ''}`;
    test(`a Conch blown by you and by a friend, and a Big Wave coming, on seed ${seed}${time ? ` at ${time}` : ''} (M9.15)`, async ({ page }) => {
      const heard = complaints(page);
      for (const [view, shown, calls] of [['blast', 2, 2], ['blown', 2, 2], ['wave', 1, 1]] as const) {
        await openItems(page, `seed=${seed}${time ? `&time=${time}` : ''}&view=${view}`);
        const { items } = await drawn(page);
        expect(items, view).toMatchObject({ shown, calls });
        console.log(`seed ${name} ${view}: items ${JSON.stringify(items)}`);
        await page.screenshot({ path: `${shots}/items-${name}-${view}.png` });
      }
      expect(heard).toEqual([]);
    });
  }

  test('your own kart in a bubble, hit, in a gust and in a gale, on seed 42', async ({ page }) => {
    const heard = complaints(page);
    for (const you of ['bubble', 'hit', 'gust', 'gale']) {
      await openItems(page, `seed=42&you=${you}`);
      expect((await drawn(page)).items.shown, you).toBe(you === 'bubble' ? 12 : 11);
      await page.screenshot({ path: `${shots}/items-00042-you-${you}.png` });
    }
    expect(heard).toEqual([]);
  });

  test('a row in a tunnel, dimmed as the karts are, on seed 11', async ({ page }) => {
    const heard = complaints(page);
    await openItems(page, 'seed=11&view=tunnel');
    expect((await drawn(page)).items.shown).toBe(11);
    await page.screenshot({ path: `${shots}/items-00011-tunnel.png` });
    expect(heard).toEqual([]);
  });

  test('the same address gives the same picture twice', async ({ page }) => {
    for (const query of ['seed=7', 'seed=7&view=blast']) {
      const pictures: string[] = [];
      for (let k = 0; k < 2; k++) {
        await openItems(page, query);
        pictures.push(createHash('sha256').update(await page.locator('canvas').first().screenshot()).digest('hex'));
      }
      expect(pictures[1], query).toBe(pictures[0]);
    }
  });

  test('a file that does not come leaves its stand-in, the others drawn from theirs', async ({ page }) => {
    const heard = complaints(page);
    await page.route(/\/items\/(crate\.glb|Textures\/colormap\.png)$/, (route) => route.abort());
    await openItems(page, 'seed=7', 'missing box coconut');
    const { items } = await drawn(page);
    expect(items.shown).toBe(11);
    await page.screenshot({ path: `${shots}/items-00007-blocked.png` });
    // Nothing goes wrong but the two files asked for in vain.
    expect(heard.filter((line) => !/crate\.glb|colormap\.png/.test(line))).toEqual([]);
    // With none of the files, every kind is its stand-in.
    await page.route(/\/items\/.*\.(glb|png)$/, (route) => route.abort());
    await openItems(page, 'seed=7', 'missing box coconut conch crab gull parrot seaweed');
    await page.screenshot({ path: `${shots}/items-00007-stand-ins.png` });
    await openItems(page, 'seed=7&view=blast', 'missing box coconut conch crab gull parrot seaweed');
    expect((await drawn(page)).items.shown).toBe(2);
    await page.screenshot({ path: `${shots}/items-00007-stand-in-conch.png` });
  });

  test('no shader is built once the first picture is drawn', async ({ page }) => {
    // The page's own race view, with nothing of the items on it: the items' shaders are there already.
    await page.goto('/?seed=7&still=1&dev=1&mode=free');
    await expect(page.locator('body')).toHaveAttribute('data-item-models', 'ready', { timeout: 60_000 });
    await page.evaluate(() => window.seedCircuit.drive!.run(0));
    const without = (await drawn(page)).programs;
    for (const view of ['near', 'blast']) {
      await openItems(page, `seed=7&view=${view}`);
      expect((await drawn(page)).programs, view).toBe(without);
    }
    // Without developer mode the address is the ordinary page: no items.
    await page.goto('/?seed=7&still=1&look=items');
    await expect(page.locator('body')).toHaveAttribute('data-item-models', 'ready', { timeout: 60_000 });
    expect((await drawn(page)).items).toEqual({ shown: 0, calls: 0, triangles: 0 });
  });
});
