import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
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
  vi.spyOn(Element.prototype, 'scrollIntoView').mockReturnValue()
})
afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

test('one Tab stop reaches the newest day and arrow keys walk back a week', async () => {
  // Arrange
  render(<ContributionGraph activity={ACTIVITY} />)
  const grid = screen.getByLabelText(/Activity by day/)
  expect(grid).toHaveAttribute('role', 'group')
  const newestDay = within(grid).getByLabelText(
    'December 30, 2026, 2 finished lines',
  )
  expect(grid.querySelectorAll('[tabindex="0"]')).toHaveLength(1)

  // Act: the switch between the year and the last days comes first.
  await userEvent.tab()
  expect(screen.getByRole('radio', { name: 'Year' })).toHaveFocus()
  await userEvent.tab()
  expect(newestDay).toHaveFocus()
  fireEvent.keyDown(newestDay, { key: 'ArrowLeft' })

  // Assert
  const weekBefore = within(grid).getByLabelText(
    'December 23, 2026, 1 finished line',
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
  const newestDay = screen.getByLabelText('December 30, 2026, 2 finished lines')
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

// Value: protects=lines older than a year can be reached; fails_when=the buttons are missing, go the wrong way or offer a year without lines; no_claim=the days that the server sends for that year.
test('the buttons beside Activity go to the year before and back', async () => {
  // Arrange
  const onChange = vi.fn()
  const { rerender } = render(
    <ContributionGraph
      activity={ACTIVITY}
      years={{ back: 0, hasEarlier: true, onChange }}
    />,
  )

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Earlier year' }))

  // Assert
  expect(onChange).toHaveBeenLastCalledWith(1)

  // Act
  rerender(
    <ContributionGraph
      activity={ACTIVITY}
      years={{ back: 1, hasEarlier: false, onChange }}
    />,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Earlier year' }))
  await userEvent.click(screen.getByRole('button', { name: 'Later year' }))

  // Assert: nothing is before the first line, so only the way back does something.
  expect(onChange).toHaveBeenCalledTimes(2)
  expect(onChange).toHaveBeenLastCalledWith(0)
})

// Value: protects=the keyboard after a retry that worked; fails_when=its button goes away and the next Tab starts at the top of the page; no_claim=the request itself.
test('after a retry that worked the focus is on the heading of Activity', async () => {
  // Arrange: the button is gone before the answer is looked at, like on the page.
  const failed = { ...ACTIVITY, hasData: false, isError: true, total: 0 }
  const { rerender } = render(<ContributionGraph activity={failed} />)
  const refetch = vi.fn(async () => {
    rerender(<ContributionGraph activity={ACTIVITY} />)
    return { isSuccess: true }
  })
  rerender(
    <ContributionGraph
      activity={{ ...failed, refetch } as unknown as typeof ACTIVITY}
    />,
  )

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Retry activity' }))

  // Assert
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Activity' })).toHaveFocus(),
  )
})

// Value: protects=a day that had lines is never called a rest day; fails_when=Activity shows one category and names days by its part of the lines; no_claim=the colors, which count the same part.
test('beside one category, a day without its lines is no rest day', () => {
  // Arrange: December 30 has two lines of Work and none of Health.
  window.history.replaceState(null, '', '/home?category=2')
  const work = { id: 1, name: 'Work', color: 'blue', count: 2, parentId: null }
  render(
    <ContributionGraph
      activity={{
        ...ACTIVITY,
        dataByDate: new Map([
          ['2026-12-30', { date: '2026-12-30', count: 2, categories: [work] }],
        ]),
      }}
      categories={[
        { id: 1, name: 'Work', color: 'blue', parentId: null },
        { id: 2, name: 'Health', color: 'green', parentId: null },
      ]}
    />,
  )

  // Assert
  expect(
    screen.getByLabelText('December 30, 2026, no finished line in Health'),
  ).toBeVisible()
  expect(screen.queryByLabelText(/rest day/)).toBeNull()
  expect(screen.queryByText('rest day')).toBeNull()
})

// Value: protects=the way back from one category where its number stands; fails_when=Activity names a category and only the Journal far below can leave it; no_claim=the lines that the Journal loads then.
test('"All categories" beside Activity goes back to all categories and keeps the focus in Activity', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?search=milk&category=1')
  render(
    <ContributionGraph
      activity={ACTIVITY}
      categories={[{ id: 1, name: 'Work', color: 'blue', parentId: null }]}
    />,
  )

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'All categories' }))

  // Assert
  expect(window.location.search).toBe('?search=milk')
  expect(screen.getByRole('heading', { name: 'Activity' })).toHaveFocus()
})
