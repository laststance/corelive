import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  calculateHeatmapLayout,
  getHeatmapWeekCount,
  getNextHeatmapDay,
  layOutBands,
} from './ContributionGraph'

/**
 * The Activity heatmap shows a trailing one year, which lays out as 53 Sunday-
 * aligned week columns. These specs lock the sizing contract that lets the
 * heatmap sit full-content-width without a horizontal scrollbar (the bug Task 5
 * fixed by promoting it out of the half-width column) while still honoring the
 * DESIGN.md "Heatmap Cathedral D6" cell-size lock (12px min, 32px max).
 */
const WEEKS_IN_TRAILING_YEAR = 53

afterEach(() => vi.unstubAllEnvs())

describe('Activity heatmap sizing', () => {
  test('fits the whole year inside the card at desktop content width, so no horizontal scrollbar appears', () => {
    // Arrange — the home page now gives the heatmap the full ~1180px content width.
    const containerWidth = 1180

    // Act
    const layout = calculateHeatmapLayout(
      containerWidth,
      WEEKS_IN_TRAILING_YEAR,
    )

    // Assert — the rendered grid is no wider than its card, so it never overflows.
    expect(layout.rectSize).toBe(19)
    expect(layout.width).toBe(1180)
    expect(layout.width).toBeLessThanOrEqual(containerWidth)
  })

  test('keeps all seven weekday rows inside the SVG when desktop width enlarges the cells', () => {
    // Arrange — 1180px grows each cell to 19px, taller than the SVG browser default allows.
    const containerWidth = 1180

    // Act
    const layout = calculateHeatmapLayout(
      containerWidth,
      WEEKS_IN_TRAILING_YEAR,
    )

    // Assert — the explicit 173px height includes every row plus bottom breathing room.
    expect(layout).toEqual({
      rectSize: 19,
      space: 2.73,
      width: 1180,
      height: 173,
    })
  })

  // Value: protects=the grid's right edge and the newest week; fails_when=whole-pixel cells leave a gap of up to 53px at the card's edge, or a gap that is too wide drops the last column; no_claim=how the library draws, which browser QA covers.
  test.each([53, 54])(
    'at every card width the grid of %i weeks reaches the card edge and keeps its newest week',
    (weeks) => {
      // Arrange — from the first width that fits the year up to a wide card.
      const widths = Array.from({ length: 900 }, (_, index) => 800 + index)

      // Act
      const wrong = widths.filter((containerWidth) => {
        const { rectSize, space, width } = calculateHeatmapLayout(
          containerWidth,
          weeks,
        )
        const drawnColumns = Math.floor((width - 28) / (rectSize + space))
        const lastCellEdge = 28 + weeks * rectSize + (weeks - 1) * space
        return (
          drawnColumns !== weeks ||
          lastCellEdge > containerWidth ||
          containerWidth - lastCellEdge >= 5
        )
      })

      // Assert
      expect(wrong).toEqual([])
    },
  )

  test('never grows cells past the 32px Cathedral maximum even in an unusually wide card', () => {
    // Arrange — a very wide container that could otherwise over-grow the cells.
    const containerWidth = 3000

    // Act
    const layout = calculateHeatmapLayout(
      containerWidth,
      WEEKS_IN_TRAILING_YEAR,
    )

    // Assert — cells cap at the DESIGN.md D6 maximum.
    expect(layout.rectSize).toBe(32)
    expect(layout.height).toBe(258)
  })

  test('holds the 12px minimum cell and lets the grid overflow when the card is narrower than a full year', () => {
    // Arrange — the old half-width column (~578px) cannot fit 53 weeks at the 12px floor.
    const containerWidth = 578

    // Act
    const layout = calculateHeatmapLayout(
      containerWidth,
      WEEKS_IN_TRAILING_YEAR,
    )

    // Assert — the cell holds the floor and the grid stays wider than the card,
    // so overflow-x-auto scrolls it (the only D6-legal behavior below ~770px).
    expect(layout.rectSize).toBe(12)
    expect(layout.width).toBe(770)
    expect(layout.width).toBeGreaterThan(containerWidth)
  })

  test('falls back to the minimum-size layout before the container width has been measured', () => {
    // Arrange — width is null on the first render, before the ResizeObserver fires.
    const unmeasuredWidth = null

    // Act
    const layout = calculateHeatmapLayout(
      unmeasuredWidth,
      WEEKS_IN_TRAILING_YEAR,
    )

    // Assert — a stable minimum-size layout avoids a layout jump on first paint.
    expect(layout.rectSize).toBe(12)
    expect(layout.width).toBe(770)
  })
})

test('a Sunday one local week later starts a second column even after a short day', () => {
  // Arrange
  vi.stubEnv('TZ', 'America/New_York')
  const start = new Date(2026, 2, 8, 0)
  const end = new Date(2026, 2, 15, 0)
  expect(start.getTimezoneOffset()).toBe(300)
  expect(end.getTimezoneOffset()).toBe(240)

  // Act
  const columns = getHeatmapWeekCount(start, end)

  // Assert
  expect(columns).toBe(2)
})

describe('Activity heatmap keyboard movement', () => {
  test.each([
    ['ArrowUp', '2026-12-29'],
    ['ArrowLeft', '2026-12-23'],
    ['Home', '2025-12-28'],
    ['End', '2026-12-30'],
  ])('%s moves from the newest day to %s', (key, expectedDay) => {
    // Act
    const nextDay = getNextHeatmapDay(
      key,
      '2026-12-30',
      '2025-12-28',
      '2026-12-30',
    )

    // Assert
    expect(nextDay).toBe(expectedDay)
  })

  test.each([
    ['ArrowDown', '2026-12-30'],
    ['ArrowRight', '2026-12-30'],
    ['ArrowUp', '2025-12-28'],
    ['ArrowLeft', '2025-12-31'],
  ])('%s stays on %s instead of leaving the year', (key, day) => {
    // Act
    const nextDay = getNextHeatmapDay(key, day, '2025-12-28', '2026-12-30')

    // Assert
    expect(nextDay).toBe(day)
  })

  test('other keys leave focus alone so page shortcuts keep working', () => {
    // Act
    const nextDay = getNextHeatmapDay(
      'PageDown',
      '2026-12-30',
      '2025-12-28',
      '2026-12-30',
    )

    // Assert
    expect(nextDay).toBeNull()
  })
})

// Value: protects=a phone and a tablet show every week of the year; fails_when=a week is missing, double or beside the screen; no_claim=the drawing, which QA checks.
test.each([
  ['a wide screen', 1180, 12, [53]],
  ['a tablet', 464, 12, [27, 26]],
  ['a phone', 358, 16, [18, 18, 17]],
  ['a small phone', 288, 16, [14, 14, 14, 11]],
  ['no measurement yet', null, 16, [53]],
])('on %s the weeks stand in bands that fit', (_, width, cell, weeks) => {
  // Act
  const { bands, layout } = layOutBands(width, 53, cell)

  // Assert
  expect(bands.map((band) => band.weeks)).toEqual(weeks)
  expect(bands.map((band) => band.firstWeek)).toEqual(
    weeks.map((_week, index) => index * weeks[0]!),
  )
  if (width) expect(layout.width).toBeLessThanOrEqual(width)
})
