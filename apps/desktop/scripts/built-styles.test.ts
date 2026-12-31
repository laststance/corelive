// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { expect, test } from 'vitest'

const renderer = resolve(import.meta.dirname, '../dist-electron/renderer')

/** Reads the styles that one built page loads.
 * @example readPageStyles('settings.html')
 */
function readPageStyles(page: string): string {
  const html = readFileSync(join(renderer, page), 'utf8')
  return readdirSync(join(renderer, 'assets'))
    .filter((name) => name.endsWith('.css') && html.includes(name))
    .map((name) => readFileSync(join(renderer, 'assets', name), 'utf8'))
    .join('\n')
}

// Value: protects=the font a person chooses in Settings; fails_when=Tailwind does not see a class name that stands only in packages/desktop-contract, so "Serif" looks like "Sans-serif"; no_claim=how the font looks. It reads the last build, as qa-fixtures.test.ts does.
test.each([
  { page: 'index.html', font: 'font-serif' },
  { page: 'index.html', font: 'font-mono' },
  { page: 'settings.html', font: 'font-serif' },
  { page: 'settings.html', font: 'font-mono' },
])('$page has the styles of $font', ({ page, font }) => {
  expect(readPageStyles(page)).toContain(`.${font}{`)
})
