import { defineConfig } from 'vitest/config';

// Opt-in only. Missing fixture context is a hard beforeAll failure, never a skip.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/contacts/*pg17.integration.ts'],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 15_000,
    hookTimeout: 15_000,
    bail: 1,
  },
});
