import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { getLocalTodayIsoDate } from '@/lib/getLocalTodayIsoDate'
import { orpc } from '@/lib/orpc/client-query'

import { setActivityRange } from './activityRange'
import { Dashboard } from './Dashboard'
import { DASHBOARD_REFRESH_INTERVAL_MS } from './useDashboardFreshness'

const { heatmap, journal } = vi.hoisted(() => ({
  heatmap: vi.fn(),
  journal: vi.fn(),
}))
vi.mock('@/lib/orpc/create-client', () => ({
  createClient: () => ({
    // Each refresh names the day and the first answer of the page too.
    completed: { heatmap, journal, dayDetail: vi.fn() },
    category: { list: async () => ({ categories: [] }) },
    home: { bootstrap: vi.fn() },
  }),
}))
vi.mock('@/hooks/useClerkQueryReady', () => ({
  useClerkQueryReady: () => true,
}))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}))
vi.mock('./DayDetailDialog', () => ({ DayDetailDialog: () => null }))
vi.mock('./YearInReviewModal', () => ({ YearInReviewModal: () => null }))

const EMPTY_HEATMAP = {
  data: [],
  total: 0,
  streaks: { current: 0, longest: 0 },
}

/** A line from long ago: the account is not new, although its last year can be empty. */
const OLD_LINE = {
  id: 1,
  source: 'completed',
  title: 'Plant a tree',
  completedAt: new Date('2020-05-01T12:00:00.000Z'),
  category: null,
}

/** Switches Activity, which shows the year or the last days, never both. */
const showRange = (name: 'Year' | '30 days' | '7 days'): void => {
  fireEvent.click(screen.getByRole('radio', { name }))
}

beforeEach(() => {
  setActivityRange('year')
  journal
    .mockReset()
    .mockResolvedValue({ entries: [OLD_LINE], total: 1, hasMore: false })
  heatmap.mockReset().mockImplementation(async () => ({
    ...EMPTY_HEATMAP,
    throughDate: getLocalTodayIsoDate(),
  }))
})
afterEach(() => {
  cleanup()
  onlineManager.setOnline(true)
  window.history.replaceState(null, '', '/')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('refreshes the activity heatmap every 15 seconds while Home stays open', async () => {
  // Arrange
  vi.useFakeTimers()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )
  await act(async () => {})
  expect(heatmap).toHaveBeenCalledTimes(1)

  // Act
  await act(async () => {
    await vi.advanceTimersByTimeAsync(14_999)
  })
  expect(heatmap).toHaveBeenCalledTimes(1)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })

  // Assert
  expect(heatmap).toHaveBeenCalledTimes(2)

  // Act
  await act(async () => {
    await vi.advanceTimersByTimeAsync(15_000)
  })

  // Assert
  expect(heatmap).toHaveBeenCalledTimes(3)
  client.clear()
})

test('retrying a failed activity request shows an empty year only after the retry succeeds', async () => {
  // Arrange
  const firstRequest = Promise.withResolvers<never>()
  heatmap.mockReturnValueOnce(firstRequest.promise)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )
  expect(screen.getByText('Loading activity…')).toBeVisible()
  expect(screen.getByRole('region', { name: 'Journal' })).toBeVisible()
  await act(async () => firstRequest.reject(new Error('network down')))
  expect(await screen.findByText('Activity could not load.')).toBeVisible()
  expect(
    screen.queryByText('No finished lines in the last 365 days'),
  ).toBeNull()

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Retry activity' }))

  // Assert
  expect(
    await screen.findByText('No finished lines in the last 365 days'),
  ).toBeVisible()
  expect(heatmap).toHaveBeenCalledTimes(2)
  const activityCard = screen
    .getByRole('heading', { name: 'Activity' })
    .closest<HTMLElement>('section')!
  expect(
    within(activityCard).getByRole('link', { name: /Get CoreLive for Mac/ }),
  ).toBeVisible()
  expect(screen.getByRole('region', { name: 'Journal' })).toBeVisible()

  // Act
  showRange('7 days')

  // Assert
  expect(screen.getByRole('combobox', { name: 'Day to view' })).toBeVisible()
  client.clear()
})

/** Everything that waits for a new height of the page. The test browser draws nothing, so a test says when it grows. */
const pageWatchers = new Set<() => void>()
class PageWatcher {
  constructor(private readonly hear: () => void) {}
  observe(element: Element): void {
    if (element === document.body) pageWatchers.add(this.hear)
  }
  unobserve(): void {
    this.disconnect()
  }
  disconnect(): void {
    pageWatchers.delete(this.hear)
  }
}
/** Gives the page another height, as Activity does when it has its data. */
function growPage(): void {
  for (const hear of [...pageWatchers]) hear()
}

test.each(['failed', 'paused'])(
  'the journal link stays in view when a %s initial activity load recovers',
  async (initialState) => {
    // Arrange
    vi.stubGlobal('ResizeObserver', PageWatcher)
    window.history.replaceState(null, '', '/home#journal')
    heatmap.mockResolvedValue({
      data: [{ date: '2026-10-01', count: 1, categories: [] }],
      total: 1,
      streaks: { current: 0, longest: 1 },
      throughDate: getLocalTodayIsoDate(),
    })
    if (initialState === 'paused') onlineManager.setOnline(false)
    else heatmap.mockRejectedValueOnce(new Error('network down'))
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={client}>
        <Dashboard />
      </QueryClientProvider>,
    )
    expect(
      await screen.findByText(
        initialState === 'paused'
          ? 'Activity will load when you’re back online.'
          : 'Activity could not load.',
      ),
    ).toBeVisible()
    expect(
      screen.queryByText('No finished lines in the last 365 days'),
    ).toBeNull()
    expect(screen.getByRole('region', { name: 'Journal' })).toHaveFocus()
    expect(scrollIntoView).toHaveBeenCalledTimes(1)

    // Act
    await act(async () => {
      if (initialState === 'paused') onlineManager.setOnline(true)
      else
        await client.invalidateQueries({
          queryKey: orpc.completed.heatmap.key(),
        })
    })

    // Assert
    expect(await screen.findByText('1 finished line')).toBeVisible()
    growPage()
    expect(screen.getByRole('region', { name: 'Journal' })).toHaveFocus()
    expect(scrollIntoView).toHaveBeenCalledTimes(2)
    showRange('7 days')
    expect(screen.getByRole('combobox', { name: 'Day to view' })).toBeVisible()
    expect(screen.getByText(/^Last 7 days:/)).toBeVisible()
    vi.unstubAllGlobals()
    client.clear()
  },
)

test('an offline refresh marks a cached empty year until activity is up to date', async () => {
  // Arrange
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )
  expect(
    await screen.findByText('No finished lines in the last 365 days'),
  ).toBeVisible()

  // Act
  onlineManager.setOnline(false)
  void client.invalidateQueries({ queryKey: orpc.completed.heatmap.key() })

  // Assert
  expect(
    await screen.findByText(
      'You are offline. This is your year as it last loaded.',
    ),
  ).toBeVisible()
  expect(
    screen.queryByText('No finished lines in the last 365 days'),
  ).toBeNull()
  expect(
    screen.getByRole('heading', { name: 'Activity' }).parentElement,
  ).toHaveTextContent('0 finished lines')
  expect(heatmap).toHaveBeenCalledTimes(1)

  // Act — the last days say the same.
  showRange('7 days')

  // Assert
  expect(screen.queryByText('No finished lines in this period.')).toBeNull()
  expect(
    screen.getByText('These days are from the last time they loaded.'),
  ).toBeVisible()
  showRange('Year')

  // Act — reconnect to resume the paused refresh.
  await act(async () => onlineManager.setOnline(true))

  // Assert
  expect(
    await screen.findByText('No finished lines in the last 365 days'),
  ).toBeVisible()
  client.clear()
})

// Value: protects=an evening without a connection is no empty day; fails_when=Today says "Nothing finished yet today" beside an Activity that says "You are offline"; no_claim=how fast a browser notices a lost connection.
test('without a connection, Today says so at the same moment as Activity', async () => {
  // Arrange
  vi.useFakeTimers()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )
  await act(async () => vi.advanceTimersByTimeAsync(0))
  expect(screen.getByText('Nothing finished yet today')).toBeVisible()

  // Act
  onlineManager.setOnline(false)
  await act(async () =>
    vi.advanceTimersByTimeAsync(DASHBOARD_REFRESH_INTERVAL_MS + 100),
  )

  // Assert
  expect(
    screen.getByText('You are offline. This is your year as it last loaded.'),
  ).toBeVisible()
  expect(
    screen.getByText(
      'You are offline. Today shows up when you are back online.',
    ),
  ).toBeVisible()
  expect(screen.queryByText('Nothing finished yet today')).toBeNull()
  // A heading of the same height takes its place, so that the Journal does not jump up.
  expect(screen.getByText('Today is not up to date')).toBeVisible()

  // Act
  await act(async () => {
    onlineManager.setOnline(true)
    await vi.advanceTimersByTimeAsync(0)
  })

  // Assert
  expect(screen.getByText('Nothing finished yet today')).toBeVisible()
  client.clear()
})

// Value: protects=the same when Wi-Fi is there and the internet is not; fails_when=the journal is not asked because a year that could not be read looks unchanged; no_claim=the cause of the failure.
test('a lost connection that the browser does not notice is no empty day either', async () => {
  // Arrange
  vi.useFakeTimers()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )
  await act(async () => vi.advanceTimersByTimeAsync(0))
  expect(screen.getByText('Nothing finished yet today')).toBeVisible()
  heatmap.mockRejectedValue(new TypeError('Failed to fetch'))
  journal.mockRejectedValue(new TypeError('Failed to fetch'))

  // Act
  await act(async () =>
    vi.advanceTimersByTimeAsync(DASHBOARD_REFRESH_INTERVAL_MS + 100),
  )

  // Assert
  expect(
    screen.getByText(
      'Your year could not refresh. This is how it last loaded.',
    ),
  ).toBeVisible()
  expect(
    screen.getByText('Today could not load. Nothing was changed.'),
  ).toBeVisible()
  expect(screen.queryByText('Nothing finished yet today')).toBeNull()
  client.clear()
})

test('a Sunday recap dismissed without storage stays dismissed after a failed refresh and recovery', async () => {
  // Arrange
  vi.setSystemTime(new Date(2026, 9, 4, 12))
  vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
    throw new Error('Storage unavailable')
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Dismiss the Sunday recap until next week',
    }),
  )
  expect(screen.queryByText('A quiet Sunday recap')).toBeNull()

  // Act
  heatmap.mockRejectedValueOnce(new Error('network down'))
  await act(async () => {
    await client.invalidateQueries({ queryKey: orpc.completed.heatmap.key() })
  })
  expect(
    await screen.findByText(
      'Your year could not refresh. This is how it last loaded.',
    ),
  ).toBeVisible()
  showRange('7 days')
  expect(
    screen.getByText('These days are from the last time they loaded.'),
  ).toBeVisible()
  expect(screen.queryByText('No finished lines in this period.')).toBeNull()
  showRange('Year')
  fireEvent.click(screen.getByRole('button', { name: 'Retry activity' }))

  // Assert
  await waitFor(() =>
    expect(
      screen.getByText('No finished lines in the last 365 days'),
    ).toBeVisible(),
  )
  expect(screen.queryByText('A quiet Sunday recap')).toBeNull()
  client.clear()
})

test('an activity response started before midnight cannot confirm an empty new period', async ({
  onTestFinished,
}) => {
  // Arrange
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 9, 1, 23, 59, 58))
  const svgWidth = Object.getOwnPropertyDescriptor(
    SVGElement.prototype,
    'clientWidth',
  )
  Object.defineProperty(SVGElement.prototype, 'clientWidth', {
    configurable: true,
    value: 850,
  })
  onTestFinished(() => {
    if (svgWidth)
      Object.defineProperty(SVGElement.prototype, 'clientWidth', svgWidth)
    else Reflect.deleteProperty(SVGElement.prototype, 'clientWidth')
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 640, 160),
  )
  const oldSnapshot = {
    data: [{ date: '2026-09-25', count: 1, categories: [] }],
    total: 1,
    streaks: { current: 0, longest: 1 },
    throughDate: '2026-10-01',
  }
  const delayedRefresh = Promise.withResolvers<typeof oldSnapshot>()
  heatmap
    .mockResolvedValueOnce(oldSnapshot)
    .mockReturnValue(delayedRefresh.promise)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  const { container } = render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )
  await act(async () => vi.advanceTimersByTimeAsync(1))
  expect(container.querySelector('rect[data-date="2026/10/1"]')).toBeVisible()
  showRange('7 days')
  expect(screen.getByText('Finished lines per day')).toBeVisible()
  fireEvent(window, new Event('focus'))
  expect(heatmap).toHaveBeenCalledTimes(2)

  // Act — cross midnight while the previous day's request is still in flight.
  await act(async () => vi.advanceTimersByTimeAsync(2_000))

  // Assert
  expect(screen.queryByText('October 2, 2026')).toBeNull()
  expect(screen.queryByRole('option', { name: /October 2, 2026/ })).toBeNull()
  expect(screen.queryByText('No finished lines in this period.')).toBeNull()
  expect(
    screen.getByText('These days are from the last time they loaded.'),
  ).toBeVisible()
  showRange('Year')
  expect(container.querySelector('rect[data-date="2026/10/2"]')).toBeNull()
  expect(container.querySelector('rect[data-date="2026/10/1"]')).toBeVisible()

  // Act — receiving it today does not change the day that the response covers.
  await act(async () =>
    delayedRefresh.resolve({
      ...oldSnapshot,
      data: [],
      total: 0,
    }),
  )
  await act(async () => vi.advanceTimersByTimeAsync(1))

  // Assert
  expect(
    screen.getByRole('heading', { name: 'Activity' }).parentElement,
  ).toHaveTextContent('0 finished lines')
  expect(
    screen.queryByText('No finished lines in the last 365 days'),
  ).toBeNull()
  showRange('7 days')
  expect(screen.queryByText('No finished lines in this period.')).toBeNull()
  expect(
    screen.getByText('These days are from the last time they loaded.'),
  ).toBeVisible()

  // Act
  heatmap.mockResolvedValue({ ...EMPTY_HEATMAP, throughDate: '2026-10-02' })
  await act(async () =>
    vi.advanceTimersByTimeAsync(DASHBOARD_REFRESH_INTERVAL_MS),
  )

  // Assert
  expect(heatmap).toHaveBeenCalledTimes(3)
  expect(screen.getByText('No finished lines in this period.')).toBeVisible()
  expect(
    screen.getByRole('option', { name: 'October 2, 2026 · Still open' }),
  ).toBeVisible()
  expect(
    screen.queryByText('These days are from the last time they loaded.'),
  ).toBeNull()
  showRange('Year')
  expect(
    screen.getByText('No finished lines in the last 365 days'),
  ).toBeVisible()
  client.clear()
})

test('a restored activity snapshot without date coverage shows no rest days until refresh', async () => {
  // Arrange
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  client.setQueryData(
    orpc.completed.heatmap.key({
      input: { days: 365, timezone },
      type: 'query',
    }),
    {
      data: [{ date: '2026-10-01', count: 1, categories: [] }],
      total: 1,
      streaks: { current: 1, longest: 1 },
    },
  )
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )

  // Assert
  expect(screen.getByText('This is your year as it last loaded.')).toBeVisible()
  expect(screen.getByText('1 finished line')).toBeVisible()
  expect(screen.queryByText('Less')).toBeNull()
  expect(screen.queryByRole('combobox', { name: 'Day to view' })).toBeNull()

  // Act
  fireEvent(window, new Event('focus'))
  await screen.findByText('No finished lines in the last 365 days')
  showRange('7 days')

  // Assert
  expect(screen.getByText('No finished lines in this period.')).toBeVisible()
  expect(screen.getByRole('combobox', { name: 'Day to view' })).toBeVisible()
  client.clear()
})

// Value: protects=the review of a year has its first day too; fails_when=the last 365 days stand in for a year of 366 days, or for a year that is over; no_claim=the sums in the review.
test.each([
  ['the last day of a leap year', '2028-12-31', '2028-12-31', 366],
  ['January', '2027-01-15', '2026-12-31', 365],
])(
  'on %s, the review asks for the whole year and its button appears',
  async (_, today, through, days) => {
    // Arrange: the only line of the year is on a day that the last 365 days do not have.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${today}T12:00:00`) })
    const year = through.slice(0, 4)
    heatmap.mockImplementation(async (input: { through?: string }) => ({
      ...EMPTY_HEATMAP,
      firstDay: `${Number(year) - 1}-12-01`,
      throughDate: input.through ?? today,
      data: input.through
        ? [{ date: `${year}-01-01`, count: 1, categories: [] }]
        : [],
    }))
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    // Act
    render(
      <QueryClientProvider client={client}>
        <Dashboard />
      </QueryClientProvider>,
    )

    // Assert
    expect(
      await screen.findByRole('button', { name: 'Year in review' }),
    ).toBeVisible()
    expect(heatmap.mock.calls.map(([input]) => input)).toContainEqual(
      expect.objectContaining({ through, days }),
    )
    client.clear()
  },
)

// Value: protects=the first visit has one thing to do; fails_when=an account without a line sees zeros, a switch, or filters for nothing; no_claim=the words of the steps, which the test of Today has.
test('a new account sees the first steps and its empty year, and nothing to filter', async () => {
  // Arrange
  journal.mockResolvedValue({ entries: [], total: 0, hasMore: false })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  // Act
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )

  // Assert
  expect(
    await screen.findByText('Your first finished line shows up here.'),
  ).toBeVisible()
  expect(
    await screen.findByText('A day gets its color when you finish a line.'),
  ).toBeVisible()
  expect(screen.queryByRole('radio', { name: '7 days' })).toBeNull()
  expect(screen.queryByRole('search')).toBeNull()
  expect(
    screen.queryByText('No finished lines in the last 365 days'),
  ).toBeNull()
  client.clear()
})

// Value: protects=the days before today start right below today; fails_when=the lines of today stand on the page twice; no_claim=a filtered journal, which has every line.
test('the lines of today stand on the page once, and the journal goes on with the ones before', async () => {
  // Arrange
  const today = { ...OLD_LINE, id: 2, title: 'Water the plants' }
  journal.mockResolvedValue({
    entries: [{ ...today, completedAt: new Date() }, OLD_LINE],
    total: 2,
    hasMore: false,
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  // Act
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )

  // Assert
  expect(
    await within(screen.getByRole('region', { name: 'Journal' })).findByText(
      'Plant a tree',
    ),
  ).toBeVisible()
  expect(screen.getAllByText('Water the plants')).toHaveLength(1)
  client.clear()
})

// Value: protects=every loaded line is on the page, also on a day with many; fails_when=the sixth line of today is in neither part, which a person without a connection could not read; no_claim=the lines that are not loaded yet.
test('on a day with seven lines, Today has the five newest and the journal the other two', async () => {
  // Arrange
  const noon = new Date()
  noon.setHours(0, 30, 0, 0)
  const titles = ['one', 'two', 'three', 'four', 'five', 'six', 'seven']
  journal.mockResolvedValue({
    entries: titles.map((title, index) => ({
      ...OLD_LINE,
      id: 10 + index,
      title,
      completedAt: new Date(noon.getTime() - index * 60_000),
    })),
    total: 7,
    hasMore: false,
  })
  const today = getLocalTodayIsoDate()
  heatmap.mockResolvedValue({
    ...EMPTY_HEATMAP,
    throughDate: today,
    total: 7,
    data: [{ date: today, count: 7, categories: [] }],
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  // Act
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )

  // Assert
  const inJournal = within(
    await screen.findByRole('region', { name: 'Journal' }),
  )
  expect(await inJournal.findByText('six')).toBeVisible()
  expect(inJournal.getByText('seven')).toBeVisible()
  const inToday = within(screen.getByRole('region', { name: 'Today' }))
  for (const title of ['one', 'two', 'three', 'four', 'five'])
    expect(inToday.getByText(title)).toBeVisible()
  for (const title of titles) expect(screen.getAllByText(title)).toHaveLength(1)
  // The number beside the day fits the two rows below it.
  expect(inJournal.getByText('2 more finished lines')).toBeVisible()
  client.clear()
})

// Value: protects=the last days are the last days; fails_when=they count from an earlier year that was open before, and show zero; no_claim=the arrows themselves.
test('after a look at an earlier year, the last 7 days still have their lines', async () => {
  // Arrange: one line of today, and one of the year before.
  const today = getLocalTodayIsoDate()
  heatmap.mockImplementation(async (input: { through?: string }) => ({
    ...EMPTY_HEATMAP,
    firstDay: '2020-05-01',
    throughDate: input.through ?? today,
    total: 1,
    data: [{ date: input.through ?? today, count: 1, categories: [] }],
  }))
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Earlier year' }))

  // Act
  showRange('7 days')

  // Assert
  expect(screen.getAllByText('1', { selector: 'dd' })).toHaveLength(2)
  expect(screen.queryByText('No finished lines in this period.')).toBeNull()
  client.clear()
})

// Value: protects=Today is about every category, so its days are too; fails_when=beside Reading, "Open that day" opens a day that hides the lines of the others; no_claim=the window of the day.
test('beside one category, Today opens its last day whole', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?category=2')
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <Dashboard />
    </QueryClientProvider>,
  )

  // Act
  fireEvent.click(await screen.findByRole('button', { name: 'Open that day' }))

  // Assert
  expect(new URLSearchParams(window.location.search).get('whole')).toBe('1')
  client.clear()
})
