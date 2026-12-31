/// <reference types="vitest/config" />
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

// Unit tests configuration only
export default defineConfig({
  plugins: [
    {
      // Next.js imports a picture as an object with its size; Vite would give its address alone.
      name: 'next-pictures',
      enforce: 'pre',
      load: (id) =>
        id.endsWith('.webp')
          ? `export default ${JSON.stringify({ src: id, width: 720, height: 600 })}`
          : null,
    },
  ],
  test: {
    // Concurrent workspace suites must not clear each other's transformed modules.
    fsModuleCachePath: fileURLToPath(
      new URL('./node_modules/.vitest-web', import.meta.url),
    ),
    name: 'unit',
    environment: 'happy-dom',
    globals: true,
    include: [
      'src/**/*.{spec,test}.{js,jsx,ts,tsx}',
      'src/**/__tests__/**/*.{js,jsx,ts,tsx}',
    ],
    exclude: ['src/types/__tests__'],
    setupFiles: ['setupTests.ts'],
    // Coverage (#127): v8 provider, per-surface repo-relative reportsDirectory;
    // `all: true` so untested files (incl. 0% ones) appear in the baseline.
    coverage: {
      provider: 'v8',
      reporter: [
        'text-summary',
        'json',
        // Paths from the repository's root: every workspace has files like src/index.ts.
        ['lcov', { projectRoot: '../..' }],
      ],
      reportsDirectory: 'coverage/unit-web',
      // `include` is the explicit allowlist; in vitest 4 this also pulls in
      // untested files (reported at 0%), which is the old `all: true` behavior.
      include: ['src/**/*.{ts,tsx}', '../../packages/*/src/**/*.{ts,tsx}'],
      allowExternal: true,
      exclude: [
        '**/*.{test,spec}.{ts,tsx}',
        '**/*.generated.ts',
        'src/**/__tests__/**',
        // Test-only helpers that live under src/ because specs import them by
        // alias; counting the MSW fake server as app code understates coverage.
        'src/test/**',
        'src/types/**',
        '**/*.d.ts',
      ],
    },
  },
  resolve: {
    // Web aliases stay app-local; shared code resolves through workspace exports.
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
})
