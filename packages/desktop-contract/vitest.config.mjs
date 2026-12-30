import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: [
        'text-summary',
        // Paths from the repository's root: every workspace has files like src/index.ts.
        ['lcov', { projectRoot: '../..' }],
      ],
      reportsDirectory: 'coverage/unit',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/**/*.generated.ts'],
    },
  },
})
