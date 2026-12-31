import { describe, expect, test } from 'vitest'

import { dayForKey, firstDayOfYear, layoutYear } from './yearLayout'

// Value: protects=the whole year is in the window without sideways scrolling; fails_when=a band is wider than the
// pane, a cell is outside 12 to 32 px, or a day is missing or there twice; no_claim=the real width of a pane.
describe('the year wraps to the width of the window', () => {
  test.each([
    { name: 'the smallest window', width: 278, bands: 3, cellPx: 12 },
    { name: 'a new window', width: 430, bands: 2, cellPx: 12 },
    { name: 'a wide window', width: 810, bands: 1, cellPx: 12 },
    { name: 'a very wide window', width: 1400, bands: 1, cellPx: 23 },
    { name: 'a full screen', width: 2500, bands: 1, cellPx: 32 },
  ])('$name', ({ width, bands, cellPx }) => {
    // Act
    const layout = layoutYear('2026-12-31', width)

    // Assert
    expect(layout.bands).toHaveLength(bands)
    expect(layout.cellPx).toBe(cellPx)
    const weeks = layout.bands[0]!.weeks.length
    expect(layout.weekdayPx + weeks * (cellPx + 2) - 2).toBeLessThanOrEqual(
      width,
    )
    const days = layout.bands
      .flatMap((band) => band.weeks.flat())
      .filter((day) => day !== null)
    expect(days).toHaveLength(365)
    expect(new Set(days).size).toBe(365)
    expect([days[0], days.at(-1)]).toEqual(['2026-01-01', '2026-12-31'])
  })

  test('each week runs from Sunday to Saturday, and days outside the year stay empty', () => {
    // Act
    const { bands } = layoutYear('2026-12-31', 430)

    // Assert
    expect(bands[0]!.weeks[0]).toEqual([
      null,
      null,
      null,
      null,
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
    ])
    expect(bands[1]!.weeks.at(-1)).toEqual([
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      null,
      null,
    ])
  })

  test('the first month and January carry their year, and no two names touch', () => {
    // Act
    const { bands } = layoutYear('2026-05-20', 430)

    // Assert
    expect(bands.map(({ months }) => months.map(({ name }) => name))).toEqual([
      ['Jun 2025', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'],
      ['Dec', 'Jan 2026', 'Feb', 'Mar', 'Apr', 'May'],
    ])
    for (const { months } of bands)
      months.forEach(({ week }, index) => {
        const next = months[index + 1]
        if (next) expect(next.week - week).toBeGreaterThanOrEqual(2)
      })
  })
})

// Value: protects=each day can be reached with the keyboard; fails_when=a key leaves the year or changes the
// weekday at its end; no_claim=the focus itself, which the tests of the view cover.
describe('the keys move by calendar days', () => {
  test.each([
    ['ArrowUp', '2026-12-31', '2026-12-30'],
    ['ArrowDown', '2026-03-31', '2026-04-01'],
    ['ArrowLeft', '2026-12-31', '2026-12-24'],
    ['ArrowRight', '2026-02-25', '2026-03-04'],
    ['PageUp', '2026-12-31', '2026-12-03'],
    ['Home', '2026-06-15', '2026-01-01'],
    ['End', '2026-06-15', '2026-12-31'],
    ['ArrowRight', '2026-12-31', '2026-12-31'],
    ['ArrowLeft', '2026-01-03', '2026-01-03'],
  ])('%s on %s goes to %s', (key, day, next) => {
    // Act
    const reached = dayForKey(key, day, '2026-12-31')

    // Assert
    expect(reached).toBe(next)
  })

  test('a key that is no movement is left alone', () => {
    // Act
    const reached = dayForKey('a', '2026-06-15', '2026-12-31')

    // Assert
    expect(reached).toBeNull()
  })

  test('a year that contains February 29 still has 365 days', () => {
    // Act
    const firstDay = firstDayOfYear('2028-12-31')

    // Assert
    expect(firstDay).toBe('2028-01-02')
  })
})
