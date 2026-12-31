import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, test } from 'vitest'

import { CORELIVE_SENTENCE } from './sentence'

test('the README says what CoreLive is in the same words as the website', () => {
  // Arrange
  const readme = readFileSync(
    resolve(process.cwd(), '../../README.md'),
    'utf-8',
  )

  // Act
  const text = readme.replace(/\s+/g, ' ')

  // Assert
  expect(text).toContain(CORELIVE_SENTENCE)
})
