import { defineConfig } from 'vitest/config'

/** E2E of the built CoreLive for Mac. README.md says how to run one test and how to read a failure. */
export default defineConfig({
  test: {
    name: 'e2e',
    include: ['e2e/**/*.test.ts'],
    globalSetup: 'e2e/setup.ts',
    // One app at a time, so that a slow Mac changes no result.
    fileParallelism: false,
    testTimeout: 60_000,
    expect: { poll: { timeout: 10_000 } },
  },
})
