import {
  InfiniteQueryObserver,
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { orpc } from '@/lib/orpc/client-query'

import {
  DASHBOARD_REFRESH_INTERVAL_MS,
  useDashboardFreshness,
} from './useDashboardFreshness'

const INTERVAL_MS = 1_000
/** One refresh invalidates the category list, heatmap, day detail and home bootstrap. */
const INVALIDATIONS_PER_REFRESH = 4

/**
 * Pins `document.visibilityState` for the spec.
 * @param state - The visibility the document should report.
 * @returns Nothing.
 * @example
 * setVisibility('hidden')
 */
function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  })
}

/**
 * Mounts the hook under a fresh QueryClient.
 * @param intervalMs - Polling period handed to the hook.
 * @returns The QueryClient the hook invalidates.
 * @example
 * const client = mountFreshness(INTERVAL_MS)
 */
function mountFreshness(intervalMs: number = INTERVAL_MS): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  renderHook(() => useDashboardFreshness(intervalMs), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
  return client
}

/**
 * Makes the next refresh of one cached view come back with different data, as a new completion would.
 * @param client - The client the hook refreshes.
 * @param changedKey - The view whose refetch returns `changedData`.
 * @param changedData - What the refetch stores.
 * @returns Nothing; later invalidations pass through to the real client.
 * @example
 * changeDataOnRefresh(client, orpc.completed.heatmap.key(), { total: 2 })
 */
function changeDataOnRefresh(
  client: QueryClient,
  changedKey: readonly unknown[],
  changedData: unknown,
): void {
  const invalidate = client.invalidateQueries.bind(client)
  vi.spyOn(client, 'invalidateQueries').mockImplementation(
    async (filters, options) => {
      // Stand in for the refetch: the server answers with newer data.
      if (JSON.stringify(filters?.queryKey) === JSON.stringify(changedKey))
        client.setQueryData(changedKey, changedData)
      return invalidate(filters, options)
    },
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  setVisibility('visible')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  setVisibility('visible')
})

describe('useDashboardFreshness', () => {
  test('defaults to refreshing every 15 seconds', () => {
    // Arrange / Act / Assert
    expect(DASHBOARD_REFRESH_INTERVAL_MS).toBe(15_000)
  })

  test('marks the activity heatmap stale after one visible interval', async () => {
    // Arrange
    const client = mountFreshness()
    const heatmapKey = orpc.completed.heatmap.key()
    client.setQueryData(heatmapKey, { total: 1 })

    // Act
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVAL_MS)
    })

    // Assert
    expect(client.getQueryState(heatmapKey)?.isInvalidated).toBe(true)
  })

  test('leaves the loaded journal pages alone when no completion moved', async () => {
    // Arrange
    const client = mountFreshness()
    const journalKey = orpc.completed.journal.key()
    client.setQueryData(orpc.completed.heatmap.key(), { total: 1 })
    client.setQueryData(journalKey, { fixture: 'three loaded pages' })

    // Act
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVAL_MS)
    })

    // Assert
    expect(client.getQueryState(journalKey)?.isInvalidated).toBe(false)
  })

  test('re-reads the journal when the refreshed heatmap shows a new completion', async () => {
    // Arrange
    const client = mountFreshness()
    const heatmapKey = orpc.completed.heatmap.key()
    const journalKey = orpc.completed.journal.key()
    client.setQueryData(heatmapKey, { total: 1 })
    client.setQueryData(journalKey, { fixture: 'old journal' })
    changeDataOnRefresh(client, heatmapKey, { total: 2 })

    // Act
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVAL_MS)
    })

    // Assert
    expect(client.getQueryState(journalKey)?.isInvalidated).toBe(true)
  })

  test('a refresh waits while somebody loads older lines, and the next one reads the list again', async () => {
    // Arrange
    const client = mountFreshness()
    const categoryKey = orpc.category.list.key()
    client.setQueryData(categoryKey, { categories: [{ completionCount: 60 }] })
    let sendPage = (): void => undefined
    const askedOffsets: number[] = []
    const observer = new InfiniteQueryObserver(client, {
      queryKey: orpc.completed.journal.key(),
      queryFn: async ({ pageParam }) => {
        askedOffsets.push(pageParam)
        if (pageParam === 50)
          await new Promise<void>((resolve) => {
            sendPage = resolve
          })
        return { next: pageParam === 0 ? 50 : undefined }
      },
      initialPageParam: 0,
      getNextPageParam: (page: { next?: number }) => page.next,
    })
    const stop = observer.subscribe(() => undefined)
    await vi.advanceTimersByTimeAsync(0)
    const more = observer.fetchNextPage({ cancelRefetch: false })
    changeDataOnRefresh(client, categoryKey, {
      categories: [{ completionCount: 61 }],
    })

    // Act
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVAL_MS)
    })

    // Assert
    expect(askedOffsets).toEqual([0, 50])
    sendPage()
    expect((await more).data?.pages).toHaveLength(2)

    // Act
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVAL_MS)
    })

    // Assert
    expect(askedOffsets.slice(0, 3)).toEqual([0, 50, 0])
    stop()
    sendPage()
  })

  test('re-reads the journal when the refreshed category list changed', async () => {
    // Arrange
    const client = mountFreshness()
    const categoryKey = orpc.category.list.key()
    const journalKey = orpc.completed.journal.key()
    client.setQueryData(categoryKey, { categories: ['General', 'Reading'] })
    client.setQueryData(journalKey, { fixture: 'old journal' })
    changeDataOnRefresh(client, categoryKey, { categories: ['General'] })

    // Act
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVAL_MS)
    })

    // Assert
    expect(client.getQueryState(journalKey)?.isInvalidated).toBe(true)
  })

  // Value: protects=a journal that could not be read once; fails_when=the next refresh sees no change and leaves the old entries until a reload; no_claim=a journal that is not on the screen.
  test('reads an open journal again after it failed, and then leaves it alone', async () => {
    // Arrange
    const client = mountFreshness()
    const heatmapKey = orpc.completed.heatmap.key()
    const journalKey = orpc.completed.journal.key()
    client.setQueryData(heatmapKey, { total: 1 })
    client.setQueryData(journalKey, { page: 'old' })
    const readJournal = vi
      .fn(async () => ({ page: 'new' }))
      .mockRejectedValueOnce(new Error('Network error'))
    const readHeatmap = vi.fn(async () => ({ total: 2 }))
    const stops = [
      new QueryObserver(client, { queryKey: heatmapKey, queryFn: readHeatmap }),
      new QueryObserver(client, { queryKey: journalKey, queryFn: readJournal }),
    ].map((observer) => observer.subscribe(() => undefined))

    // Act
    await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS * 4))

    // Assert
    expect(readHeatmap).toHaveBeenCalledTimes(4)
    expect(client.getQueryData(journalKey)).toEqual({ page: 'new' })
    expect(readJournal).toHaveBeenCalledTimes(2)
    for (const stop of stops) stop()
    client.clear()
  })

  // Value: protects=a journal after a category was renamed on this page; fails_when=its refresh failed before the first poll, and no poll reads it again; no_claim=none beyond protects.
  test('reads a journal again whose refresh failed before the first poll', async () => {
    // Arrange — the rename has refreshed the other views already.
    const client = mountFreshness()
    const journalKey = orpc.completed.journal.key()
    client.setQueryData(orpc.completed.heatmap.key(), { total: 1 })
    client.setQueryData(journalKey, { page: 'old' })
    const readJournal = vi
      .fn(async () => ({ page: 'new' }))
      .mockRejectedValueOnce(new Error('Network error'))
    const stop = new QueryObserver(client, {
      queryKey: journalKey,
      queryFn: readJournal,
    }).subscribe(() => undefined)
    await act(async () => client.invalidateQueries({ queryKey: journalKey }))
    expect(client.getQueryData(journalKey)).toEqual({ page: 'old' })

    // Act
    await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS * 3))

    // Assert
    expect(client.getQueryData(journalKey)).toEqual({ page: 'new' })
    expect(readJournal).toHaveBeenCalledTimes(2)
    stop()
    client.clear()
  })

  // Value: protects="Retry loading more" in the journal; fails_when=a poll takes a failed next page for a failed refresh and reads every loaded page again; no_claim=none beyond protects.
  test('leaves a failed next page to its own Retry button', async () => {
    // Arrange
    const client = mountFreshness()
    client.setQueryData(orpc.completed.heatmap.key(), { total: 1 })
    const readPage = vi.fn(async ({ pageParam }: { pageParam: unknown }) => {
      if (pageParam === 1) throw new Error('Network error')
      return 'first page'
    })
    const observer = new InfiniteQueryObserver(client, {
      queryKey: orpc.completed.journal.key(),
      queryFn: readPage,
      initialPageParam: 0,
      getNextPageParam: () => 1,
    })
    const stop = observer.subscribe(() => undefined)
    await act(async () => vi.advanceTimersByTimeAsync(0))
    await act(async () => observer.fetchNextPage())
    expect(readPage).toHaveBeenCalledTimes(2)

    // Act
    await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS * 2))

    // Assert
    expect(readPage).toHaveBeenCalledTimes(2)
    stop()
    client.clear()
  })

  // Value: protects=the "Retry journal" button; fails_when=every refresh reads a journal that never loaded, and the button comes and goes; no_claim=none beyond protects.
  test('leaves a journal that never loaded to its Retry button', async () => {
    // Arrange
    const client = mountFreshness()
    client.setQueryData(orpc.completed.heatmap.key(), { total: 1 })
    const readJournal = vi.fn(async () => {
      throw new Error('Network error')
    })
    const stop = new QueryObserver(client, {
      queryKey: orpc.completed.journal.key(),
      queryFn: readJournal,
    }).subscribe(() => undefined)
    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(readJournal).toHaveBeenCalledOnce()

    // Act
    await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS * 3))

    // Assert
    expect(readJournal).toHaveBeenCalledOnce()
    stop()
    client.clear()
  })

  // Value: protects=a change that "Retry activity" brought; fails_when=only the heatmap shows it and the journal stays old; no_claim=none beyond protects.
  test('reads the journal when something else has refreshed the heatmap', async () => {
    // Arrange
    const client = mountFreshness()
    const heatmapKey = orpc.completed.heatmap.key()
    const journalKey = orpc.completed.journal.key()
    client.setQueryData(heatmapKey, { total: 1 })
    client.setQueryData(journalKey, { page: 'old' })
    await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS))
    expect(client.getQueryState(journalKey)?.isInvalidated).toBe(false)

    // Act
    client.setQueryData(heatmapKey, { total: 2 })
    await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS))

    // Assert
    expect(client.getQueryState(journalKey)?.isInvalidated).toBe(true)
  })

  test('does not refresh while the document is hidden', async () => {
    // Arrange
    setVisibility('hidden')
    const client = mountFreshness()
    const heatmapKey = orpc.completed.heatmap.key()
    client.setQueryData(heatmapKey, { total: 1 })

    // Act
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVAL_MS * 3)
    })

    // Assert
    expect(client.getQueryState(heatmapKey)?.isInvalidated).toBe(false)
  })

  test('refreshes when the window regains focus', async () => {
    // Arrange
    const client = mountFreshness()
    const heatmapKey = orpc.completed.heatmap.key()
    client.setQueryData(heatmapKey, { total: 1 })

    // Act
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })

    // Assert
    expect(client.getQueryState(heatmapKey)?.isInvalidated).toBe(true)
  })

  test('refreshes when the tab becomes visible again', async () => {
    // Arrange
    const client = mountFreshness()
    const heatmapKey = orpc.completed.heatmap.key()
    client.setQueryData(heatmapKey, { total: 1 })

    // Act
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    // Assert
    expect(client.getQueryState(heatmapKey)?.isInvalidated).toBe(true)
  })

  test('drops interval, focus and visibility triggers that arrive during one pending refresh', async () => {
    // Arrange
    const client = mountFreshness()
    const pendingRefresh = Promise.withResolvers<void>()
    const spy = vi
      .spyOn(client, 'invalidateQueries')
      .mockReturnValue(pendingRefresh.promise)

    // Act
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVAL_MS)
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    })

    // Assert
    expect(spy).toHaveBeenCalledTimes(INVALIDATIONS_PER_REFRESH)
    await act(async () => pendingRefresh.resolve())
  })

  test('keeps polling activity without restarting a pending day detail request', async () => {
    // Arrange
    const client = mountFreshness()
    const heatmapKey = orpc.completed.heatmap.key()
    const dayDetailKey = orpc.completed.dayDetail.key()
    client.setQueryData(heatmapKey, { total: 1 })
    client.setQueryData(dayDetailKey, { count: 1 })
    const pendingDay = Promise.withResolvers<{ count: number }>()
    const abortDay = vi.fn()
    const readDay = vi.fn(async ({ signal }: { signal: AbortSignal }) => {
      signal.addEventListener('abort', abortDay)
      return pendingDay.promise
    })
    const readHeatmap = vi.fn(async () => ({ total: 1 }))
    const unsubscribeDay = new QueryObserver(client, {
      queryKey: dayDetailKey,
      queryFn: readDay,
    }).subscribe(() => undefined)
    const unsubscribeHeatmap = new QueryObserver(client, {
      queryKey: heatmapKey,
      queryFn: readHeatmap,
    }).subscribe(() => undefined)

    try {
      // Act
      await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS * 3))

      // Assert
      expect(readHeatmap).toHaveBeenCalledTimes(3)
      expect(readDay).toHaveBeenCalledOnce()
      expect(abortDay).not.toHaveBeenCalled()

      // Act
      await act(async () => pendingDay.resolve({ count: 2 }))

      // Assert
      expect(client.getQueryData(dayDetailKey)).toEqual({ count: 2 })
    } finally {
      unsubscribeDay()
      unsubscribeHeatmap()
      client.clear()
    }
  })

  // Value: protects=one line with one text on the Dashboard; fails_when=an open day outside of the shown year gets other words and the journal below keeps the old ones, or an unchanged day reads it again; no_claim=which days the heatmap covers.
  test('the journal gets the new words of an open day that is older than the shown year', async () => {
    // Arrange
    const client = mountFreshness()
    const readJournal = vi.fn(async () => ({ entries: [] }))
    const readDay = vi
      .fn()
      .mockResolvedValueOnce({ tasks: [{ title: 'Fix the menu' }] })
      .mockResolvedValueOnce({ tasks: [{ title: 'Fix the menu' }] })
      .mockResolvedValue({ tasks: [{ title: 'Fix the door' }] })
    const stops = [
      new QueryObserver(client, {
        queryKey: orpc.completed.heatmap.key(),
        queryFn: async () => ({ contentHash: '9f86d0' }),
      }),
      new QueryObserver(client, {
        queryKey: orpc.completed.journal.key(),
        queryFn: readJournal,
      }),
      new QueryObserver(client, {
        queryKey: orpc.completed.dayDetail.key(),
        queryFn: readDay,
      }),
    ].map((observer) => observer.subscribe(() => undefined))
    await act(async () => vi.advanceTimersByTimeAsync(0))

    // Act: nothing has changed.
    await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS))

    // Assert
    expect(readDay).toHaveBeenCalledTimes(2)
    expect(readJournal).toHaveBeenCalledTimes(1)

    // Act: a Mac has given the line other words.
    await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS))

    // Assert
    expect(readJournal).toHaveBeenCalledTimes(2)

    // Act
    await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS * 2))

    // Assert
    expect(readJournal).toHaveBeenCalledTimes(2)
    for (const stop of stops) stop()
    client.clear()
  })

  test('opening a day is no reason to read the journal again', async () => {
    // Arrange
    const client = mountFreshness()
    const readJournal = vi.fn(async () => ({ entries: [] }))
    const stopJournal = new QueryObserver(client, {
      queryKey: orpc.completed.journal.key(),
      queryFn: readJournal,
    }).subscribe(() => undefined)
    await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS))

    // Act
    const stopDay = new QueryObserver(client, {
      queryKey: orpc.completed.dayDetail.key(),
      queryFn: async () => ({ tasks: [{ title: 'Fix the menu' }] }),
    }).subscribe(() => undefined)
    await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS * 2))

    // Assert
    expect(readJournal).toHaveBeenCalledTimes(1)
    stopDay()
    stopJournal()
    client.clear()
  })

  test('a line of the shown year with other words reads the journal once, not twice', async () => {
    // Arrange
    const client = mountFreshness()
    const readJournal = vi.fn(async () => ({ entries: [] }))
    const readOnceMore = (before: unknown, after: unknown) =>
      vi.fn().mockResolvedValueOnce(before).mockResolvedValue(after)
    const stops = [
      new QueryObserver(client, {
        queryKey: orpc.completed.heatmap.key(),
        queryFn: readOnceMore({ contentHash: '9f86d0' }, { contentHash: 'a1' }),
      }),
      new QueryObserver(client, {
        queryKey: orpc.completed.journal.key(),
        queryFn: readJournal,
      }),
      new QueryObserver(client, {
        queryKey: orpc.completed.dayDetail.key(),
        queryFn: readOnceMore(
          { tasks: [{ title: 'Fix the menu' }] },
          { tasks: [{ title: 'Fix the door' }] },
        ),
      }),
    ].map((observer) => observer.subscribe(() => undefined))
    await act(async () => vi.advanceTimersByTimeAsync(0))

    // Act
    await act(async () => vi.advanceTimersByTimeAsync(INTERVAL_MS * 3))

    // Assert
    expect(readJournal).toHaveBeenCalledTimes(2)
    for (const stop of stops) stop()
    client.clear()
  })

  test('refreshes again on the next trigger after a rejected refresh', async () => {
    // Arrange
    const client = mountFreshness()
    const spy = vi
      .spyOn(client, 'invalidateQueries')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined)
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(spy).toHaveBeenCalledTimes(INVALIDATIONS_PER_REFRESH)

    // Act
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })

    // Assert
    expect(spy).toHaveBeenCalledTimes(INVALIDATIONS_PER_REFRESH * 2)
  })
})
