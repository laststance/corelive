import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, beforeAll, expect, test, vi } from 'vitest'

import type { HeatmapDay } from '@/hooks/useHeatmapData'

import { setActivityRange } from './activityRange'
import { RecentActivityCard } from './RecentActivityCard'

// The card loads its chart on demand. Loaded once here, a slow machine cannot use up a test's waiting time.
beforeAll(async () => import('./DailyCompletionsChart'))

afterEach(() => {
  setActivityRange('year')
  cleanup()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

// Value: protects=no word of the program stands on the page; fails_when=the heading writes "undefined" in the place of a number that it does not get; no_claim=the numbers below the heading.
test('beside one category, the heading of the last days names it and nothing else', () => {
  // Act
  render(
    <RecentActivityCard
      dataByDate={new Map()}
      throughDate="2026-10-01"
      categoryName="Work"
    />,
  )

  // Assert
  expect(screen.getByTitle('Work')).toHaveTextContent(/^in Work$/)
})

test('changing the period updates the dates, totals, and category breakdown together', () => {
  // Arrange
  const work = { id: 1, name: 'Work', color: 'blue' }
  const data = new Map<string, HeatmapDay>([
    [
      '2026-10-01',
      {
        date: '2026-10-01',
        count: 7,
        categories: [
          { ...work, count: 1, parent: null },
          { id: 2, name: 'CoreLive', color: 'blue', count: 3, parent: work },
          {
            id: 3,
            name: 'Client work',
            color: 'green',
            count: 2,
            parent: work,
          },
        ],
      },
    ],
    [
      '2026-09-12',
      { date: '2026-09-12', count: 3, categories: [{ ...work, count: 3 }] },
    ],
  ])
  render(<RecentActivityCard dataByDate={data} throughDate="2026-10-01" />)
  expect(screen.getByText('September 25, 2026')).toBeVisible()
  expect(screen.getByText('October 1, 2026')).toBeVisible()
  expect(screen.getByText('7', { selector: 'dd' })).toBeVisible()
  expect(screen.getByText('1', { selector: 'dd' })).toBeVisible()
  expect(
    screen.getByRole('button', {
      name: 'Work: 6 finished lines, show breakdown',
    }),
  ).toBeVisible()
  expect(screen.getByText('Unassigned')).toBeVisible()

  // Act
  fireEvent.click(screen.getByRole('radio', { name: '30 days' }))
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Work: 9 finished lines, show breakdown',
    }),
  )

  // Assert
  expect(screen.getByRole('radio', { name: '30 days' })).toBeChecked()
  expect(screen.getByRole('radio', { name: '7 days' })).not.toBeChecked()
  expect(screen.getByText('September 2, 2026')).toBeVisible()
  expect(screen.getByText('10', { selector: 'dd' })).toBeVisible()
  expect(screen.getByText('2', { selector: 'dd' })).toBeVisible()
  const breakdown = screen.getByRole('region', { name: 'Work breakdown' })
  expect(within(breakdown).getByText('CoreLive')).toBeVisible()
  expect(within(breakdown).getByText('3')).toBeVisible()
  expect(within(breakdown).getByText('Directly in Work')).toBeVisible()
  expect(within(breakdown).getByText('4')).toBeVisible()
})

test('a quiet 7-day window can switch to show older completions', () => {
  // Arrange
  const data = new Map<string, HeatmapDay>([
    ['2026-09-12', { date: '2026-09-12', count: 3, categories: [] }],
  ])
  render(<RecentActivityCard dataByDate={data} throughDate="2026-10-01" />)
  expect(screen.getByText('No finished lines in this period.')).toBeVisible()
  expect(screen.queryByText('Finished lines per day')).toBeNull()

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Open day' }))

  // Assert
  expect(window.location.search).toBe('?date=2026-10-01')

  // Act
  fireEvent.click(screen.getByRole('radio', { name: '30 days' }))

  // Assert
  expect(screen.getByText('Finished lines per day')).toBeVisible()
  expect(screen.getByText('3', { selector: 'dd' })).toBeVisible()
  expect(screen.queryByText('No finished lines in this period.')).toBeNull()
})

test('the native day selector adds the chosen date to the URL and preserves its existing query and fragment', () => {
  // Arrange
  window.history.replaceState(null, '', '/home?force=2026-10-01#journal')
  const data = new Map<string, HeatmapDay>([
    ['2026-09-30', { date: '2026-09-30', count: 2, categories: [] }],
  ])
  render(<RecentActivityCard dataByDate={data} throughDate="2026-10-01" />)
  expect(screen.getAllByRole('option')[0]).toHaveTextContent(
    'October 1, 2026 · Rest day',
  )
  expect(
    screen.getByRole('option', { name: 'September 30, 2026 · 2 finished' }),
  ).toBeVisible()

  // Act
  fireEvent.change(screen.getByRole('combobox', { name: 'Day to view' }), {
    target: { value: '2026-09-30' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Open day' }))

  // Assert
  expect(
    window.location.pathname + window.location.search + window.location.hash,
  ).toBe('/home?force=2026-10-01&date=2026-09-30#journal')
})

test('clicking a rest-day marker opens its date even when the day picker points elsewhere', async () => {
  // Arrange
  // recharts reads the chart size from clientWidth and clientHeight
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(480)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(160)
  const data = new Map<string, HeatmapDay>([
    ['2026-09-30', { date: '2026-09-30', count: 2, categories: [] }],
  ])
  render(<RecentActivityCard dataByDate={data} throughDate="2026-10-01" />)
  const marker = await screen.findByLabelText('Rest day, September 29, 2026')
  expect(screen.getByRole('combobox', { name: 'Day to view' })).toHaveValue(
    '2026-10-01',
  )
  expect(screen.queryByLabelText('Rest day, September 30, 2026')).toBeNull()

  // Act
  fireEvent.click(marker)

  // Assert
  expect(window.location.search).toBe('?date=2026-09-29')
})

// Value: protects=a day that is not over is never called a rest day; fails_when=the chart names today like a day that has passed; no_claim=the list of days, which says the same.
test('today without a line is still open in the chart', async () => {
  // Arrange
  vi.useFakeTimers({ now: new Date(2026, 9, 1, 12), toFake: ['Date'] })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(480)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(160)
  const data = new Map<string, HeatmapDay>([
    ['2026-09-30', { date: '2026-09-30', count: 2, categories: [] }],
  ])

  // Act
  render(<RecentActivityCard dataByDate={data} throughDate="2026-10-01" />)

  // Assert
  expect(
    await screen.findByLabelText('still open, October 1, 2026'),
  ).toBeInTheDocument()
  expect(screen.queryByLabelText('Rest day, October 1, 2026')).toBeNull()
  vi.useRealTimers()
})

test('adjacent rest days have separate tap targets in a narrow 30-day chart', async () => {
  // Arrange — a 320px viewport leaves 238px inside the mobile card.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(238)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(160)
  render(
    <RecentActivityCard
      throughDate="2026-10-01"
      dataByDate={
        new Map([
          ['2026-10-01', { date: '2026-10-01', count: 1, categories: [] }],
        ])
      }
    />,
  )

  // Act
  fireEvent.click(screen.getByRole('radio', { name: '30 days' }))

  // Assert
  const first = (
    await screen.findByLabelText('Rest day, September 2, 2026')
  ).querySelector('rect')!
  const next = screen
    .getByLabelText('Rest day, September 3, 2026')
    .querySelector('rect')!
  const firstWidth = Number(first.getAttribute('width'))
  const nextWidth = Number(next.getAttribute('width'))
  expect(firstWidth).toBeGreaterThan(0)
  expect(firstWidth).toBeLessThan(10)
  expect(nextWidth).toBeGreaterThan(0)
  const firstEnd = Number(first.getAttribute('x')) + firstWidth
  const nextStart = Number(next.getAttribute('x'))
  expect(nextStart - firstEnd).toBeCloseTo(0)
})

test('pressing the selected activity period again keeps that period on screen', () => {
  // Arrange
  render(<RecentActivityCard dataByDate={new Map()} throughDate="2026-10-01" />)
  expect(screen.getByText('September 25, 2026')).toBeVisible()

  // Act
  fireEvent.click(screen.getByRole('radio', { name: '7 days' }))

  // Assert
  expect(screen.getByRole('radio', { name: '7 days' })).toBeChecked()
  expect(screen.getByText('September 25, 2026')).toBeVisible()
})
