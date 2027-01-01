import { defineConfig } from 'vitest/config'

/** See docs/DEVELOPING.md */
export default defineConfig({
  test: {
    include: ['tests/phone/**/*.test.ts'],
    testTimeout: 90_000,
    hookTimeout: 90_000,
    expect: { poll: { timeout: 15_000, interval: 250 } },
    // There's only one phone
    fileParallelism: false,
  },
})
