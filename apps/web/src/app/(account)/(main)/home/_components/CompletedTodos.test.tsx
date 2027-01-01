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
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { getHomeJournalQueryKey } from '@/lib/query/homeBootstrapQueries'
import type { DayDetailTask } from '@/server/schemas/completed'

import { CompletedTodos } from './CompletedTodos'

vi.mock('next/navigation', async () => {
  const { useEffect, useMemo, useState } = await import('react')
  return {
    useSearchParams: () => {
      // As in Next.js, a render in between still gets the address from before.
      const [search, setSearch] = useState(() => window.location.search)
      useEffect(() => {
        const onChange = (): void => setSearch(window.location.search)
        window.addEventListener('popstate', onChange)
        return (): void => window.removeEventListener('popstate', onChange)
      }, [])
      return useMemo(() => new URLSearchParams(search), [search])
    },
  }
})

const { journal } = vi.hoisted(() => ({ journal: vi.fn() }))
vi.mock('@/lib/orpc/create-client', () => ({
  createClient: () => ({ completed: { journal } }),
}))
vi.mock('@/hooks/useClerkQueryReady', () => ({
  useClerkQueryReady: () => true,
}))
vi.mock('@/hooks/useLocalDayKey', () => ({
  useLocalDayKey: () => '2026-10-01',
}))

const CATEGORIES = [
  { id: 1, name: 'Work', color: 'blue' as const, parentId: null },
  { id: 2, name: 'CoreLive', color: 'blue' as const, parentId: 1 },
]

beforeEach(() => {
  const pushState = window.history.pushState.bind(window.history)
  // Next notifies useSearchParams subscribers about both pushState and traversal.
  vi.spyOn(window.history, 'pushState').mockImplementation((...args) => {
    pushState(...args)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
})

afterEach(() => {
  cleanup()
  onlineManager.setOnline(true)
  window.history.replaceState(null, '', '/')
  journal.mockReset()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('applies search only when submitted, keeps other URL parameters, and distinguishes no matches from empty history', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?date=2026-10-01&force=demo#top')
  const user = userEvent.setup()
  journal.mockResolvedValue({ entries: [], total: 0, hasMore: false })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Your year starts here')).toBeVisible()
  const input = screen.getByRole('searchbox', {
    name: 'Search finished lines',
  })

  // Act
  await user.type(input, '  Release_50%  ')
  expect(journal).toHaveBeenCalledTimes(1)
  expect(journal).toHaveBeenLastCalledWith(
    { limit: 10, offset: 0 },
    expect.anything(),
  )
  await user.keyboard('{Enter}')

  // Assert
  expect(await screen.findByText('No finished line matches')).toBeVisible()
  expect(screen.queryByText('Your year starts here')).toBeNull()
  expect(journal).toHaveBeenLastCalledWith(
    { limit: 10, offset: 0, search: 'Release_50%' },
    expect.anything(),
  )
  expect(input).toHaveValue('Release_50%')
  expect(input).toHaveFocus()
  const { hash, searchParams } = new URL(window.location.href)
  expect(searchParams.get('date')).toBe('2026-10-01')
  expect(searchParams.get('force')).toBe('demo')
  expect(searchParams.get('search')).toBe('Release_50%')
  expect(hash).toBe('#top')
  client.clear()
})

test('reopens a journal search from its URL and Clear resets search, category, and completion period', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?search=Release&date=2026-10-01')
  const user = userEvent.setup()
  journal.mockResolvedValue({ entries: [], total: 0, hasMore: false })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('No finished line matches')).toBeVisible()
  const input = screen.getByRole('searchbox', {
    name: 'Search finished lines',
  })
  expect(input).toHaveValue('Release')
  expect(journal).toHaveBeenLastCalledWith(
    { limit: 10, offset: 0, search: 'Release' },
    expect.anything(),
  )

  // Act
  await user.click(
    screen.getByRole('button', {
      name: 'Filter finished lines by period: All time',
    }),
  )
  await user.click(screen.getByRole('button', { name: 'This month' }))
  await user.click(
    screen.getByRole('combobox', { name: 'Filter finished lines by category' }),
  )
  await user.click(screen.getByRole('option', { name: 'Work' }))
  expect(window.location.search).toBe(
    '?search=Release&date=2026-10-01&period=month&category=1',
  )
  await user.clear(input)
  await user.type(input, 'Updated term')
  await user.click(screen.getByRole('button', { name: 'Search' }))
  await waitFor(() =>
    expect(journal).toHaveBeenLastCalledWith(
      expect.objectContaining({
        offset: 0,
        search: 'Updated term',
        categoryId: 1,
        completedFrom: new Date(2026, 9, 1),
        completedBefore: new Date(2026, 10, 1),
      }),
      expect.anything(),
    ),
  )
  await user.click(screen.getByRole('button', { name: 'Clear filters' }))

  // Assert
  expect(await screen.findByText('Your year starts here')).toBeVisible()
  expect(input).toHaveValue('')
  expect(input).toHaveFocus()
  expect(window.location.search).toBe('?date=2026-10-01')
  expect(journal).toHaveBeenLastCalledWith(
    { limit: 10, offset: 0 },
    expect.anything(),
  )
  client.clear()
})

test.each([
  '/home#journal',
  '/home?filter=completed',
  '/home?filter=all',
  '/home?search=Release&date=',
  '/home?search=Release&date=2026-02-30',
  '/home?search=Release&filter=completed',
  '/home?search=Release&filter=all',
])(
  'a link to %s scrolls to and focuses the journal after the Dashboard finishes loading',
  async (href) => {
    // Arrange
    window.history.replaceState(null, '', href)
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')
    journal.mockResolvedValue({ entries: [], total: 0, nextOffset: null })
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    })
    const { rerender } = render(<p>Loading Dashboard…</p>)

    // Act
    rerender(
      <QueryClientProvider client={client}>
        <CompletedTodos categories={CATEGORIES} />
      </QueryClientProvider>,
    )

    // Assert
    const region = await screen.findByRole('region', {
      name: 'Journal',
    })
    expect(region).toHaveFocus()
    expect(scrollIntoView).toHaveBeenCalled()
    client.clear()
  },
)

test('a multiline journal link searches for the same single-line term displayed in the search box', async () => {
  // Arrange
  window.history.replaceState(
    null,
    '',
    '/home?search=%20Re%0Dle%0Aase%0D%0A_50%25%20',
  )
  journal.mockResolvedValue({ entries: [], total: 0 })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  // Act
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )

  // Assert
  expect(await screen.findByText('No finished line matches')).toBeVisible()
  expect(
    screen.getByRole('searchbox', { name: 'Search finished lines' }),
  ).toHaveValue('Release_50%')
  expect(journal).toHaveBeenCalledExactlyOnceWith(
    { limit: 10, offset: 0, search: 'Release_50%' },
    expect.anything(),
  )
  client.clear()
})

test('a valid day detail link keeps focus outside the journal', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?search=Release&date=2026-10-01')
  const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')
  journal.mockResolvedValue({ entries: [], total: 0 })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  // Act
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )

  // Assert
  expect(await screen.findByText('No finished line matches')).toBeVisible()
  expect(screen.getByRole('region', { name: 'Journal' })).not.toHaveFocus()
  expect(scrollIntoView).not.toHaveBeenCalled()
  client.clear()
})

test.each(['x'.repeat(201), 'One\0Two'])(
  'an invalid shared search can be corrected without loading the unfiltered journal',
  async (term) => {
    // Arrange
    window.history.replaceState(
      null,
      '',
      '/home?search=' + encodeURIComponent(term),
    )
    journal.mockResolvedValue({ entries: [], total: 0 })
    const user = userEvent.setup()
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={client}>
        <CompletedTodos categories={CATEGORIES} />
      </QueryClientProvider>,
    )
    const input = screen.getByRole('searchbox', {
      name: 'Search finished lines',
    })
    expect(input).toHaveValue(term)
    expect(
      screen.getByText(/Edit your search to use up to 200 characters/),
    ).toBeVisible()
    expect(screen.queryByText('0 finished lines found')).toBeNull()
    expect(journal).not.toHaveBeenCalled()

    // Act
    await user.clear(input)
    await user.type(input, 'Release{Enter}')

    // Assert
    expect(await screen.findByText('No finished line matches')).toBeVisible()
    expect(journal).toHaveBeenCalledExactlyOnceWith(
      { limit: 10, offset: 0, search: 'Release' },
      expect.anything(),
    )
    client.clear()
  },
)

test.each([
  [
    'pending',
    'Open lines are in CoreLive for Mac. The journal has finished ones.',
  ],
  ['archived', 'This link asks for something the journal does not have.'],
])(
  'the legacy %s filter explains how to open the journal before showing completed tasks',
  async (filter, message) => {
    // Arrange
    window.history.replaceState(null, '', '/home?filter=' + filter)
    journal.mockResolvedValue({ entries: [], total: 0 })
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={client}>
        <CompletedTodos categories={CATEGORIES} />
      </QueryClientProvider>,
    )
    expect(screen.getByText(message, { exact: false })).toBeVisible()
    expect(journal).not.toHaveBeenCalled()

    // Act
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))

    // Assert
    expect(await screen.findByText('Your year starts here')).toBeVisible()
    expect(window.location.search).toBe('')
    expect(journal).toHaveBeenCalledExactlyOnceWith(
      { limit: 10, offset: 0 },
      expect.anything(),
    )
    client.clear()
  },
)

test('a failed journal search retries the same term and category', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?category=2&search=Release')
  const retryRequest = Promise.withResolvers<never>()
  journal
    .mockRejectedValueOnce(new Error('network down'))
    .mockReturnValueOnce(retryRequest.promise)
    .mockResolvedValueOnce({ entries: [], total: 0 })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  expect(
    await screen.findByText('The journal could not load. Nothing was changed.'),
  ).toBeVisible()

  // Act
  const retry = screen.getByRole('button', { name: 'Retry journal' })
  retry.focus()
  await user.keyboard('{Enter}{Enter}')

  // Assert
  expect(retry).toHaveFocus()
  expect(retry).toHaveAttribute('aria-disabled', 'true')
  expect(journal).toHaveBeenCalledTimes(2)

  // Act
  await act(async () => retryRequest.reject(new Error('offline again')))

  // Assert
  await waitFor(() =>
    expect(retry).not.toHaveAttribute('aria-disabled', 'true'),
  )
  expect(retry).toHaveFocus()

  // Act
  await user.keyboard('{Enter}')

  // Assert
  expect(await screen.findByText('No finished line matches')).toBeVisible()
  expect(screen.getByRole('region', { name: 'Journal' })).toHaveFocus()
  expect(journal).toHaveBeenCalledTimes(3)
  for (const [input] of journal.mock.calls) {
    expect(input).toEqual({
      limit: 10,
      offset: 0,
      categoryId: 2,
      includeSubcategories: true,
      search: 'Release',
    })
  }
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

test('the journal stays in view when activity cards expand after opening a journal link, until the person goes on', async () => {
  // Arrange
  vi.stubGlobal('ResizeObserver', PageWatcher)
  window.history.replaceState(null, '', '/home#journal')
  const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')
  journal.mockResolvedValue({ entries: [], total: 0, nextOffset: null })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  const region = await screen.findByRole('region', {
    name: 'Journal',
  })
  expect(region).toHaveFocus()
  expect(scrollIntoView).toHaveBeenCalledTimes(1)

  // Act
  growPage()

  // Assert
  expect(region).toHaveFocus()
  expect(scrollIntoView).toHaveBeenCalledTimes(2)

  // Act: somebody scrolls on, and then the page grows again.
  fireEvent.wheel(region)
  growPage()

  // Assert
  expect(scrollIntoView).toHaveBeenCalledTimes(2)
  vi.unstubAllGlobals()
  client.clear()
})

test('a journal category link opens with its search and is restored by Back and Forward', async () => {
  // Arrange
  window.history.replaceState(
    null,
    '',
    '/home?search=Release&category=2#journal',
  )
  const user = userEvent.setup()
  journal.mockResolvedValue({ entries: [], total: 0, nextOffset: null })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  await screen.findByText('No finished line matches')
  const category = screen.getByRole('combobox', {
    name: 'Filter finished lines by category',
  })
  expect(category).toHaveTextContent('CoreLive')
  expect(journal).toHaveBeenCalledWith(
    {
      limit: 10,
      offset: 0,
      categoryId: 2,
      includeSubcategories: true,
      search: 'Release',
    },
    expect.anything(),
  )

  // Act
  await user.click(category)
  await user.click(screen.getByRole('option', { name: 'All categories' }))

  // Assert
  expect(category).toHaveTextContent('All categories')
  expect(window.location.search).toBe('?search=Release')
  expect(window.location.hash).toBe('#journal')

  window.history.back()
  await waitFor(() => expect(category).toHaveTextContent('CoreLive'))
  expect(window.location.search).toBe('?search=Release&category=2')

  window.history.forward()
  await waitFor(() => expect(category).toHaveTextContent('All categories'))
  expect(window.location.search).toBe('?search=Release')
  client.clear()
})

test('a category link filters the first journal page before the category list is available and can be cleared', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?category=2#journal')
  const user = userEvent.setup()
  journal.mockResolvedValue({ entries: [], total: 0, nextOffset: null })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })

  // Act
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={undefined} />
    </QueryClientProvider>,
  )

  // Assert
  expect(await screen.findByText('No finished lines found')).toBeVisible()
  expect(
    screen.getByRole('combobox', { name: 'Filter finished lines by category' }),
  ).toHaveTextContent('Selected category')
  expect(journal).toHaveBeenCalledExactlyOnceWith(
    { limit: 10, offset: 0, categoryId: 2, includeSubcategories: true },
    expect.anything(),
  )

  await user.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(await screen.findByText('Your year starts here')).toBeVisible()
  expect(
    window.location.pathname + window.location.search + window.location.hash,
  ).toBe('/home#journal')
  client.clear()
})

test('a removed category keeps other categories out of the journal until the user changes the filter', async () => {
  // Arrange
  window.history.replaceState(
    null,
    '',
    '/home?category=2&search=Release#journal',
  )
  journal.mockResolvedValue({ entries: [], total: 0, nextOffset: null })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  const { rerender } = render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  await screen.findByText('No finished line matches')
  const category = screen.getByRole('combobox', {
    name: 'Filter finished lines by category',
  })
  expect(category).toHaveTextContent('CoreLive')

  // Act
  rerender(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={[CATEGORIES[0]!]} />
    </QueryClientProvider>,
  )

  // Assert
  expect(
    screen.getByText(
      'This category does not exist any more. Choose another one, or clear filters.',
    ),
  ).toBeVisible()
  expect(category).toHaveTextContent('Category not found')
  expect(screen.queryByText('No finished line matches')).toBeNull()
  expect(journal).toHaveBeenCalledTimes(1)

  // Act
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: 'Clear filters' }))

  // Assert
  expect(await screen.findByText('Your year starts here')).toBeVisible()
  expect(window.location.search).toBe('')
  client.clear()
})

test('clearing a legacy filter lets the visitor scroll past the cached first journal page', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?filter=pending')
  const observe =
    vi.fn<(notifyVisibility: (...states: boolean[]) => void) => void>()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(
        private readonly notify: (
          entries: Pick<
            IntersectionObserverEntry,
            'isIntersecting' | 'target'
          >[],
        ) => void,
      ) {}
      observe(target: Element): void {
        observe((...states) =>
          this.notify(
            states.map((isIntersecting) => ({ isIntersecting, target })),
          ),
        )
      }
      disconnect(): void {}
    },
  )
  const user = userEvent.setup()
  const entry: DayDetailTask = {
    source: 'completed',
    id: 1,
    title: 'Cached journal entry 1',
    completedAt: new Date('2026-10-01T09:00:00Z'),
    category: { id: 1, name: 'Work', color: 'blue', parent: null },
  }
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  })
  const firstPage = Array.from({ length: 10 }, (_, index) => ({
    ...entry,
    id: index + 1,
    title: `Cached journal entry ${index + 1}`,
  }))
  client.setQueryData(getHomeJournalQueryKey(), {
    pages: [{ entries: firstPage, total: 11, hasMore: true, nextOffset: 10 }],
    pageParams: [0],
  })
  journal.mockResolvedValue({
    entries: [{ ...entry, id: 11, title: 'Next journal page' }],
    total: 11,
    hasMore: false,
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  expect(screen.queryByText('Cached journal entry 1')).toBeNull()
  expect(observe).not.toHaveBeenCalled()

  // Act
  await user.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(await screen.findByText('Cached journal entry 1')).toBeVisible()
  const notifyVisibility = observe.mock.lastCall![0]
  await act(async () => notifyVisibility(true, false))
  expect(journal).not.toHaveBeenCalled()
  await act(async () => notifyVisibility(false, true))

  // Assert
  expect(await screen.findByText('Next journal page')).toBeVisible()
  expect(journal).toHaveBeenCalledExactlyOnceWith(
    { limit: 10, offset: 10 },
    expect.anything(),
  )
  client.clear()
})

/**
 * Opens a journal with its second page in the viewport and unavailable. Pagination
 * tests control subsequent RPC responses for refreshes, retries, and navigation.
 * @example const { client, retry, user } = await openJournalWithFailedPage()
 */
async function openJournalWithFailedPage() {
  window.history.replaceState(null, '', '/home?search=Release')
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(
        private readonly notify: (
          entries: { isIntersecting: boolean; target: Element }[],
        ) => void,
      ) {}
      observe(target: Element): void {
        // A sentinel still in view emits an initial intersection each time it is observed.
        this.notify([{ isIntersecting: true, target }])
      }
      disconnect(): void {}
    },
  )
  const firstPage: DayDetailTask[] = Array.from({ length: 10 }, (_, index) => ({
    source: 'completed',
    id: index + 1,
    title: `Release ${index + 1}`,
    completedAt: new Date('2026-10-01T09:00:00Z'),
    category: null,
  }))
  const first = { entries: firstPage, total: 11, nextOffset: 10 }
  const last = {
    entries: [{ ...firstPage[0]!, id: 11, title: 'Release 11' }],
    total: 11,
  }
  journal
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(new Error('network down'))
    .mockResolvedValue(last)
  const user = userEvent.setup()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  const retry = await screen.findByRole('button', {
    name: 'Retry loading more',
  })
  expect(screen.getByText('More finished lines could not load.')).toBeVisible()
  expect(screen.getByText('Release 1')).toBeVisible()
  expect(screen.queryByText('Release 11')).toBeNull()
  expect(journal).toHaveBeenCalledTimes(2)
  return { user, client, first, last, retry }
}

test.each(['successful', 'failed'])(
  'a %s refresh preserves the failed next page until a keyboard retry succeeds',
  async (refresh) => {
    // Arrange
    const { client, user, first, last, retry } =
      await openJournalWithFailedPage()
    const refreshResponse = Promise.withResolvers<typeof first>()
    const failedRetry = Promise.withResolvers<never>()
    const finalRetry = Promise.withResolvers<typeof last>()
    journal
      .mockReturnValueOnce(refreshResponse.promise)
      .mockReturnValueOnce(failedRetry.promise)
      .mockReturnValueOnce(finalRetry.promise)
    const searchbox = screen.getByRole('searchbox', {
      name: 'Search finished lines',
    })
    retry.focus()

    // Act — syncing new work refreshes the pages that are already loaded.
    await act(async () => {
      void client.invalidateQueries()
    })

    // Assert
    expect(retry).toHaveFocus()
    await waitFor(() => expect(retry).toHaveAttribute('aria-disabled', 'true'))
    await user.keyboard('{Enter}')
    expect(journal).toHaveBeenCalledTimes(3)
    await act(async () => {
      if (refresh === 'successful') refreshResponse.resolve(first)
      else refreshResponse.reject(new Error('refresh unavailable'))
    })
    await waitFor(() =>
      expect(retry).not.toHaveAttribute('aria-disabled', 'true'),
    )
    expect(retry).toHaveFocus()
    expect(journal).toHaveBeenCalledTimes(3)

    // Act — repeated Enter presses during one attempt must not send another page request.
    await user.keyboard('{Enter}{Enter}')
    expect(retry).toHaveFocus()
    await waitFor(() => expect(retry).toHaveAttribute('aria-disabled', 'true'))
    await act(async () =>
      failedRetry.reject(new Error('page still unavailable')),
    )

    // Assert
    await waitFor(() =>
      expect(retry).not.toHaveAttribute('aria-disabled', 'true'),
    )
    expect(retry).toHaveFocus()
    expect(journal).toHaveBeenCalledTimes(4)

    // Act
    await user.keyboard('{Enter}')
    if (refresh === 'failed') searchbox.focus()
    await act(async () => finalRetry.resolve(last))

    // Assert
    expect(await screen.findByText('Release 11')).toBeVisible()
    expect(screen.getByText('Release 1')).toBeVisible()
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Retry loading more' }),
      ).toBeNull(),
    )
    if (refresh === 'successful')
      expect(document.activeElement).toHaveTextContent(/^Release 11/)
    else expect(searchbox).toHaveFocus()
    expect(journal.mock.calls.map(([input]) => input)).toEqual([
      { limit: 10, offset: 0, search: 'Release' },
      { limit: 10, offset: 10, search: 'Release' },
      { limit: 10, offset: 0, search: 'Release' },
      { limit: 10, offset: 10, search: 'Release' },
      { limit: 10, offset: 10, search: 'Release' },
    ])
    client.clear()
  },
)

// Value: protects=a list that stops early does not look like the whole history; fails_when=the loaded lines end without a word, or the older ones do not come with the connection; no_claim=how fast a browser notices a lost connection.
test('without a connection, the last loaded line is followed by the reason and, later, by older lines', async () => {
  // Arrange
  const notices: (() => void)[] = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(
        private readonly notify: (
          entries: { isIntersecting: boolean; target: Element }[],
        ) => void,
      ) {}
      observe(target: Element): void {
        notices.push(() => this.notify([{ isIntersecting: true, target }]))
      }
      disconnect(): void {}
    },
  )
  const line = (id: number, title: string): DayDetailTask => ({
    source: 'completed',
    id,
    title,
    completedAt: new Date('2026-10-01T09:00:00Z'),
    category: null,
  })
  journal
    .mockResolvedValueOnce({
      entries: [line(1, 'Water the plants')],
      total: 2,
      nextOffset: 10,
    })
    .mockResolvedValueOnce({ entries: [line(2, 'Plant a tree')], total: 2 })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Water the plants')).toBeVisible()

  // Act: the end of the list comes into view.
  onlineManager.setOnline(false)
  await act(async () => notices.at(-1)!())

  // Assert
  expect(
    await screen.findByText('Older lines load when you are back online.'),
  ).toBeVisible()
  expect(journal).toHaveBeenCalledTimes(1)

  // Act
  await act(async () => onlineManager.setOnline(true))

  // Assert
  expect(await screen.findByText('Plant a tree')).toBeVisible()
  expect(screen.queryByText(/^Older lines load/)).toBeNull()
  client.clear()
})

test('a retry without a connection names the connection and goes on when it is back', async () => {
  // Arrange
  const { client, user, retry } = await openJournalWithFailedPage()
  onlineManager.setOnline(false)

  // Act
  await user.click(retry)

  // Assert
  expect(
    await screen.findByText('Older lines load when you are back online.'),
  ).toBeVisible()
  expect(screen.queryByText('More finished lines could not load.')).toBeNull()

  // Act
  await act(async () => onlineManager.setOnline(true))

  // Assert
  expect(await screen.findByText('Release 11')).toBeVisible()
  client.clear()
})

test('a failed journal page belongs to its search when navigating away and back', async () => {
  // Arrange
  const { client, user, first } = await openJournalWithFailedPage()
  journal
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce({ entries: [], total: 0 })
  await act(async () => {
    await client.invalidateQueries()
  })
  const searchbox = screen.getByRole('searchbox', {
    name: 'Search finished lines',
  })

  // Act
  await user.clear(searchbox)
  await user.type(searchbox, 'Draft{Enter}')

  // Assert
  expect(await screen.findByText('No finished line matches')).toBeVisible()
  expect(
    screen.queryByRole('button', { name: 'Retry loading more' }),
  ).toBeNull()

  // Act
  window.history.back()

  // Assert
  expect(
    await screen.findByRole('button', { name: 'Retry loading more' }),
  ).toBeVisible()
  expect(screen.getByText('Release 1')).toBeVisible()
  expect(journal.mock.calls.map(([input]) => input)).toEqual([
    { limit: 10, offset: 0, search: 'Release' },
    { limit: 10, offset: 10, search: 'Release' },
    { limit: 10, offset: 0, search: 'Release' },
    { limit: 10, offset: 0, search: 'Draft' },
  ])
  client.clear()
})

test('switching a parent history to direct entries starts a fresh first page without old child rows', async () => {
  // Arrange
  const user = userEvent.setup()
  const observerCallbacks: IntersectionObserverCallback[] = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        observerCallbacks.push(callback)
      }
      observe(): void {}
      disconnect(): void {}
    },
  )
  journal.mockImplementation(
    async (input: {
      categoryId?: number
      offset: number
      includeSubcategories?: boolean
    }) => {
      const directOnly = input.categoryId === 1 && !input.includeSubcategories
      const offset = input.offset
      return {
        entries: [
          {
            source: 'completed',
            id: offset + 1,
            title: directOnly
              ? 'Direct Work win'
              : offset === 0
                ? 'First child win'
                : 'Second child page',
            completedAt: new Date('2026-10-01T09:00:00Z'),
            category: directOnly
              ? { id: 1, name: 'Work', color: 'blue', parent: null }
              : {
                  id: 2,
                  name: 'CoreLive',
                  color: 'blue',
                  parent: { id: 1, name: 'Work', color: 'blue' },
                },
          },
        ],
        total: directOnly ? 1 : 12,
        nextOffset: !directOnly && offset === 0 ? 10 : null,
        hasMore: !directOnly && offset === 0,
      }
    },
  )
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  await screen.findByText('First child win')
  await user.click(
    screen.getByRole('combobox', { name: 'Filter finished lines by category' }),
  )
  await user.click(screen.getByRole('option', { name: 'Work' }))
  await waitFor(() =>
    expect(journal).toHaveBeenCalledWith(
      expect.objectContaining({
        categoryId: 1,
        includeSubcategories: true,
        offset: 0,
      }),
      expect.anything(),
    ),
  )
  const callback = observerCallbacks.at(-1)!
  callback(
    [{ isIntersecting: true } as IntersectionObserverEntry],
    {} as IntersectionObserver,
  )
  await screen.findByText('Second child page')

  // Act
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'Include subcategories' }),
  )

  // Assert
  expect(await screen.findByText('Direct Work win')).toBeVisible()
  expect(screen.queryByText('Second child page')).toBeNull()
  expect(screen.queryByText('First child win')).toBeNull()
  expect(screen.getByText('1 finished line found')).toBeVisible()
  expect(journal).toHaveBeenLastCalledWith(
    expect.objectContaining({
      categoryId: 1,
      includeSubcategories: false,
      offset: 0,
    }),
    expect.anything(),
  )
  client.clear()
})

test('an empty history invites the visitor to write in the desktop app and links to the Mac download', async () => {
  // Arrange
  journal.mockResolvedValue({
    entries: [],
    total: 0,
    nextOffset: null,
    hasMore: false,
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })

  // Act
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )

  // Assert
  expect(await screen.findByText('Your year starts here')).toBeVisible()
  expect(
    screen.getByText(
      /^Every line you finish in .* is kept here with its day\.$/,
      {
        selector: 'p',
        normalizer: (text) => text,
      },
    ),
  ).toBeVisible()
  const downloadLink = screen.getByRole('link', {
    name: 'Get CoreLive for Mac (opens in a new tab)',
  })
  expect(downloadLink).toHaveAttribute('href', '/download')
  expect(downloadLink).toHaveAttribute('target', '_blank')
  client.clear()
})

test('a failed background refetch keeps the loaded history visible instead of an error block', async () => {
  // Arrange
  journal.mockResolvedValueOnce({
    entries: [
      {
        source: 'completed',
        id: 1,
        title: 'Shipped the thing',
        completedAt: new Date('2026-10-01T09:00:00Z'),
        category: { id: 1, name: 'Work', color: 'blue', parent: null },
      },
    ],
    total: 1,
    nextOffset: null,
    hasMore: false,
  })
  journal.mockRejectedValue(new Error('network down'))
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  await screen.findByText('Shipped the thing')

  // Act
  await client.refetchQueries()

  // Assert
  await waitFor(() => expect(journal).toHaveBeenCalledTimes(2))
  expect(screen.getByText('Shipped the thing')).toBeVisible()
  expect(
    screen.queryByText('The journal could not load. Nothing was changed.'),
  ).toBeNull()
  client.clear()
})

// Value: protects=a period survives a reload, Back and a shared link; fails_when=the address is not read or a wrong range filters anything; no_claim=the calendar.
test.each([
  [
    '?period=week',
    {
      completedFrom: new Date(2026, 8, 28),
      completedBefore: new Date(2026, 9, 5),
    },
  ],
  [
    '?period=custom&from=2026-09-01&to=2026-09-02',
    {
      completedFrom: new Date(2026, 8, 1),
      completedBefore: new Date(2026, 8, 3),
    },
  ],
  // A range that ends before it starts, and a name that nobody knows, show everything.
  ['?period=custom&from=2026-09-02&to=2026-09-01', {}],
  ['?period=decade', {}],
])(
  'the address %s opens the journal with its period',
  async (address, range) => {
    // Arrange
    window.history.replaceState(null, '', `/home${address}`)
    journal.mockResolvedValue({ entries: [], total: 0, hasMore: false })
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    })

    // Act
    render(
      <QueryClientProvider client={client}>
        <CompletedTodos categories={CATEGORIES} />
      </QueryClientProvider>,
    )

    // Assert
    await waitFor(() =>
      expect(journal).toHaveBeenLastCalledWith(
        { limit: 10, offset: 0, ...range },
        expect.anything(),
      ),
    )
    client.clear()
  },
)

// Value: protects=a category that promises lines never ends in an empty list without a way on; fails_when=the old search stays or the category is lost; no_claim=the count in the sidebar.
test('a category narrowed by an old search offers all of its lines', async () => {
  // Arrange
  window.history.replaceState(
    null,
    '',
    '/home?category=1&search=Release&period=week',
  )
  journal.mockResolvedValue({ entries: [], total: 0, hasMore: false })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )

  // Act
  await userEvent.click(
    await screen.findByRole('button', { name: 'Show all in Work' }),
  )

  // Assert
  await waitFor(() =>
    expect(journal).toHaveBeenLastCalledWith(
      { limit: 10, offset: 0, categoryId: 1, includeSubcategories: true },
      expect.anything(),
    ),
  )
  expect(window.location.search).toBe('?category=1')
  expect(screen.getByRole('searchbox')).toHaveValue('')
  client.clear()
})

test('the heading of a day tells how many lines it has and opens the day', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home')
  journal.mockResolvedValue({
    entries: [
      {
        source: 'completed',
        id: 1,
        title: 'Water the plants',
        completedAt: new Date(2026, 9, 1, 9),
        category: { id: 1, name: 'Work', color: 'blue', parent: null },
      },
    ],
    total: 1,
    nextOffset: null,
    hasMore: false,
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos
        categories={CATEGORIES}
        countByDay={(day) => (day === '2026-10-01' ? 12 : undefined)}
      />
    </QueryClientProvider>,
  )

  // Act
  await userEvent.click(
    await screen.findByRole('button', { name: 'Thursday, October 1, 2026' }),
  )

  // Assert
  expect(screen.getByText('12 finished lines')).toBeVisible()
  expect(window.location.search).toBe('?date=2026-10-01')
  client.clear()
})

// Value: protects=emptying the search with its x shows every line again; fails_when=the empty field keeps the filter, so lines look lost; no_claim=the drawing of the x, which belongs to the browser.
test('the x of the search field shows the whole journal again', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?search=zebra&period=month')
  journal.mockResolvedValue({ entries: [], total: 0 })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  const field = screen.getByRole('searchbox', { name: 'Search finished lines' })

  // Act: the x fires an input event without a way of typing.
  fireEvent.change(field, { target: { value: '' } })

  // Assert
  await waitFor(() => expect(window.location.search).toBe('?period=month'))
})

// Value: protects=a search that a filter hides is one press away from its line; fails_when=the empty result names no filter or offers no way past it; no_claim=what the server finds.
test('a search without a hit in a category names the category and searches everywhere', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?search=zebra&category=1')
  journal.mockResolvedValue({ entries: [], total: 0 })
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('“zebra” is not in Work.')).toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: 'Search everywhere' }))

  // Assert
  expect(window.location.search).toBe('?search=zebra')
})

test.each([
  ['stays empty', '{Backspace>7/}'],
  ['holds only a space', '{Backspace>7/} '],
])('a search field that %s shows every line again', async (_, keys) => {
  // Arrange
  window.history.replaceState(null, '', '/home?search=Release')
  journal.mockResolvedValue({ entries: [], total: 0, nextOffset: null })
  const user = userEvent.setup()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  const field = screen.getByRole('searchbox', { name: 'Search finished lines' })
  await user.click(field)
  await user.keyboard(keys)
  expect(window.location.search).toBe('?search=Release')

  // Act / Assert: nobody has to press anything.
  await waitFor(() => expect(window.location.search).toBe(''), {
    timeout: 3_000,
  })
  expect(field).toHaveFocus()
  client.clear()
})

// Value: protects=the field never shows a word that the list ignores; fails_when=another filter is pressed and the typed word only looks applied; no_claim=a word that is typed and then left alone.
test('a typed word counts as soon as another filter is pressed', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home')
  journal.mockResolvedValue({ entries: [], total: 0 })
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  await user.type(
    screen.getByRole('searchbox', { name: 'Search finished lines' }),
    'milk',
  )

  // Act
  await user.click(
    screen.getByRole('button', {
      name: 'Filter finished lines by period: All time',
    }),
  )
  await user.click(screen.getByRole('button', { name: 'This week' }))

  // Assert
  expect(window.location.search).toBe('?search=milk&period=week')
})

// Value: protects=a report has all lines of the view; fails_when=only the loaded rows are copied, or lines that the filter hides; no_claim=what Safari allows, which the check in WebKit covers.
test('the lines of a view are copied as text, also the ones that are not loaded', async () => {
  // Arrange: the list shows one line, and the server has two for this search.
  window.history.replaceState(null, '', '/home?search=plants')
  const line = (id: number, title: string, hour: number): DayDetailTask => ({
    id,
    source: 'completed',
    title,
    completedAt: new Date(2026, 8, 30, hour, 15),
    category: null,
  })
  const [newer, older] = [
    line(1, 'Water the plants', 15),
    line(2, 'Buy new plants', 9),
  ]
  journal.mockImplementation(async ({ limit }: { limit: number }) =>
    limit === 100
      ? { entries: [newer, older], total: 2, hasMore: false }
      : { entries: [newer], total: 2, hasMore: true, nextOffset: null },
  )
  const copied: ClipboardItem[] = []
  const user = userEvent.setup()
  vi.spyOn(navigator.clipboard, 'write').mockImplementation(async (items) => {
    copied.push(...items)
    await items[0]?.getType('text/plain')
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  await screen.findByText('Water the plants')

  // Act
  await user.click(screen.getByRole('button', { name: 'Copy as text' }))

  // Assert
  expect(await screen.findByText('2 finished lines copied.')).toBeVisible()
  const text = await (await copied[0]!.getType('text/plain')).text()
  expect(text).toMatch(
    /^Wednesday, September 30, 2026\n.*Water the plants\n.*Buy new plants\n$/,
  )
  expect(journal).toHaveBeenLastCalledWith(
    { search: 'plants', limit: 100, offset: 0 },
    expect.anything(),
  )
})

// Value: protects=the sentence about an empty view reads like one; fails_when=names of the filters are put in as they stand on the buttons; no_claim=what the server finds.
test.each([
  ['?search=zebra&period=year', '“zebra” is not in this year.'],
  [
    '?search=prod+drizzle',
    'No line has all of these words: “prod drizzle”. The search reads the words of the lines, not the names of categories.',
  ],
  [
    '?search=prod+drizzle&category=1',
    'No line in Work has all of these words: “prod drizzle”.',
  ],
  [
    '?search=zebra&category=1&period=last-30-days',
    '“zebra” is not in Work in the last 30 days.',
  ],
  [
    '?category=1&period=month',
    'None in Work this month. Your other lines are still here.',
  ],
  [
    '?category=1',
    'None in Work yet. Finish a line in its note in CoreLive for Mac, and it shows up here.',
  ],
])('the empty view %s says "%s"', async (address, sentence) => {
  // Arrange
  window.history.replaceState(null, '', `/home${address}`)
  journal.mockResolvedValue({ entries: [], total: 0 })

  // Act
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )

  // Assert
  expect(await screen.findByText(sentence)).toBeVisible()
})

// Value: protects=a typed word never looks like its result; fails_when=nothing says that the old lines stand there until the search is sent; no_claim=what the server finds.
test('a word that is typed and not sent yet shows what to press', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home')
  const user = userEvent.setup()
  journal.mockResolvedValue({ entries: [], total: 0, hasMore: false })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  render(
    <QueryClientProvider client={client}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  await screen.findByText('Your year starts here')
  const field = screen.getByRole('searchbox', { name: 'Search finished lines' })
  expect(screen.queryByText('Search')).toBeNull()

  // Act
  await user.type(field, 'bank')

  // Assert
  expect(screen.getByText('Search')).toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: 'Search' }))

  // Assert
  expect(await screen.findByText('No finished line matches')).toBeVisible()
  expect(screen.queryByText('Search')).toBeNull()
  // The keyboard stays where it pressed.
  expect(screen.getByRole('button', { name: 'Search' })).toHaveFocus()
  client.clear()
})

// Value: protects=a link that names no category has a way on in the list too; fails_when=the list says "All categories" beside a Journal without lines, and choosing that does nothing; no_claim=a category that was deleted.
test('from a link with a broken category, "All categories" in the list shows every line', async () => {
  // Arrange
  window.history.replaceState(null, '', '/home?category=work')
  journal.mockResolvedValue({ entries: [], total: 0 })
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CompletedTodos categories={CATEGORIES} />
    </QueryClientProvider>,
  )
  const category = screen.getByRole('combobox', {
    name: 'Filter finished lines by category',
  })
  expect(category).toHaveTextContent('Category not found')
  // Nobody knows whether there ever was one.
  expect(
    screen.getByText(
      'This link has no valid category. Choose one, or clear filters.',
    ),
  ).toBeVisible()

  // Act
  await user.click(category)
  await user.click(screen.getByRole('option', { name: 'All categories' }))

  // Assert
  expect(window.location.search).toBe('')
})

// Value: protects=the next word of somebody who types on; fails_when=the address, which changes a moment after Enter,
// "Clear filters" or a filter, puts its own text over the field; no_claim=how long that moment is in a browser.
test.each([
  {
    how: 'Enter',
    before: '/home',
    beforeSearch: '',
    act: async (user: ReturnType<typeof userEvent.setup>): Promise<void> =>
      user.type(screen.getByRole('searchbox'), 'milk{Enter} bread'),
    typed: 'milk bread',
    address: '?search=milk',
  },
  {
    how: '"Clear filters"',
    before: '/home?search=milk',
    beforeSearch: '?search=milk',
    act: async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
      await user.click(screen.getByRole('button', { name: 'Clear filters' }))
      await user.keyboard('bread')
    },
    typed: 'bread',
    address: '',
  },
  {
    how: 'a filter',
    before: '/home',
    beforeSearch: '',
    act: async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
      await user.type(screen.getByRole('searchbox'), 'milk ')
      await user.click(
        screen.getByRole('button', {
          name: 'Filter finished lines by period: All time',
        }),
      )
      await user.click(screen.getByRole('button', { name: 'This week' }))
      await user.type(screen.getByRole('searchbox'), 'bread')
    },
    typed: 'milk bread',
    address: '?search=milk&period=week',
  },
])(
  'letters that follow $how at once stay in the search field, and Back still changes it',
  async ({ before, beforeSearch, act: type, typed, address }) => {
    // Arrange: the page hears of a new address a moment later, as from Next.js
    window.history.replaceState(null, '', '/home?search=old')
    window.history.pushState(null, '', before)
    const user = userEvent.setup()
    journal.mockResolvedValue({ entries: [], total: 0, hasMore: false })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CompletedTodos categories={CATEGORIES} />
      </QueryClientProvider>,
    )
    const field = screen.getByRole('searchbox', {
      name: 'Search finished lines',
    })
    vi.mocked(window.history.pushState).mockImplementation((...args) =>
      History.prototype.pushState.apply(window.history, args),
    )

    // Act
    await type(user)
    expect(window.location.search).toBe(address)
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')))

    // Assert
    expect(field).toHaveValue(typed)

    // Act: a second Back leads to an address that did not come from the field
    window.history.back()
    await waitFor(() => expect(window.location.search).toBe(beforeSearch))
    window.history.back()

    // Assert
    await waitFor(() => expect(field).toHaveValue('old'))
  },
)
