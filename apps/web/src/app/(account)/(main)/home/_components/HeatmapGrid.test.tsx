import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import type { HeatmapDay } from '@/hooks/useHeatmapData'

import { HeatmapGrid } from './HeatmapGrid'

const DAYS = new Map<string, HeatmapDay>([
  ['2026-12-31', { date: '2026-12-31', count: 5, categories: [] }],
  ['2026-12-02', { date: '2026-12-02', count: 1, categories: [] }],
])
const onSelectDay = vi.fn()

/** Draws the year that ends on December 31, 2026 in the smallest size. */
function renderYear(startDay?: string) {
  return render(
    <HeatmapGrid
      firstMonday="2025-12-29"
      firstDay="2026-01-01"
      lastDay="2026-12-31"
      dataByDate={DAYS}
      startDay={startDay}
      layout={{ rectSize: 12, space: 2, width: 770, height: 118 }}
      tabStopDay="2026-12-31"
      onSelectDay={onSelectDay}
      onFocusDay={vi.fn()}
    />,
  )
}

afterEach(() => {
  cleanup()
  onSelectDay.mockClear()
  Reflect.deleteProperty(SVGElement.prototype, 'clientWidth')
})

// Value: protects=the newest months for people who ask for reduced motion; fails_when=the number of days follows a width that the browser reports while the card still changes its size; no_claim=the real width, which browser QA covers.
test('the whole year is there although the browser still reports the old, narrow width', () => {
  // Arrange — 500px has room for 36 of the 53 weeks. The test DOM has no width of its own.
  Object.defineProperty(SVGElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 500,
  })

  // Act
  const { container } = renderYear()

  // Assert
  expect(container.querySelectorAll('[data-day]')).toHaveLength(365)
  expect(
    screen.getByLabelText('December 31, 2026, 5 finished lines'),
  ).toBeVisible()
})

// Value: protects=reading the grid; fails_when=a month has no name, or a short first month pushes its name into the next one; no_claim=where the names stand.
test('every month of the year has its name once, in order', () => {
  // Arrange / Act
  const { container } = renderYear()

  // Assert
  const names = Array.from(container.querySelectorAll('text'), (text) =>
    text.textContent?.trim(),
  )
  expect(names).toEqual([
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
    'Mon',
    'Wed',
    'Fri',
  ])
})

// Value: protects=opening a day with one tap; fails_when=the first tap only shows a tooltip; no_claim=how a real finger hits a cell.
test('a tap opens the day without a tooltip, and a mouse shows its date first', async () => {
  // Arrange
  renderYear()
  const day = screen.getByLabelText('December 2, 2026, 1 finished line')

  // Act
  fireEvent.pointerEnter(day, { pointerType: 'touch' })
  fireEvent.click(day)

  // Assert
  expect(onSelectDay).toHaveBeenCalledExactlyOnceWith('2026-12-02')
  expect(screen.queryByRole('tooltip')).toBeNull()

  // Act
  fireEvent.pointerEnter(day, { pointerType: 'mouse' })

  // Assert
  expect(await screen.findByRole('tooltip')).toHaveTextContent(
    'December 2, 20261 finished line, quiet day',
  )
})

// Value: protects=knowing which empty day the pointer is on; fails_when=a rest day shows no date; no_claim=none beyond protects.
test('a rest day names its date in the tooltip', async () => {
  // Arrange
  renderYear()

  // Act
  fireEvent.pointerEnter(screen.getByLabelText('December 3, 2026, rest day'), {
    pointerType: 'mouse',
  })

  // Assert
  expect(await screen.findByRole('tooltip')).toHaveTextContent(
    'December 3, 2026rest day',
  )
})

// Value: protects=nobody is told that they rested before they had CoreLive; fails_when=the days before the first line are called rest days; no_claim=how pale they are.
test('days before the first line of the account are no rest days', () => {
  // Arrange / Act
  renderYear('2026-12-02')

  // Assert
  expect(
    screen.getByLabelText('December 1, 2026, before your first line'),
  ).toBeVisible()
  expect(screen.getByLabelText('December 3, 2026, rest day')).toBeVisible()
})

// Value: protects=the ring says something; fails_when=the first day of a month with a line is called its fullest; no_claim=months that are over (calcMonthlyMaxDates.test.ts).
test('the only day of a month with a line has no ring, and with a second one the fullest has', () => {
  // Arrange
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 31, 21))
  const draw = (days: Map<string, HeatmapDay>) =>
    render(
      <HeatmapGrid
        firstMonday="2026-12-28"
        firstDay="2026-12-28"
        lastDay="2026-12-31"
        dataByDate={days}
        layout={{ rectSize: 12, space: 2, width: 770, height: 118 }}
        tabStopDay="2026-12-31"
        onSelectDay={onSelectDay}
        onFocusDay={vi.fn()}
      />,
    ).container.querySelectorAll('circle').length
  const today = { date: '2026-12-31', count: 5, categories: [] }

  // Act
  const ringsAlone = draw(new Map([['2026-12-31', today]]))
  cleanup()
  vi.setSystemTime(new Date(2027, 0, 1, 0, 1))
  const ringsAfterMidnight = draw(new Map([['2026-12-31', today]]))
  cleanup()
  const ringsWithAnother = draw(
    new Map([
      ['2026-12-31', today],
      ['2026-12-29', { date: '2026-12-29', count: 1, categories: [] }],
    ]),
  )
  vi.useRealTimers()

  // Assert
  expect(ringsAlone).toBe(0)
  expect(ringsAfterMidnight).toBe(0)
  expect(ringsWithAnother).toBe(1)
})
