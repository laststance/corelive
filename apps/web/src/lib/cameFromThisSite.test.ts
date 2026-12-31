import { afterEach, expect, test, vi } from 'vitest'

import { cameFromThisSite } from './cameFromThisSite'

afterEach(() => vi.restoreAllMocks())

test.each([
  ['a page of this site', `${window.location.origin}/home`, true],
  [
    'a site whose name only starts like this one',
    `${window.location.origin}.other.test/`,
    false,
  ],
  ['nowhere', '', false],
])('coming from %s', (_, referrer, expected) => {
  // Arrange
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer)
  vi.spyOn(window.history, 'length', 'get').mockReturnValue(2)

  // Act
  const answer = cameFromThisSite()

  // Assert
  expect(answer).toBe(expected)
})

test('a link of this site that keeps the document counts as this site', () => {
  // Arrange: the tab was opened at the start page from nowhere, and a link led on from there.
  vi.spyOn(document, 'referrer', 'get').mockReturnValue('')
  vi.spyOn(window.history, 'length', 'get').mockReturnValue(2)
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
    { name: `${window.location.origin}/another-page` } as PerformanceEntry,
  ])

  // Act
  const answer = cameFromThisSite()

  // Assert
  expect(answer).toBe(true)
})

test('an old browser without URL.canParse gets an answer and no broken page', () => {
  // Arrange
  vi.spyOn(document, 'referrer', 'get').mockReturnValue('')
  vi.spyOn(window.history, 'length', 'get').mockReturnValue(2)
  vi.stubGlobal('URL', class extends URL {})
  Reflect.set(URL, 'canParse', undefined)

  // Act
  const answer = cameFromThisSite()

  // Assert
  expect(answer).toBe(false)
  vi.unstubAllGlobals()
})
