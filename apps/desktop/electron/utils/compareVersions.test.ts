import { expect, test } from 'vitest'

import { compareVersions } from './compareVersions'

// Value: protects=the newer of two apps, and settings of an older format; fails_when=versions are compared like words, or a test version counts as newer than its own release; no_claim=none beyond protects.
test.each([
  ['0.9.0', '0.33.0', -1],
  ['0.33.0', '0.9.0', 1],
  ['1.0', '1.0.0', 0],
  ['1.2.4', '1.2.3-beta.1', 1],
  ['1.2.3-beta.1', '1.2.3', -1],
  ['1.2.3', '1.2.3-beta.1', 1],
  ['1.2.3-beta.10', '1.2.3-beta.9', 1],
])('%s compared with %s gives %i', (left, right, expected) => {
  // Act / Assert
  expect(compareVersions(left, right)).toBe(expected)
})
