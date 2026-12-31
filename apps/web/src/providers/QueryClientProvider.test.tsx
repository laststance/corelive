import { ORPCError } from '@orpc/client'
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import {
  dehydrate,
  HydrationBoundary,
  useIsRestoring,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { PERSISTED_QUERY_STORAGE_KEY } from '@/lib/constants/query'
import { markAccountDeleted } from '@/lib/deletedAccountMark'
import { createQueryClient } from '@/lib/query/createQueryClient'

/** What Clerk says: nothing until it has loaded, then the account or null. */
const authState = vi.hoisted(
  (): { isLoaded: boolean; userId: string | null | undefined } => ({
    isLoaded: true,
    userId: 'user_1',
  }),
)
vi.mock('@clerk/nextjs', () => ({ useAuth: () => authState }))

import { QueryClientProvider } from './QueryClientProvider'

/** Key the retired Redux store wrote; stale copies may remain in a browser and must survive a cache reset. */
const REDUX_STORAGE_KEY = 'corelive-redux-state'

/** Browser-local keys the persisted-cache reset must leave untouched (no longer written by the app). */
const LOCAL_NOTE_STORAGE_KEY = 'corelive.local-note.v1'
const LOCAL_COMPLETIONS_STORAGE_KEY = 'corelive.local-completions.v1'

const clients = new Set<QueryClient>()
const queryKey = ['persisted-journal']
const savedAt = new Date('2026-09-30T09:00:00.000Z')

/** Observes restored dates through the real provider, so invalid old metadata cannot hide behind a mocked persister. @example `<RestoredJournal fetchJournal={fetchJournal} />` */
function RestoredJournal({
  fetchJournal,
}: {
  fetchJournal: () => Promise<{ savedAt: Date; title: string }>
}) {
  const client = useQueryClient()
  clients.add(client)
  const restoring = useIsRestoring()
  const { data } = useQuery({ queryKey, queryFn: fetchJournal })
  return (
    <span>
      {restoring
        ? 'Restoring'
        : data
          ? `${data.title}: ${data.savedAt.toISOString()}`
          : 'Empty'}
    </span>
  )
}

/** Removes the kept queries as another tab does, and waits until this tab has heard it. @example `await act(forgetInAnotherTab)` */
async function forgetInAnotherTab(): Promise<void> {
  localStorage.removeItem(PERSISTED_QUERY_STORAGE_KEY)
  const [otherTab, witness] = Array.from(
    { length: 2 },
    () => new BroadcastChannel('corelive-queries-forgotten'),
  )
  await new Promise((resolve) => {
    witness?.addEventListener('message', resolve)
    otherTab?.postMessage(null)
  })
  otherTab?.close()
  witness?.close()
}

/** Starts a held mutation against the current client, exposing the session-swap boundary used by sign-out. @example `<PendingWrite write={heldWrite} capture={capture} />` */
function PendingWrite({
  write,
  capture,
}: {
  write: () => Promise<string>
  capture: (client: QueryClient) => void
}) {
  const client = useQueryClient()
  clients.add(client)
  capture(client)
  const restoring = useIsRestoring()
  const mutation = useMutation({
    mutationFn: write,
    onSuccess: (title) => client.setQueryData(queryKey, { title }),
  })
  const { data } = useQuery<{ title: string }>({ queryKey, enabled: false })
  return (
    <>
      <button disabled={restoring} onClick={() => mutation.mutate()}>
        Save old session
      </button>
      <span>{data?.title ?? 'Empty session'}</span>
    </>
  )
}

beforeEach(() => {
  // Let React polling advance while retaining explicit control over the persister's one-second window.
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-10-02T00:00:00.000Z'))
})

afterEach(async () => {
  cleanup()
  for (const client of clients) client.clear()
  clients.clear()
  // Drain throttled writes only after subscriptions and query GC timers have been detached.
  await act(async () => {
    await vi.runOnlyPendingTimersAsync()
  })
  vi.clearAllTimers()
  vi.useRealTimers()
  localStorage.clear()
  authState.isLoaded = true
  authState.userId = 'user_1'
  vi.restoreAllMocks()
})

describe('QueryClientProvider persistence', () => {
  test('discards v1 metadata before hydration and preserves drafts, tasks, and settings in other storage entries', async () => {
    // Arrange
    const oldClient = createQueryClient()
    clients.add(oldClient)
    oldClient.setQueryData(queryKey, { title: 'Old cache', savedAt })
    const oldState = dehydrate(oldClient)
    // Match the prior numeric Date metadata, which v2 must never try to hydrate.
    oldState.queries[0]!.state.data = {
      json: { title: 'Old cache', savedAt: '2026-09-30T09:00:00.000Z' },
      meta: [[21, 'savedAt']],
    }
    localStorage.setItem(
      PERSISTED_QUERY_STORAGE_KEY,
      JSON.stringify({
        timestamp: Date.now(),
        buster: '',
        clientState: oldState,
      }),
    )
    localStorage.setItem(LOCAL_NOTE_STORAGE_KEY, '{"0":"My unfinished note"}')
    localStorage.setItem(REDUX_STORAGE_KEY, '{"theme":"dark"}')
    localStorage.setItem(
      LOCAL_COMPLETIONS_STORAGE_KEY,
      '{"version":1,"items":[{"id":"keep-1","title":"Keep this task","completedAt":"2026-09-30T09:00:00.000Z"}]}',
    )
    const fetchJournal = vi.fn(async () => ({
      title: 'Fresh journal',
      savedAt,
    }))

    // Act
    render(
      <QueryClientProvider>
        <RestoredJournal fetchJournal={fetchJournal} />
      </QueryClientProvider>,
    )

    // Assert
    expect(
      await screen.findByText('Fresh journal: 2026-09-30T09:00:00.000Z'),
    ).toBeVisible()
    expect(fetchJournal).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/Old cache/)).not.toBeInTheDocument()
    // Inspect the replacement cache after the production throttle has had time to write it.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    const persisted: unknown = JSON.parse(
      localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY)!,
    )
    expect(persisted).toMatchObject({
      buster: 'orpc-v2-completion-count:user_1',
      clientState: {
        queries: [
          {
            state: {
              data: {
                json: {
                  title: 'Fresh journal',
                  savedAt: '2026-09-30T09:00:00.000Z',
                },
                meta: [['date', 'savedAt']],
              },
            },
          },
        ],
      },
    })
    expect(localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY)).not.toContain(
      'Old cache',
    )
    expect(localStorage.getItem(LOCAL_NOTE_STORAGE_KEY)).toBe(
      '{"0":"My unfinished note"}',
    )
    expect(localStorage.getItem(REDUX_STORAGE_KEY)).toBe('{"theme":"dark"}')
    expect(localStorage.getItem(LOCAL_COMPLETIONS_STORAGE_KEY)).toBe(
      '{"version":1,"items":[{"id":"keep-1","title":"Keep this task","completedAt":"2026-09-30T09:00:00.000Z"}]}',
    )
  })

  test('restores fresh v2 persisted dates without issuing another journal request', async () => {
    // Arrange
    const seedClient = createQueryClient()
    clients.add(seedClient)
    seedClient.setQueryData(queryKey, { title: 'Saved journal', savedAt })
    const persister = createSyncStoragePersister({
      storage: localStorage,
      key: PERSISTED_QUERY_STORAGE_KEY,
      throttleTime: 0,
    })
    await persister.persistClient({
      timestamp: Date.now(),
      buster: 'orpc-v2-completion-count:user_1',
      clientState: dehydrate(seedClient),
    })
    await waitFor(() =>
      expect(localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY)).not.toBeNull(),
    )
    const fetchJournal = vi.fn(async () => ({
      title: 'Duplicate request',
      savedAt,
    }))

    // Act
    render(
      <QueryClientProvider>
        <RestoredJournal fetchJournal={fetchJournal} />
      </QueryClientProvider>,
    )

    // Assert
    expect(
      await screen.findByText('Saved journal: 2026-09-30T09:00:00.000Z'),
    ).toBeVisible()
    expect(fetchJournal).not.toHaveBeenCalled()
  })

  test('restores fresh Home data from a six-day-old v2 envelope but expires envelopes older than seven days', async () => {
    // Arrange
    const seedClient = createQueryClient()
    clients.add(seedClient)
    seedClient.setQueryData(queryKey, { title: 'Saved journal', savedAt })
    const state = dehydrate(seedClient)
    localStorage.setItem(
      PERSISTED_QUERY_STORAGE_KEY,
      JSON.stringify({
        timestamp: Date.now() - 6 * 86_400_000,
        buster: 'orpc-v2-completion-count:user_1',
        clientState: state,
      }),
    )
    const fetchJournal = vi.fn(async () => ({
      title: 'Fresh journal',
      savedAt,
    }))
    const view = render(
      <QueryClientProvider>
        <RestoredJournal fetchJournal={fetchJournal} />
      </QueryClientProvider>,
    )
    expect(
      await screen.findByText('Saved journal: 2026-09-30T09:00:00.000Z'),
    ).toBeVisible()
    expect(fetchJournal).not.toHaveBeenCalled()
    view.unmount()
    localStorage.setItem(
      PERSISTED_QUERY_STORAGE_KEY,
      JSON.stringify({
        timestamp: Date.now() - 604_800_001,
        buster: 'orpc-v2-completion-count:user_1',
        clientState: state,
      }),
    )

    // Act
    render(
      <QueryClientProvider>
        <RestoredJournal fetchJournal={fetchJournal} />
      </QueryClientProvider>,
    )

    // Assert
    expect(
      await screen.findByText('Fresh journal: 2026-09-30T09:00:00.000Z'),
    ).toBeVisible()
    expect(fetchJournal).toHaveBeenCalledTimes(1)
  })

  test('discards lists saved before categories carried their completion count', async () => {
    // Arrange
    const seedClient = createQueryClient()
    clients.add(seedClient)
    seedClient.setQueryData(queryKey, { title: 'Old shape', savedAt })
    localStorage.setItem(
      PERSISTED_QUERY_STORAGE_KEY,
      JSON.stringify({
        timestamp: Date.now(),
        buster: 'orpc-v2',
        clientState: dehydrate(seedClient),
      }),
    )
    const fetchJournal = vi.fn(async () => ({ title: 'New shape', savedAt }))

    // Act
    render(
      <QueryClientProvider>
        <RestoredJournal fetchJournal={fetchJournal} />
      </QueryClientProvider>,
    )

    // Assert
    expect(
      await screen.findByText('New shape: 2026-09-30T09:00:00.000Z'),
    ).toBeVisible()
    expect(fetchJournal).toHaveBeenCalledTimes(1)
  })

  test('isolates old pending mutation callbacks from the replacement client after sign-out', async () => {
    // Arrange
    let finishWrite!: (title: string) => void
    const pendingWrite = new Promise<string>((resolve) => {
      finishWrite = resolve
    })
    let currentClient!: QueryClient
    const capture = (client: QueryClient): void => {
      currentClient = client
    }
    localStorage.setItem(LOCAL_NOTE_STORAGE_KEY, '{"0":"Preserved draft"}')
    const view = render(
      <QueryClientProvider>
        <PendingWrite write={async () => pendingWrite} capture={capture} />
      </QueryClientProvider>,
    )
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Save old session' }),
      ).toBeEnabled(),
    )
    const oldClient = currentClient
    fireEvent.click(screen.getByRole('button', { name: 'Save old session' }))
    await waitFor(() =>
      expect(oldClient.getMutationCache().getAll()).toHaveLength(1),
    )

    // Act
    authState.userId = null
    view.rerender(
      <QueryClientProvider>
        <PendingWrite write={async () => pendingWrite} capture={capture} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(currentClient).not.toBe(oldClient))
    await act(async () => {
      finishWrite('Old account result')
      await pendingWrite
    })

    // Assert
    await waitFor(() =>
      expect(oldClient.getQueryData(queryKey)).toEqual({
        title: 'Old account result',
      }),
    )
    expect(currentClient.getQueryData(queryKey)).toBeUndefined()
    expect(screen.getByText('Empty session')).toBeVisible()
    // Neither the late result nor a write that waited for its second comes back.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY)).toBeNull()
    expect(currentClient.getQueryData(queryKey)).toBeUndefined()
    expect(screen.getByText('Empty session')).toBeVisible()
    expect(localStorage.getItem(LOCAL_NOTE_STORAGE_KEY)).toBe(
      '{"0":"Preserved draft"}',
    )
  })

  /** Puts queries into the storage as an earlier visit of one account left them.
   * @example keepFor('user_1', 'Saved journal')
   */
  function keepFor(accountId: string, title: string): void {
    const client = createQueryClient()
    clients.add(client)
    client.setQueryData(queryKey, { title, savedAt })
    localStorage.setItem(
      PERSISTED_QUERY_STORAGE_KEY,
      JSON.stringify({
        timestamp: Date.now(),
        buster: `orpc-v2-completion-count:${accountId}`,
        clientState: dehydrate(client),
      }),
    )
  }
  const page = (
    fetchJournal: () => Promise<{ savedAt: Date; title: string }>,
  ) => (
    <QueryClientProvider>
      <RestoredJournal fetchJournal={fetchJournal} />
    </QueryClientProvider>
  )

  // Value: protects=the queries of one person on a shared computer; fails_when=the next account sees or keeps them; no_claim=how Clerk ends a session.
  test('queries that another account kept are neither shown nor left in the storage', async () => {
    // Arrange — the first person reads, and closes the tab without a sign-out.
    const first = render(page(async () => ({ title: 'First person', savedAt })))
    expect(await screen.findByText(/^First person/)).toBeVisible()
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    expect(localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY)).toContain(
      'First person',
    )
    first.unmount()
    authState.userId = 'user_2'
    const { promise, resolve } = Promise.withResolvers<{
      savedAt: Date
      title: string
    }>()

    // Act
    render(page(async () => promise))

    // Assert
    expect(await screen.findByText('Empty')).toBeVisible()
    expect(localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY)).toBeNull()
    await act(async () => resolve({ title: 'Second person', savedAt }))
    expect(await screen.findByText(/^Second person/)).toBeVisible()
  })

  // Value: protects=the lines of a deleted or signed-out account while a second tab is open; fails_when=that tab writes its copy back; no_claim=that a real browser sends the event to its other tabs.
  test('lines that another tab has forgotten are not written back by this tab', async () => {
    // Arrange: this tab has restored and kept the lines, then the account is deleted in another tab
    const first = render(page(async () => ({ title: 'Private line', savedAt })))
    expect(await screen.findByText(/^Private line/)).toBeVisible()
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    first.unmount()
    render(page(async () => Promise.reject(new Error('Signed out'))))
    expect(await screen.findByText(/^Private line/)).toBeVisible()
    const client = [...clients].at(-1)

    // Act: the browser tells this tab, and something here changes later
    await act(async () => {
      await forgetInAnotherTab()
      await vi.advanceTimersByTimeAsync(2000)
      client?.setQueryData(['anything'], 'later')
      await vi.advanceTimersByTimeAsync(2000)
    })

    // Assert
    expect(await screen.findByText('Empty')).toBeVisible()
    expect(
      localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY) ?? '',
    ).not.toContain('Private line')
  })

  // Value: protects=the lines of a deleted account in a tab that heard nothing of the deletion; fails_when=it keeps them after the browser has forgotten them; no_claim=what stays on the screen of that tab.
  test.each([
    ['was still loading', 0],
    ['had just read them', 500],
  ])(
    'a tab that %s when the account was deleted keeps no line',
    async (_name, deletedAfterMs) => {
      // Arrange
      const { promise, resolve } = Promise.withResolvers<{
        savedAt: Date
        title: string
      }>()
      authState.userId = `user_deleted_after_${deletedAfterMs}`
      if (deletedAfterMs === 0) markAccountDeleted(authState.userId)
      render(page(async () => promise))
      await act(async () => resolve({ title: 'Private line', savedAt }))

      // Act: the first write waits for up to a second
      await act(async () => vi.advanceTimersByTimeAsync(deletedAfterMs))
      markAccountDeleted(authState.userId)
      await act(async () => vi.advanceTimersByTimeAsync(2000))

      // Assert
      expect(localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY)).toBeNull()
    },
  )

  // Value: protects=the lines of a deleted account on a shared screen; fails_when=lines that came with the page stay on it after the deletion; no_claim=that the server refuses the next request.
  test.each([
    ['while it was loading', 'before'],
    ['after it had loaded', 'later'],
    ['while its tab slept', 'asleep'],
  ])(
    'lines that came with a page leave it when the account is deleted %s',
    async (_name, moment) => {
      // Arrange
      const onServer = createQueryClient()
      onServer.setQueryData(queryKey, { title: 'Private line', savedAt })
      authState.userId = `user_deleted_${moment}`
      if (moment === 'before') markAccountDeleted(authState.userId)

      // Act
      render(
        <QueryClientProvider>
          <HydrationBoundary state={dehydrate(onServer)}>
            <RestoredJournal
              fetchJournal={async () => Promise.reject(new Error('Refused'))}
            />
          </HydrationBoundary>
        </QueryClientProvider>,
      )
      if (moment === 'later') {
        expect(await screen.findByText(/^Private line/)).toBeVisible()
        markAccountDeleted(authState.userId)
        await act(forgetInAnotherTab)
      }
      if (moment === 'asleep') {
        expect(await screen.findByText(/^Private line/)).toBeVisible()
        markAccountDeleted(authState.userId)
        act(() => void document.dispatchEvent(new Event('visibilitychange')))
      }
      await act(async () => vi.advanceTimersByTimeAsync(2000))

      // Assert
      expect(screen.getByText('Empty')).toBeVisible()
      expect(
        localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY) ?? '',
      ).not.toContain('Private line')
    },
  )

  // Value: protects=the lines of a deleted account in a tab that has no mark and heard nothing, and the lines of everybody whose sign-in only has to be renewed; fails_when=the first tab goes on with its lines, or the second one loses them; no_claim=how the server knows a deleted account.
  test.each([
    { answer: 'the sign-in ran out', isDeleted: false, shown: /^Private line/ },
    { answer: 'the account was deleted', isDeleted: true, shown: /^Empty/ },
  ])(
    'a tab that wakes up and hears that $answer shows $shown',
    async ({ isDeleted, shown }) => {
      // Arrange
      authState.userId = 'user_who_slept'
      const fetchJournal = vi
        .fn()
        .mockResolvedValueOnce({ title: 'Private line', savedAt })
        .mockRejectedValue(
          new ORPCError('UNAUTHORIZED', {
            data: isDeleted ? { isAccountDeleted: true } : undefined,
          }),
        )
      render(page(fetchJournal))
      expect(await screen.findByText(/^Private line/)).toBeVisible()
      await act(async () => vi.advanceTimersByTimeAsync(120_000))

      // Act
      await act(async () => {
        window.dispatchEvent(new Event('visibilitychange'))
        await vi.advanceTimersByTimeAsync(3000)
      })

      // Assert
      expect(fetchJournal.mock.calls.length).toBeGreaterThan(1)
      expect(screen.getByText(shown)).toBeVisible()
      expect(
        (localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY) ?? '').includes(
          'Private line',
        ),
      ).toBe(!isDeleted)
    },
  )

  // Value: protects=the lines of a deleted account in a browser that takes no cookie; fails_when=they come back, or the tab asks the server without end; no_claim=that somebody can sign in there.
  test('a tab whose browser refuses the mark forgets a deleted account once', async () => {
    // Arrange
    authState.userId = 'user_without_cookies'
    vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {})
    const fetchJournal = vi
      .fn()
      .mockResolvedValueOnce({ title: 'Private line', savedAt })
      .mockRejectedValue(
        new ORPCError('UNAUTHORIZED', { data: { isAccountDeleted: true } }),
      )
    render(page(fetchJournal))
    expect(await screen.findByText(/^Private line/)).toBeVisible()
    await act(async () => vi.advanceTimersByTimeAsync(120_000))

    // Act
    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(60_000)
    })

    // Assert
    expect(screen.getByText(/^Empty/)).toBeVisible()
    expect(
      localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY) ?? '',
    ).not.toContain('Private line')
    // The first answer, one refusal, and one more question with its three retries.
    expect(fetchJournal.mock.calls.length).toBeLessThanOrEqual(6)
    vi.restoreAllMocks()
  })

  // Value: protects=the same as above, before Clerk has loaded; fails_when=kept queries show while nobody knows whose they are; no_claim=none beyond protects.
  test('kept queries wait until Clerk has named the account', async () => {
    // Arrange
    keepFor('user_1', 'Saved journal')
    authState.isLoaded = false
    authState.userId = undefined
    const fetchJournal = vi.fn(async () => ({ title: 'New', savedAt }))
    const view = render(page(fetchJournal))
    await act(async () => vi.advanceTimersByTimeAsync(3000))
    expect(screen.getByText('Restoring')).toBeVisible()

    // Act
    authState.isLoaded = true
    authState.userId = 'user_1'
    view.rerender(page(fetchJournal))

    // Assert
    expect(await screen.findByText(/^Saved journal/)).toBeVisible()
    expect(fetchJournal).not.toHaveBeenCalled()
  })

  // Value: protects=a session that ended while no tab was open; fails_when=its queries stay on the computer; no_claim=none beyond protects.
  test('kept queries are deleted when a page opens signed out', async () => {
    // Arrange
    keepFor('user_1', 'Saved journal')
    authState.userId = null

    // Act
    render(<QueryClientProvider>Log in</QueryClientProvider>)

    // Assert
    expect(screen.getByText('Log in')).toBeVisible()
    expect(localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY)).toBeNull()
  })

  // Value: protects=a tab in which the account changes without a sign-out between; fails_when=the new account gets the client of the old one, or a late write puts the old queries back; no_claim=none beyond protects.
  test('another account in the same tab starts with an empty cache', async () => {
    // Arrange
    const fetchJournal = vi.fn(async () => ({
      title: `Journal of ${authState.userId}`,
      savedAt,
    }))
    const view = render(page(fetchJournal))
    expect(await screen.findByText(/^Journal of user_1/)).toBeVisible()

    // Act
    authState.userId = 'user_2'
    view.rerender(page(fetchJournal))

    // Assert
    expect(await screen.findByText(/^Journal of user_2/)).toBeVisible()
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    const kept = localStorage.getItem(PERSISTED_QUERY_STORAGE_KEY)
    expect(kept).toContain('Journal of user_2')
    expect(kept).not.toContain('Journal of user_1')
  })

  // Value: protects=every page in a browser that denies its storage; fails_when=the provider throws and nothing renders; no_claim=whether Clerk can sign in there.
  test('without storage the page renders and reads from the server', async () => {
    // Arrange
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    })

    // Act
    render(page(async () => ({ title: 'From the server', savedAt })))

    // Assert
    expect(await screen.findByText(/^From the server/)).toBeVisible()
    vi.restoreAllMocks()
  })
})
