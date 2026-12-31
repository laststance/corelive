/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

// Electron tests configuration
export default defineConfig({
  test: {
    // Concurrent workspace suites must not clear each other's transformed modules.
    fsModuleCachePath: fileURLToPath(
      new URL('./node_modules/.vitest-electron', import.meta.url),
    ),
    name: 'electron',
    environment: 'node',
    globals: true,
    include: [
      'electron/**/*.{spec,test}.{js,jsx,ts,tsx,cjs,mjs}',
      'renderer/**/*.{spec,test}.{ts,tsx}',
      'chrome-extension/**/*.test.ts',
      'electron/**/__tests__/**/*.{js,jsx,ts,tsx,cjs,mjs}',
      // #127 coverage tooling (node-only) lives here, not the web project, whose
      // happy-dom setupFiles touch `window` and break under a node test.
    ],
    exclude: ['electron/node_modules/**'],
    setupFiles: [],
    testTimeout: 10000,
    // Coverage (#127): surfaces booted-app-only files like main.ts at 0% in the
    // baseline (`all: true` includes untested electron sources).
    coverage: {
      provider: 'v8',
      reporter: [
        'text-summary',
        'json',
        // Paths from the repository's root: every workspace has files like src/index.ts.
        ['lcov', { projectRoot: '../..' }],
      ],
      reportsDirectory: 'coverage/unit-electron',
      // `include` is the explicit allowlist; in vitest 4 this also pulls in
      // untested files (e.g. main.ts at 0%), which is the old `all: true` behavior.
      // LiveEditor and Settings live in renderer/, so without it most of what users see is missing.
      include: [
        'electron/**/*.ts',
        'renderer/**/*.{ts,tsx}',
        'chrome-extension/**/*.ts',
        '../../packages/*/src/**/*.{ts,tsx}',
      ],
      allowExternal: true,
      exclude: [
        '**/*.{test,spec}.{ts,tsx,cts,mts}',
        '**/__tests__/**',
        '**/*.generated.ts',
        // Fakes and seeded files that only tests and QA scripts use.
        '**/*{Testkit,Fixture}.{ts,tsx}',
        '**/node_modules/**',
        '**/*.d.ts',
      ],
    },
  },
  esbuild: {
    target: 'node18',
  },
})
