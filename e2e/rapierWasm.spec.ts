import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { takeEmbeddedWasm } from '../src/build/rapierWasm';

/**
 * Rapier's engine in its own file (M6.7b): `vite.config.ts` takes the WebAssembly the pinned compat build carries as
 * base64 and serves it as one `.wasm` file, the same bytes, which the page and the bot worker share. Read in Node,
 * like `soundFiles.spec.ts`; the dev server's copy is asked for over HTTP.
 */

/** The engine of `@dimforge/rapier3d-deterministic-compat` 0.21.0. Another version must be looked at again: a new engine changes the simulation. */
const ENGINE_SHA256 = '4e9890fd2df60072f9db06a33e4030221249c1b3687b722b2388c21f09e97551';
const FILE = `rapier3d-${ENGINE_SHA256.slice(0, 8)}.wasm`;
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const compat = new URL('../node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs', import.meta.url);

test.describe("Rapier's engine in its own file (M6.7b)", () => {
  test('the pinned compat build carries exactly one engine, wasm, with its SHA-256 as pinned', () => {
    const { wasm } = takeEmbeddedWasm(readFileSync(compat, 'utf8'));
    expect(wasm.length).toBe(3_105_893);
    expect(sha256(wasm)).toBe(ENGINE_SHA256);
  });

  test('the dev server serves it as wasm, the same bytes', async ({ request }) => {
    const response = await request.get(`/assets/${FILE}`);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toBe('application/wasm');
    expect(sha256(await response.body())).toBe(ENGINE_SHA256);
  });

  test('the page starts the engine from that file: the car can be driven', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('.wasm')) asked.push(new URL(request.url()).pathname);
    });
    await page.goto('/?seed=7&mode=free&still=1');
    await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 45_000 });
    expect(asked).toEqual([`/assets/${FILE}`]);
  });

  test("the page asks for it as it opens (M6.7c-2), before Rapier's own code, and once", async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (request) => asked.push(new URL(request.url()).pathname));
    await page.goto('/?seed=7&mode=free&still=1');
    await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 45_000 });
    const engine = asked.indexOf(`/assets/${FILE}`);
    const code = asked.findIndex((path) => path.endsWith('/rapier3d-deterministic-compat/dist/rapier.mjs'));
    expect(engine, 'the engine asked for').toBeGreaterThanOrEqual(0);
    expect(code, "Rapier's code asked for").toBeGreaterThanOrEqual(0);
    expect(engine, "the engine before Rapier's code").toBeLessThan(code);
    expect(asked.filter((path) => path.endsWith('.wasm'))).toEqual([`/assets/${FILE}`]);
  });

  test('a build holds it once, no JavaScript still carries it, and the page and the bot worker both name it', () => {
    test.setTimeout(120_000);
    const out = 'test-results/rapier-build';
    execSync(`npx vite build --outDir ${out} --emptyOutDir --logLevel error`, { stdio: 'pipe' });
    const assets = readdirSync(`${out}/assets`);
    expect(assets.filter((name) => name.endsWith('.wasm'))).toEqual([FILE]);
    expect(sha256(readFileSync(`${out}/assets/${FILE}`))).toBe(ENGINE_SHA256);
    const scripts = assets.filter((name) => name.endsWith('.js'));
    const naming = scripts.filter((name) => readFileSync(`${out}/assets/${name}`, 'utf8').includes(FILE));
    for (const name of scripts) expect(readFileSync(`${out}/assets/${name}`, 'utf8'), name).not.toContain('toByteArray("AGFzbQ');
    expect(naming.some((name) => name.startsWith('rapier-')), `a page chunk naming ${FILE}: ${naming.join(', ')}`).toBe(true);
    expect(naming.some((name) => name.startsWith('bot.worker-')), `the bot worker naming ${FILE}: ${naming.join(', ')}`).toBe(true);
    // Preloaded as the page opens (M6.7c-2), in the same mode as wasm-bindgen's fetch, so the browser uses the one download.
    expect(readFileSync(`${out}/index.html`, 'utf8')).toContain(`<link rel="preload" href="/assets/${FILE}" as="fetch" type="application/wasm" crossorigin`);
  });
});
