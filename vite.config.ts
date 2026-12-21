import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { takeEmbeddedWasm } from './src/build/rapierWasm.ts';

/** Rapier's compat build, pinned in package.json. It carries its engine as base64 text. */
const RAPIER_COMPAT = fileURLToPath(new URL('./node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs', import.meta.url));
const IS_RAPIER_COMPAT = /[\\/]@dimforge[\\/]rapier3d-deterministic-compat[\\/]dist[\\/]rapier\.mjs$/;

/**
 * Rapier's engine in its own file (M6.7b, Tane 2026-12-01: our own plugin, no new package). The WebAssembly the compat
 * build carries as base64 is taken out, the same bytes, and served as `assets/rapier3d-<first 8 of its SHA-256>.wasm`:
 * a third smaller than as text, and one file the page and the bot worker share, so it is downloaded once. wasm-bindgen
 * is handed the file's address where it was handed the decoded text, and fetches it. Used for the page and for workers.
 */
function rapierWasm(shared: { base: string }, emit: boolean): Plugin {
  const { wasm } = takeEmbeddedWasm(readFileSync(RAPIER_COMPAT, 'utf8'));
  const file = `assets/rapier3d-${createHash('sha256').update(wasm).digest('hex').slice(0, 8)}.wasm`;
  return {
    name: 'rapier-wasm',
    enforce: 'pre',
    configResolved(config) {
      // An address from the site's root, the same from the page and from a worker, whatever folder each is in.
      if (emit) {
        if (!config.base.startsWith('/')) throw new Error(`rapierWasm needs a base from the site's root, not "${config.base}"`);
        shared.base = config.base;
      }
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if ((request.url ?? '').split('?')[0] !== `${shared.base}${file}`) return next();
        response.setHeader('Content-Type', 'application/wasm');
        response.end(wasm);
      });
    },
    // Asked for as the page opens (M6.7c-2, Tane): otherwise it waits for three files of code one after another,
    // 4 s on Slow 4G. `as="fetch"` and `crossorigin` match wasm-bindgen's own fetch, so the browser uses this download.
    transformIndexHtml() {
      if (!emit) return [];
      return [
        { tag: 'link', attrs: { rel: 'preload', href: `${shared.base}${file}`, as: 'fetch', type: 'application/wasm', crossorigin: true }, injectTo: 'head-prepend' },
      ];
    },
    transform(code, id) {
      if (!IS_RAPIER_COMPAT.test(id.split('?')[0]!)) return null;
      return { code: takeEmbeddedWasm(code).withAddress(JSON.stringify(`${shared.base}${file}`)), map: null };
    },
    generateBundle() {
      // Written once, by the page's build; the workers' builds name the same file.
      if (emit) this.emitFile({ type: 'asset', fileName: file, source: wasm });
    },
  };
}

// The unit tests load Rapier in Node from its base64, as it comes.
const shared = { base: '/' };
const plugins = process.env.VITEST ? [] : [rapierWasm(shared, true)];

export default defineConfig({
  plugins,
  worker: { plugins: () => (process.env.VITEST ? [] : [rapierWasm(shared, false)]) },
  // Not pre-bundled in dev, so the plugin sees Rapier's own file.
  optimizeDeps: { exclude: ['@dimforge/rapier3d-deterministic-compat'] },
  // M8: sub-agents work in their own copies of the repository under `.claude/worktrees/`, and the game server keeps its
  // rooms under `server/.wrangler/`. A dev server watching them reloads the page whenever one changes, mid-test (three
  // browser tests' races were cut off so on 2026-12-21).
  server: { watch: { ignored: ['**/.claude/**', '**/server/.wrangler/**'] } },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Several tests build whole worlds for real seeds. With every test file running at once, one of those can take more than the default 5 seconds.
    testTimeout: 20_000,
    // Vitest 5 keeps transformed modules on disk between runs, and does not notice a new file an `import.meta.glob`
    // should find: `architecture.test.ts` kept checking the files of 23 November, so four later files broke its
    // exact-maths rule unseen (found 2026-12-01). Off, every run reads what is there.
    fsModuleCache: false,
  },
});
