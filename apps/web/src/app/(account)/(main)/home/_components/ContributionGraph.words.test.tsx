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

// Value: protects=nobody takes another year for this one; fails_when=an earlier year loses its dates when the connection goes; no_claim=the measures, which browser QA covers.
test('without a connection an earlier year keeps its dates', () => {
  // Arrange
  const years = { back: 1, hasEarlier: false, onChange: vi.fn() }

  // Act
  render(
    <ContributionGraph
      activity={{ ...ACTIVITY, isPaused: true }}
      years={years}
    />,
  )

  // Assert
  expect(
    screen.getByText(/^December 31, 2025 – .*\. You are offline\.$/),
  ).toBeVisible()
})

test('without a connection a new account reads that its empty year is the last one that loaded', () => {
  // Act
  render(
    <ContributionGraph
      activity={{
        ...ACTIVITY,
        dataByDate: new Map(),
        total: 0,
        isPaused: true,
      }}
      isNewAccount
    />,
  )

  // Assert
  expect(
    screen.getByText('You are offline. This is your year as it last loaded.'),
  ).toBeVisible()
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

test('beside one category, "found or not" stands behind its name', () => {
  // Arrange
  window.history.replaceState(null, '', '/home?category=1&search=bank')

  // Act
  render(
    <ContributionGraph
      activity={ACTIVITY}
      categories={[{ id: 1, name: 'Work', color: 'blue', parentId: null }]}
    />,
  )

  // Assert
  expect(screen.getByTitle('Work')).toHaveTextContent(
    '0 finished lines in Work, found or not',
  )
})

test.each([['?period=all'], ['?search=%20']])(
  'an address with %s narrows nothing, and Activity says nothing about it',
  (query) => {
    // Arrange
    window.history.replaceState(null, '', `/home${query}`)

    // Act
    render(<ContributionGraph activity={ACTIVITY} />)

    // Assert
    expect(screen.getByText('2 finished lines')).toBeVisible()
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

// Value: protects=the legend explains only what stands there; fails_when=it names a fullest day, and no day has the ring; no_claim=which day is the fullest.
test('the legend names the fullest day only when a day has the ring', () => {
  // Act: a month with one day of lines has no fullest one.
  const { rerender } = render(<ContributionGraph activity={ACTIVITY} />)

  // Assert
  expect(screen.queryByText('Fullest day of the month')).toBeNull()

  // Act
  rerender(
    <ContributionGraph
      activity={{
        ...ACTIVITY,
        dataByDate: new Map([
          ...ACTIVITY.dataByDate,
          ['2026-12-29', { date: '2026-12-29', count: 1, categories: [] }],
        ]),
      }}
    />,
  )

  // Assert
  expect(screen.getByText('Fullest day of the month')).toBeVisible()
})

// Value: protects=a new account reads what it sees; fails_when=the legend explains a fullest day, or leaves out the pale days that are all of its year; no_claim=the steps of a new account.
test('the legend of an empty year explains its pale days and no fullest day', () => {
  // Act
  render(
    <ContributionGraph
      activity={{ ...ACTIVITY, dataByDate: new Map(), total: 0 }}
      isNewAccount
    />,
  )

  // Assert
  expect(screen.getByText('Before your first line')).toBeVisible()
  expect(screen.queryByText('Fullest day of the month')).toBeNull()
})
