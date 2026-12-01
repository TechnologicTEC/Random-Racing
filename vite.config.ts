import { defineConfig } from 'vitest/config';

export default defineConfig({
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
