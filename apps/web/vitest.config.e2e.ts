import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

/** E2E of the website in the engines of Chrome and Safari. README.md says how to run one test and read a failure. */
export default defineConfig({
  test: {
    globalSetup: 'e2e/server/setup.ts',
    projects: [
      {
        extends: true,
        test: { name: 'server', include: ['e2e/server/*.test.ts'] },
      },
      ...(['chromium', 'webkit'] as const).map((engine) => ({
        extends: true as const,
        test: {
          name: engine,
          include: ['e2e/*.test.ts'],
          provide: { engine },
        },
      })),
    ],
    // Code of the website that a test imports must find no other database either.
    env: { DATABASE_URL: 'postgresql://localhost/none' },
    testTimeout: 60_000,
    expect: { poll: { timeout: 10_000 } },
    // Concurrent workspace suites must not clear each other's transformed modules.
    fsModuleCachePath: fileURLToPath(
      new URL('./node_modules/.vitest-e2e', import.meta.url),
    ),
  },
})
