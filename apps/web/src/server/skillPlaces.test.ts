import { describe, expect, test } from 'vitest'

import { findFreePlace, placeGroups } from './skillPlaces'

/** Names a place by its column and row, counted from 1. */
const cellOf = ({ x, y }: { x: number; y: number }): string =>
  `${Math.round(x * 7 + 0.5)}/${Math.round(y * 6 + 0.5)}`

describe('Places of skills on the canvas', () => {
  // Value: protects=a category reads as one line of skills; fails_when=its children land beside it or under another category; no_claim=none beyond protects.
  test('a group stands in one column, and the next one goes where most room is', () => {
    // Act
    const places = placeGroups([3, 1, 1, 1, 1, 1, 1, 2])

    // Assert
    expect(places.map(cellOf)).toEqual([
      '1/1',
      '1/2',
      '1/3',
      '2/1',
      '3/1',
      '4/1',
      '5/1',
      '6/1',
      '7/1',
      '2/2',
      '2/3',
    ])
  })

  // Value: protects=a category with many children; fails_when=skills are lost or lie on each other below the last row; no_claim=none beyond protects.
  test('a group longer than a column goes on in the next one', () => {
    // Act
    const places = placeGroups([8])

    // Assert
    expect(places.map(cellOf)).toEqual([
      '1/1',
      '1/2',
      '1/3',
      '1/4',
      '1/5',
      '1/6',
      '2/1',
      '2/2',
    ])
  })

  // Value: protects=readable names in every tree; fails_when=two skills share a place, or more than 42 are placed; no_claim=the size of a name on screen.
  test.each([
    { groups: 'single skills', sizes: Array.from({ length: 50 }, () => 1) },
    { groups: 'groups of four', sizes: Array.from({ length: 12 }, () => 4) },
    { groups: 'groups of nine', sizes: Array.from({ length: 6 }, () => 9) },
    { groups: 'one huge group', sizes: [60] },
  ])('$groups fill 42 different places and no more', ({ sizes }) => {
    // Act
    const cells = placeGroups(sizes).map(cellOf)

    // Assert
    expect(cells).toHaveLength(42)
    expect(new Set(cells).size).toBe(42)
  })

  // Value: protects=the places a person got used to; fails_when=a new skill lies on another one, or the gap of a removed one stays empty; no_claim=none beyond protects.
  test('a new skill takes the first gap, row by row', () => {
    // Arrange
    const places = placeGroups([2, 1, 1])
    const withoutThird = places.filter((place) => cellOf(place) !== '2/1')

    // Act
    const next = findFreePlace(places)
    const inGap = findFreePlace(withoutThird)

    // Assert
    expect(cellOf(next!)).toBe('4/1')
    expect(cellOf(inGap!)).toBe('2/1')
  })

  // Value: protects=the limit; fails_when=a 43rd skill is put on another one; no_claim=none beyond protects.
  test('a full canvas has no free place', () => {
    expect(findFreePlace(placeGroups([42]))).toBeNull()
  })
})
