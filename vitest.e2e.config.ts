import { defineConfig } from 'vitest/config'

/** Tests the built site, started by `npm run test:e2e` */
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 30_000,
    // The default of one second is too short on a busy computer
    expect: { poll: { timeout: 20_000, interval: 100 } },
    maxConcurrency: 4,
    maxWorkers: 3,
  },
})
