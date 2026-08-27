import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    /**
     * Point at the cards package's source so tests need no build step.
     *
     * `fileURLToPath` rather than `URL.pathname`: the latter returns a
     * percent-encoded path, so any space in the checkout directory produces a
     * `%20` that does not resolve.
     */
    alias: {
      '@aetherforge/cards': fileURLToPath(new URL('../cards/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    /**
     * The determinism and balance suites play hundreds of complete matches,
     * which is the point of them. Five seconds is a unit-test budget, not a
     * simulation one.
     */
    testTimeout: 120_000,
    coverage: { provider: 'v8', include: ['src/**/*.ts'], reporter: ['text', 'json-summary'] },
  },
});
