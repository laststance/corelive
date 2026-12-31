import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import HelpPage from './help/page'
import { CORELIVE_SENTENCE } from './sentence'

vi.mock('./download/latestMacRelease', () => ({
  getReleaseForPage: async () => null,
}))

test('the website, its help, the README and PRODUCT.md say what CoreLive is in the same words', async () => {
  // Arrange
  const read = (file: string): string =>
    readFileSync(resolve(process.cwd(), '../..', file), 'utf-8').replace(
      /\s+/g,
      ' ',
    )

  // Act / Assert
  expect(CORELIVE_SENTENCE).toBe(
    'CoreLive is the done notepad for Mac: press ⌘ Enter, and the line stays in your note and in your year, without an account.',
  )
  expect(read('README.md')).toContain(CORELIVE_SENTENCE)
  expect(read('PRODUCT.md')).toContain(CORELIVE_SENTENCE)
  render(await HelpPage())
  expect(screen.getByText(CORELIVE_SENTENCE)).toBeVisible()
})
