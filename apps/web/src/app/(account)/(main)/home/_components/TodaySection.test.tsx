import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { PageHelp } from '@/app/(account)/(main)/_components/PageHelp'
import type { HeatmapDay } from '@/hooks/useHeatmapData'

import { TodaySection, useToday } from './TodaySection'

const { journal } = vi.hoisted(() => ({ journal: vi.fn() }))
vi.mock('@/lib/orpc/create-client', () => ({
  createClient: () => ({ completed: { journal } }),
}))
vi.mock('@/hooks/useClerkQueryReady', () => ({
  useClerkQueryReady: () => true,
}))
vi.mock('@/hooks/useLocalDayKey', () => ({
  useLocalDayKey: () => '2026-12-31',
}))

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

afterEach(() => {
  cleanup()
  journal.mockReset()
  window.history.replaceState(null, '', '/')
})

/** Builds journal entries of one day, the newest first.
 * @example linesOn('2026-12-31', ['Buy milk'])
 */
function linesOn(day: string, titles: string[]) {
  return titles.map((title, index) => ({
    source: 'completed',
    id: index + 1,
    title,
    completedAt: new Date(`${day}T${20 - index}:00:00`),
    category: { id: 1, name: 'Home', color: 'green', parent: null },
  }))
}

/** Reads today the way the Dashboard does. */
function Today({
  activity,
  onOpenDay,
}: {
  activity: Parameters<typeof useToday>[0]
  onOpenDay: (day: string) => void
}) {
  return (
    <TodaySection
      today={useToday(activity)}
      onOpenDay={onOpenDay}
      categories={[{ id: 1, name: 'Home', color: 'green' }]}
    />
  )
}

/** Shows the section with a year that says how many lines each day has.
 * @example renderToday({ '2026-12-31': 7 })
 */
function renderToday(
  counts: Record<string, number>,
  lastReceivedAt: string | null = null,
) {
  const onOpenDay = vi.fn()
  const days = Object.entries(counts).map(
    ([date, count]): [string, HeatmapDay] => [
      date,
      { date, count, categories: [] },
    ],
  )
  const activity = {
    dataByDate: new Map(days),
    total: days.reduce((sum, [, { count }]) => sum + count, 0),
    hasData: true,
    isCurrentDay: true,
    lastReceivedAt,
    firstDay: null,
  } as unknown as ComponentProps<typeof Today>['activity']
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <PageHelp />
      <Today activity={activity} onOpenDay={onOpenDay} />
    </QueryClientProvider>,
  )
  return onOpenDay
}

// Value: protects=the evening question "what did I finish today" is answered first and in full; fails_when=a line of yesterday counts, the number is cut to the loaded rows, or the rest cannot be reached; no_claim=the numbers of the server.
test('today shows the five newest lines, the true number, and a way to all of them', async () => {
  // Arrange
  journal.mockResolvedValue({
    entries: [
      ...linesOn('2026-12-31', ['Six', 'Five', 'Four', 'Three', 'Two', 'One']),
      ...linesOn('2026-12-30', ['Line of yesterday']),
    ],
    total: 40,
    nextOffset: null,
    hasMore: false,
  })

  // Act
  const onOpenDay = renderToday({ '2026-12-31': 7, '2026-12-30': 1 })

  // Assert
  expect(await screen.findByText('7 finished lines')).toBeVisible()
  expect(screen.getByText('very full day')).toBeVisible()
  expect(screen.getByText('(7 or more lines)')).toBeVisible()
  const lines = within(screen.getByRole('list')).getAllByRole('listitem')
  expect(lines).toHaveLength(5)
  expect(lines[0]).toHaveTextContent('Six')
  expect(screen.queryByText('Line of yesterday')).toBeNull()

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Show all 7' }))

  // Assert
  expect(onOpenDay).toHaveBeenCalledWith('2026-12-31')
})

// Value: protects=a day without a line is no reproach; fails_when=the empty day looks broken or the last day with a line cannot be opened; no_claim=other wording.
test('a day without a finished line stays open and leads to the last day with one', async () => {
  // Arrange
  journal.mockResolvedValue({
    entries: linesOn('2026-12-29', ['Water the plants']),
    total: 1,
    nextOffset: null,
    hasMore: false,
  })

  // Act
  const onOpenDay = renderToday({ '2026-12-29': 1 })

  // Assert
  expect(await screen.findByText('Nothing finished yet today')).toBeVisible()
  expect(
    screen.getByText(
      /^The day is still open\. Your last finished line is from Tuesday, December 29, 2026\./,
    ),
  ).toBeVisible()

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Open that day' }))

  // Assert
  expect(onOpenDay).toHaveBeenCalledWith('2026-12-29')
})

// Value: protects=a new account learns the three steps that bring the first line here; fails_when=an empty account sees only empty charts; no_claim=the steps inside the Mac app.
test('a new account sees how the first finished line gets here', async () => {
  // Arrange: a category is chosen, and there is nothing to choose from yet.
  window.history.replaceState(null, '', '/home?category=1')
  journal.mockResolvedValue({
    entries: [],
    total: 0,
    nextOffset: null,
    hasMore: false,
  })

  // Act
  renderToday({})

  // Assert
  expect(
    await screen.findByText('Your first finished line shows up here.'),
  ).toBeVisible()
  expect(screen.getAllByRole('listitem')).toHaveLength(3)
  expect(
    screen.getByRole('link', {
      name: 'Get CoreLive for Mac (opens in a new tab)',
    }),
  ).toHaveAttribute('href', '/download')
  expect(screen.queryByText('in all categories')).toBeNull()
})

// Value: protects=a failed read is no empty day; fails_when=the failure reads as "nothing finished" or cannot be tried again; no_claim=the cause.
test('a failed read says so and Retry brings today back', async () => {
  // Arrange
  journal.mockRejectedValueOnce(new Error('Network error'))
  renderToday({})
  expect(
    await screen.findByText('Today could not load. Nothing was changed.'),
  ).toBeVisible()
  expect(screen.queryByText('Nothing finished yet today')).toBeNull()
  journal.mockResolvedValue({
    entries: linesOn('2026-12-31', ['Back again']),
    total: 1,
    nextOffset: null,
    hasMore: false,
  })

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Retry today' }))

  // Assert
  expect(await screen.findByText('Back again')).toBeVisible()
  expect(screen.getByText('1 finished line')).toBeVisible()
})

// Value: protects=a Mac that fell silent is noticed with a next step; fails_when=the page only names the old day, or the step does not show the answer; no_claim=why the Mac is silent.
test('a Mac that sent nothing for more than 7 days leads to the answer in Help', async () => {
  // Arrange
  const user = userEvent.setup()
  journal.mockResolvedValue({
    entries: linesOn('2026-12-23', ['Water the plants']),
    total: 1,
    nextOffset: null,
    hasMore: false,
  })
  renderToday({ '2026-12-23': 1 }, new Date(2026, 11, 23, 20).toISOString())
  expect(await screen.findByText('Nothing finished yet today')).toBeVisible()

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Why do my lines not arrive?' }),
  )

  // Assert
  const help = screen.getByRole('dialog', { name: 'Help' })
  expect(
    within(help).getByText(/^Look at Settings ▸ Account in CoreLive/),
  ).toBeVisible()
  expect(
    within(help).getByText('Why do my lines not arrive?').closest('summary'),
  ).toHaveFocus()
})

test('a quiet week alone raises no question about the Mac', async () => {
  // Arrange
  journal.mockResolvedValue({
    entries: linesOn('2026-12-24', ['Water the plants']),
    total: 1,
    nextOffset: null,
    hasMore: false,
  })

  // Act
  renderToday({ '2026-12-24': 1 }, new Date(2026, 11, 24, 8).toISOString())

  // Assert
  expect(await screen.findByText(/Your Mac last sent a line on/)).toBeVisible()
  expect(
    screen.queryByRole('button', { name: 'Why do my lines not arrive?' }),
  ).toBeNull()
})

// Value: protects=nobody takes the lines of Today for the ones of the chosen category; fails_when=Today has every category beside an Activity and a Journal of one, without a word; no_claim=the other two parts.
test.each([
  ['?category=1', true],
  ['', false],
  // The category is gone, so the page shows all of them anyway.
  ['?category=7', false],
])(
  'at the address "%s", Today says that it has all categories: %s',
  async (search, isSaid) => {
    // Arrange
    window.history.replaceState(null, '', `/home${search}`)
    journal.mockResolvedValue({
      entries: linesOn('2026-12-31', ['Buy milk']),
      total: 1,
      hasMore: false,
    })

    // Act
    renderToday({ '2026-12-31': 1 })

    // Assert
    expect(await screen.findByText('Buy milk')).toBeVisible()
    expect(screen.queryAllByText('in all categories')).toHaveLength(
      isSaid ? 1 : 0,
    )
  },
)
