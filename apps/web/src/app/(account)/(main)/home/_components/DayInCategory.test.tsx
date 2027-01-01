import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { HeatmapDay, useHeatmapData } from '@/hooks/useHeatmapData'
import type { DayDetailTask } from '@/server/schemas/completed'

import { ContributionGraph } from './ContributionGraph'
import { openDay } from './openDay'

const { dayDetail } = vi.hoisted(() => ({ dayDetail: vi.fn() }))
vi.mock('@/lib/orpc/create-client', () => ({
  createClient: () => ({ completed: { dayDetail } }),
}))
vi.mock('@/hooks/useClerkQueryReady', () => ({
  useClerkQueryReady: () => true,
}))
vi.mock('@/hooks/useLocalDayKey', () => ({
  useLocalDayKey: () => '2026-12-31',
}))
/** What the router of Next.js knows of the address. It misses each step that has its own mark already. */
const router = vi.hoisted(() => ({
  search: '',
  listeners: new Set<() => void>(),
}))
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react')
  const subscribe = (onChange: () => void) => {
    router.listeners.add(onChange)
    return (): void => void router.listeners.delete(onChange)
  }
  return {
    useSearchParams: () =>
      new URLSearchParams(useSyncExternalStore(subscribe, () => router.search)),
  }
})
/** The router reads the address anew, as after Back and after every step without its mark. */
const followAddress = (): void => {
  router.search = window.location.search
  for (const listener of router.listeners) listener()
}

const READING = { id: 2, name: 'Reading', color: 'green', parent: null }
const NOVELS = { id: 3, name: 'Novels', color: 'green', parent: READING }
const WORK = { id: 1, name: 'Work', color: 'blue', parent: null }
const CATEGORIES = [
  { id: 1, name: 'Work', color: 'blue' as const, parentId: null },
  { id: 2, name: 'Reading', color: 'green' as const, parentId: null },
  { id: 3, name: 'Novels', color: 'green' as const, parentId: 2 },
]

/** What was finished on each day. */
const LINES: Record<
  string,
  readonly [string, NonNullable<DayDetailTask['category']>][]
> = {
  '2026-12-31': [
    ['Answer the mails', WORK],
    ['Read 20 pages', NOVELS],
    ['Plan the week', WORK],
  ],
  '2026-12-30': [['Return the books', READING]],
  '2026-12-29': [['Clean up the folder', WORK]],
}

/** The year with the days of {@link LINES}. */
const ACTIVITY = {
  dataByDate: new Map(
    Object.entries(LINES).map(([date, lines]): [string, HeatmapDay] => [
      date,
      {
        date,
        count: lines.length,
        categories: lines.map(([, category]) => ({ ...category, count: 1 })),
      },
    ]),
  ),
  total: 5,
  hasData: true,
  throughDate: '2026-12-31',
  firstDay: '2026-12-01',
  isCurrentDay: true,
  isLoading: false,
  isError: false,
  isPaused: false,
  isFetching: false,
  refetch: vi.fn(),
} as unknown as ReturnType<typeof useHeatmapData>

function renderYear(): void {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ContributionGraph activity={ACTIVITY} categories={CATEGORIES} />
    </QueryClientProvider>,
  )
}

/** The words of the lines in the open day, from top to bottom. */
const linesOfDay = (): (string | null)[] =>
  within(screen.getByRole('list', { name: 'Finished lines of this day' }))
    .getAllByRole('listitem')
    .map(
      (row) => row.querySelector('[data-line-text]')?.textContent ?? row.title,
    )

beforeEach(() => {
  // As the router of Next.js does it: it marks every step, and does not hear one that has the mark already.
  for (const way of ['pushState', 'replaceState'] as const) {
    const write = window.history[way].bind(window.history)
    vi.spyOn(window.history, way).mockImplementation((state, _, url) => {
      if (state?.__NA) {
        write(state, '', url)
        return
      }
      write({ ...state, __NA: true }, '', url)
      followAddress()
    })
  }
  window.addEventListener('popstate', followAddress)
  vi.spyOn(Element.prototype, 'scrollIntoView').mockReturnValue()
  dayDetail.mockImplementation(async ({ date }: { date: string }) => {
    const tasks = (LINES[date] ?? []).map(([title, category], index) => ({
      source: 'completed',
      id: index + 1,
      title,
      completedAt: new Date(`${date}T${20 - index}:00:00`),
      category,
    }))
    return { date, count: tasks.length, tasks, categories: [] }
  })
})

afterEach(() => {
  cleanup()
  window.removeEventListener('popstate', followAddress)
  vi.restoreAllMocks()
  dayDetail.mockReset()
  window.history.replaceState(null, '', '/')
})

// Value: protects=a day shows what its square counted; fails_when=a press on "1 finished line in Reading" opens every category without a word, or the other lines cannot be reached; no_claim=how the window looks.
test('beside one category, a day opens with its lines and leads to the whole day and back', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?category=2')
  const user = userEvent.setup()
  renderYear()

  // Act
  await user.click(
    screen.getByLabelText('December 31, 2026, 1 finished line in Reading'),
  )

  // Assert
  expect(
    await screen.findByRole('dialog', { name: '1 finished line in Reading' }),
  ).toBeVisible()
  expect(await screen.findByText('Read 20 pages')).toBeVisible()
  expect(linesOfDay()).toEqual(['Read 20 pages'])
  expect(screen.getByText('3 finished lines on this day.')).toBeVisible()
  // The picture is one of a whole day.
  expect(screen.queryByRole('button', { name: 'Save as image' })).toBeNull()

  // Act
  await user.click(screen.getByRole('button', { name: 'Show all 3' }))

  // Assert
  expect(screen.getByRole('dialog', { name: 'good day' })).toBeVisible()
  expect(linesOfDay()).toEqual([
    'Answer the mails',
    'Read 20 pages',
    'Plan the week',
  ])
  expect(screen.getByRole('button', { name: 'Save as image' })).toBeVisible()
  expect(window.location.search).toBe('?category=2&date=2026-12-31&whole=1')

  // Act
  await user.click(screen.getByRole('button', { name: 'Only Reading' }))

  // Assert
  expect(linesOfDay()).toEqual(['Read 20 pages'])
})

// Value: protects=nothing is hidden without a word; fails_when=a day says that there is more to show when there is not; no_claim=days of several categories.
test('beside one category, a day with its lines only is shown like any other', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?category=2&date=2026-12-30')

  // Act
  renderYear()

  // Assert
  expect(await screen.findByRole('dialog', { name: 'quiet day' })).toBeVisible()
  expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Only Reading' })).toBeNull()
})

test('beside one category, a day without its lines says so and shows the other line on request', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?category=2&date=2026-12-29')
  const user = userEvent.setup()
  renderYear()
  expect(
    await screen.findByRole('dialog', { name: 'no finished line in Reading' }),
  ).toBeVisible()
  expect(await screen.findByText('1 finished line on this day.')).toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: 'Show it' }))

  // Assert
  expect(linesOfDay()).toEqual(['Clean up the folder'])
})

// Value: protects=the choice stays while somebody goes through the days, and ends with the window; fails_when=each arrow hides the other lines again, or the next day that is opened is whole without a press; no_claim=the keys.
test('the whole day stays chosen from day to day, until the window closes', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?category=2')
  const user = userEvent.setup()
  renderYear()
  await user.click(
    screen.getByLabelText('December 31, 2026, 1 finished line in Reading'),
  )
  await user.click(await screen.findByRole('button', { name: 'Show all 3' }))

  // Act
  await user.click(screen.getByRole('button', { name: 'Previous day' }))
  await user.click(screen.getByRole('button', { name: 'Previous day' }))

  // Assert
  expect(await screen.findByText('Clean up the folder')).toBeVisible()
  expect(window.location.search).toBe('?category=2&date=2026-12-29&whole=1')

  // Act
  await user.click(screen.getByRole('button', { name: 'Close' }))

  // Assert
  await vi.waitFor(() => expect(window.location.search).toBe('?category=2'))
})

// Value: protects="Show all 3" of Today shows three lines; fails_when=the day follows a category that Today does not follow; no_claim=Today itself.
test('from Today, a day opens with every line also beside one category', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?category=2')
  renderYear()

  // Act
  openDay('2026-12-31', { isWhole: true })

  // Assert
  expect(await screen.findByText('Answer the mails')).toBeVisible()
  expect(linesOfDay()).toHaveLength(3)
})
