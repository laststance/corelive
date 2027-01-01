import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { HeatmapDay, useHeatmapData } from '@/hooks/useHeatmapData'

import { ContributionGraph } from './ContributionGraph'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}))
vi.mock('./DayDetailDialog', () => ({ DayDetailDialog: () => null }))

/** The loaded, up-to-date activity query as the Dashboard passes it. */
const ACTIVITY = {
  dataByDate: new Map<string, HeatmapDay>([
    ['2026-12-30', { date: '2026-12-30', count: 2, categories: [] }],
  ]),
  firstDay: '2025-06-01',
  total: 2,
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

// Value: protects=the year stays where it is when the connection goes; fails_when=a sentence about the connection comes in a row of its own and pushes the days down; no_claim=the measures, which browser QA covers.
test('without a connection the line below the heading says how old the year is', () => {
  // Arrange
  const { rerender } = render(<ContributionGraph activity={ACTIVITY} />)
  const line = screen.getByText(/^From .* until today\. Choose a day\.$/)

  // Act
  rerender(<ContributionGraph activity={{ ...ACTIVITY, isPaused: true }} />)

  // Assert
  expect(line).toHaveTextContent(
    'You are offline. This is your year as it last loaded.',
  )
  expect(screen.getAllByText(/as it last loaded/)).toHaveLength(1)
})

// Value: protects=two numbers on one page do not contradict each other; fails_when=the Journal shows 34 found lines and Activity counts 829 without a word; no_claim=the number of the Journal.
test.each([['?search=bank'], ['?period=week']])(
  'beside a Journal that is narrowed by %s, Activity says that it counts every line',
  (query) => {
    // Arrange
    window.history.replaceState(null, '', `/home${query}`)

    // Act
    render(<ContributionGraph activity={ACTIVITY} />)

    // Assert
    expect(screen.getByText('2 finished lines, found or not')).toBeVisible()
  },
)

// Value: protects=everything in the year has a name; fails_when=the paler days before the first line stand there without a word, or are explained when there are none; no_claim=the color itself.
test('the legend names the days before the first line only when the year has some', () => {
  // Act
  const { rerender } = render(<ContributionGraph activity={ACTIVITY} />)

  // Assert
  expect(screen.queryByText('Before your first line')).toBeNull()

  // Act
  rerender(
    <ContributionGraph activity={{ ...ACTIVITY, firstDay: '2026-11-02' }} />,
  )

  // Assert
  expect(screen.getByText('Before your first line')).toBeVisible()
})

// Value: protects=a new account reads only what it sees; fails_when=the legend explains the fullest day of a year without a line; no_claim=the steps of a new account.
test('the legend of an empty year explains no fullest day', () => {
  // Act
  render(
    <ContributionGraph
      activity={{ ...ACTIVITY, dataByDate: new Map(), total: 0 }}
      isNewAccount
    />,
  )

  // Assert
  expect(screen.getByText('full day')).toBeVisible()
  expect(screen.queryByText('Fullest day of the month')).toBeNull()
})
