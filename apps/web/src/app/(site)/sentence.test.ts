import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test } from 'vitest'

import { CORELIVE_SENTENCE } from './sentence'

test('the website, the README and PRODUCT.md say what CoreLive is in the same words', () => {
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
})
