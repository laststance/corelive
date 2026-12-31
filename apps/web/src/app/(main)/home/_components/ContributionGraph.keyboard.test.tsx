import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { HeatmapDay, useHeatmapData } from '@/hooks/useHeatmapData'

import { ContributionGraph } from './ContributionGraph'

// Value: protects=every day opens without a mouse and closing it returns to the same day;
// fails_when=cells lose focus, names or Enter; no_claim=cell positions and real scrolling, which browser QA covers.
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}))
vi.mock('./DayDetailDialog', () => ({
  DayDetailDialog: ({ date }: { date: string | null }) =>
    date ? <div role="dialog" aria-label={date} /> : null,
}))

const DAYS = new Map<string, HeatmapDay>([
  ['2026-12-30', { date: '2026-12-30', count: 2, categories: [] }],
  ['2026-12-23', { date: '2026-12-23', count: 1, categories: [] }],
])

// A year is 371 buttons: finding one by its label is quick, by role takes seconds on a busy machine.

/** The loaded, up-to-date activity query as the Dashboard passes it. */
const ACTIVITY = {
  heatmapValues: [
    { date: '2026/12/30', count: 2 },
    { date: '2026/12/23', count: 1 },
  ],
  dataByDate: DAYS,
  total: 3,
  hasData: true,
  throughDate: '2026-12-30',
  isCurrentDay: true,
  isLoading: false,
  isError: false,
  isPaused: false,
  isFetching: false,
  refetch: vi.fn(),
} as unknown as ReturnType<typeof useHeatmapData>

beforeEach(() => {
  // The heatmap library draws one column per 14px of measured width.
  // The test DOM has no layout, so SVG elements report no width of their own.
  Object.defineProperty(SVGElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 1100,
  })
  vi.spyOn(Element.prototype, 'scrollIntoView').mockReturnValue()
})
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(SVGElement.prototype, 'clientWidth')
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

test('one Tab stop reaches the newest day and arrow keys walk back a week', async () => {
  // Arrange
  render(<ContributionGraph activity={ACTIVITY} />)
  const grid = screen.getByLabelText(/Activity by day/)
  expect(grid).toHaveAttribute('role', 'group')
  const newestDay = within(grid).getByLabelText(
    'December 30, 2026, 2 things done',
  )
  expect(grid.querySelectorAll('[tabindex="0"]')).toHaveLength(1)

  // Act
  await userEvent.tab()
  expect(newestDay).toHaveFocus()
  fireEvent.keyDown(newestDay, { key: 'ArrowLeft' })

  // Assert
  const weekBefore = within(grid).getByLabelText(
    'December 23, 2026, 1 thing done',
  )
  expect(weekBefore).toHaveFocus()
  expect(weekBefore).toHaveAttribute('tabindex', '0')
  expect(newestDay).toHaveAttribute('tabindex', '-1')
})

test('Enter opens the focused day, and an empty day is announced as a rest day', () => {
  // Arrange
  render(<ContributionGraph activity={ACTIVITY} />)
  const restDay = screen.getByLabelText('December 29, 2026, rest day')

  // Act
  fireEvent.keyDown(restDay, { key: 'Enter' })

  // Assert
  expect(screen.getByRole('dialog', { name: '2026-12-29' })).toBeVisible()
})

test('a shortcut with Command held does not move or open a day', () => {
  // Arrange
  render(<ContributionGraph activity={ACTIVITY} />)
  const newestDay = screen.getByLabelText('December 30, 2026, 2 things done')
  newestDay.focus()

  // Act
  fireEvent.keyDown(newestDay, { key: 'ArrowLeft', metaKey: true })
  fireEvent.keyDown(newestDay, { key: 'Enter', metaKey: true })

  // Assert
  expect(newestDay).toHaveFocus()
  expect(screen.queryByRole('dialog')).toBeNull()
})

// Value: protects=not calling a day a rest day when nobody asked the server about it; fails_when=the grid draws or reaches days before the 365 that the server counts; no_claim=which days the server sends (completed.integration.test.ts).
test.each([
  {
    throughDate: '2026-12-30',
    oldest: 'December 31, 2025, rest day',
    before: /^December 30, 2025/,
  },
  // A leap year: the same day of the year before is 366 days back.
  {
    throughDate: '2028-12-31',
    oldest: 'January 2, 2028, rest day',
    before: /^January 1, 2028/,
  },
])(
  'the grid through $throughDate starts at $oldest',
  ({ throughDate, oldest, before }) => {
    // Arrange
    render(<ContributionGraph activity={{ ...ACTIVITY, throughDate }} />)
    const grid = screen.getByLabelText(/Activity by day/)
    const newestDay = grid.querySelector(`[data-day="${throughDate}"]`)!

    // Act
    fireEvent.keyDown(newestDay, { key: 'Home' })

    // Assert
    expect(within(grid).getByLabelText(oldest)).toHaveFocus()
    expect(within(grid).queryByLabelText(before)).toBeNull()
    expect(grid.querySelectorAll('[data-day]')).toHaveLength(365)
  },
)
