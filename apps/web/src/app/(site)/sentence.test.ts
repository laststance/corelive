import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test } from 'vitest'

import { CORELIVE_SENTENCE } from './sentence'

test('the website and the README say what CoreLive is in the same words', () => {
  // Arrange
  const readme = readFileSync(
    resolve(process.cwd(), '../../README.md'),
    'utf-8',
  ).replace(/\s+/g, ' ')

  // Act / Assert
  expect(CORELIVE_SENTENCE).toBe(
    'CoreLive is a done notepad for Mac: write a line, press ⌘ Enter, and it stays with its day.',
  )
  expect(readme).toContain(
    'CoreLive is a done notepad for Mac: write a line, press ⌘ Enter, and it stays with its day.',
  )
})
