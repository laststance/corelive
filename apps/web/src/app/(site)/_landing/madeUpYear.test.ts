import { expect, test } from 'vitest'

import { makeYear } from './madeUpYear'

test('every visitor sees the same year, with rest days and with all five levels', () => {
  // Arrange / Act
  const year = makeYear()

  // Assert
  expect(year).toHaveLength(370)
  expect(makeYear()).toEqual(year)
  expect(new Set(year)).toEqual(new Set([0, 1, 2, 3, 4]))
  expect(year.slice(217, 231)).toEqual([
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ])
})
