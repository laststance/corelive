// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { LIVE_EDITOR_FONT_FAMILY_CLASS } from '@corelive/desktop-contract/live-editor-constants'
import tailwindcss from '@tailwindcss/postcss'
import { preprocessCSS, resolveConfig } from 'vite'
import { expect, test } from 'vitest'

/** Makes the styles of one page as the build does, without writing files.
 * @example await buildStyles('settings/styles.css')
 */
async function buildStyles(file: string): Promise<string> {
  const path = join(import.meta.dirname, file)
  const config = await resolveConfig(
    {
      configFile: false,
      root: resolve(import.meta.dirname, '..'),
      css: { postcss: { plugins: [tailwindcss()] } },
    },
    'build',
  )
  return (await preprocessCSS(readFileSync(path, 'utf8'), path, config)).code
}

// Value: protects=the font a person chooses in Settings; fails_when=Tailwind does not look into packages/desktop-contract, where these class names stand, so "Serif" looks like "Sans-serif"; no_claim=how the font looks.
test.each([
  { page: 'the editor', file: 'styles.css' },
  { page: 'Settings', file: 'settings/styles.css' },
])(
  '$page has the styles of all three fonts',
  async ({ file }) => {
    // Arrange — a class name written out here would be enough for Tailwind to make its style.
    const fontClasses = Object.values(LIVE_EDITOR_FONT_FAMILY_CLASS)

    // Act
    const css = await buildStyles(file)

    // Assert
    expect(fontClasses.map((name) => name.replace(/^font-/, ''))).toEqual([
      'mono',
      'sans',
      'serif',
    ])
    for (const fontClass of fontClasses)
      expect(css.replace(/\s+/g, '')).toContain(`.${fontClass}{`)
  },
  30_000,
)
