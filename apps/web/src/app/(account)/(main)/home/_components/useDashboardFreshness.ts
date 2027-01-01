'use client'

import {
  type Query,
  type QueryClient,
  type QueryKey,
  useQueryClient,
} from '@tanstack/react-query'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { orpc } from '@/lib/orpc/client-query'

/** How often a visible Home dashboard re-reads completions written by the desktop app. */
export const DASHBOARD_REFRESH_INTERVAL_MS = 15_000

/**
 * Keeps the Dashboard and EXP+ fresh while the desktop app writes elsewhere.
 *
 * Completions are created in the desktop app and reach the web only through
 * sync, so an open tab runs {@link refreshDashboardViews} on a timer, when
 * the window regains focus and when the tab becomes visible. Mounted once by
 * {@link Dashboard} and by {@link ExpView}.
 *
 * Overlapping dashboard refreshes and triggers from a hidden document are
 * skipped. Open day details refresh independently.
 *
 * @param intervalMs - Polling period; tests pass a small value.
 * @returns Nothing; subscribes for the component's lifetime.
 * @example
 * useDashboardFreshness() // refreshes every 15 s while visible
 */
export function useDashboardFreshness(
  intervalMs: number = DASHBOARD_REFRESH_INTERVAL_MS,
): void {
  const queryClient = useQueryClient()

  useCycleEffect(() => {
    let isRefreshInFlight = false
    /** What Home showed when its journal was read last. */
    let journalSignature: string | null = null

    const handleWake = (): void => {
      // Hidden tabs skip; a pending refresh absorbs overlapping triggers.
      if (isRefreshInFlight || document.visibilityState !== 'visible') return
      isRefreshInFlight = true
      journalSignature ??= readDashboardChangeSignature(queryClient)
      refreshDashboardViews(queryClient, journalSignature)
        .then((signature) => {
          journalSignature = signature
        })
        .catch(() => {
          // A failed refresh must not wedge the guard; the next trigger retries.
        })
        .finally(() => {
          isRefreshInFlight = false
        })
    }

    const intervalId = window.setInterval(handleWake, intervalMs)
    window.addEventListener('focus', handleWake)
    document.addEventListener('visibilitychange', handleWake)
    return (): void => {
      window.clearInterval(intervalId)
      window.removeEventListener('focus', handleWake)
      document.removeEventListener('visibilitychange', handleWake)
    }
  }, [intervalMs, queryClient])
}

/**
 * Re-reads Home's single-request views, then the completed journal only when they changed since
 * the journal was read last.
 *
 * Invalidating an active infinite query refetches every page it has loaded, so
 * a journal scrolled deep into history would cost one request per page on
 * every tick. The heatmap and the category list are one request each and
 * change whenever a completion lands, is undone or moves category, so they
 * serve as the change signal. An open day outside of the shown year is its own
 * signal. Called by {@link useDashboardFreshness}; local
 * mutations and peer-window broadcasts keep using `invalidateCategoryViews`,
 * which always refreshes the journal.
 *
 * @param queryClient - The client whose Home queries are refreshed.
 * @param journalSignature - What {@link readDashboardChangeSignature} said when the journal was read.
 * @returns The signature that the journal stands for now: the old one when it could not be read, so
 *   the next refresh tries again.
 * @example
 * signature = await refreshDashboardViews(queryClient, signature) // journal refetched only if the heatmap or categories moved
 */
async function refreshDashboardViews(
  queryClient: QueryClient,
  journalSignature: string,
): Promise<string> {
  const refresh = Promise.all([
    queryClient.invalidateQueries({ queryKey: orpc.category.list.key() }),
    queryClient.invalidateQueries({ queryKey: orpc.completed.heatmap.key() }),
    queryClient.invalidateQueries({ queryKey: orpc.home.bootstrap.key() }),
  ])

  const journalKey = orpc.completed.journal.key()
  const idleDays = {
    queryKey: orpc.completed.dayDetail.key(),
    predicate: (query: Query): boolean => query.state.fetchStatus === 'idle',
  }
  const openDays = queryClient
    .getQueryCache()
    .findAll({ ...idleDays, type: 'active' })
    .map((day) => ({ day, before: JSON.stringify(day.state.data) }))
  /** A day outside of the shown year is in no heatmap, so its own lines tell that the journal is old. */
  const readJournalOfChangedDay = async (): Promise<void> => {
    await queryClient.invalidateQueries(idleDays)
    await refresh
    const hasYearChanged =
      readDashboardChangeSignature(queryClient) !== journalSignature
    const hasDayChanged = openDays.some(
      ({ day, before }) => JSON.stringify(day.state.data) !== before,
    )
    if (hasDayChanged && !hasYearChanged)
      await queryClient.invalidateQueries(
        { queryKey: journalKey },
        { cancelRefetch: false },
      )
  }
  // An open day dialog may be slow. Skip its pending request and keep polling the dashboard.
  void readJournalOfChangedDay().catch(() => undefined)

  await refresh
  // Somebody waits for lines right now. Reading all pages again would throw that away, and an answer that is on its
  // way can be older than the change, so the next refresh looks again.
  const isJournalBusy =
    queryClient.isFetching({ queryKey: journalKey, type: 'active' }) > 0
  if (isJournalBusy) return journalSignature
  const isOutdated = (queryKey: QueryKey): boolean =>
    queryClient
      .getQueryCache()
      .findAll({ queryKey, type: 'active' })
      .some(hasFailedRefresh)
  const signature = readDashboardChangeSignature(queryClient)
  // Unchanged heatmap and categories mean no completion moved: skip the per-page journal refetch.
  // A heatmap that could not be read is unchanged too, and says nothing about the journal.
  if (
    signature === journalSignature &&
    !isOutdated(journalKey) &&
    !isOutdated(orpc.completed.heatmap.key())
  )
    return signature
  await queryClient.invalidateQueries({ queryKey: journalKey })
  return isOutdated(journalKey) ? journalSignature : signature
}

/**
 * Tells whether a query shows old entries because its last refresh failed.
 * One that never loaded, or whose next page failed, has a Retry button of its own; reading it
 * again from here would take that button away.
 * @example hasFailedRefresh(queryClient.getQueryCache().find({ queryKey })!) // => false
 */
function hasFailedRefresh({ state }: Query): boolean {
  return (
    state.status === 'error' &&
    state.data !== undefined &&
    !state.fetchMeta?.fetchMore
  )
}

/**
 * Serializes the cached heatmap and category list for {@link refreshDashboardViews}' change check.
 * @param queryClient - The client holding the cached views.
 * @returns A JSON string that differs whenever either view's cached data differs.
 * @example
 * readDashboardChangeSignature(queryClient) // => '[[[["completed","heatmap"],…]],[…]]'
 */
function readDashboardChangeSignature(queryClient: QueryClient): string {
  return JSON.stringify([
    queryClient.getQueriesData({ queryKey: orpc.completed.heatmap.key() }),
    queryClient.getQueriesData({ queryKey: orpc.category.list.key() }),
  ])
}
