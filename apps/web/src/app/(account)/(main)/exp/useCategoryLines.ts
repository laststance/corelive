import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { DASHBOARD_REFRESH_INTERVAL_MS } from '@/app/(account)/(main)/home/_components/useDashboardFreshness'
import { collectLines } from '@/components/settings/collectLines'
import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { orpc } from '@/lib/orpc/client-query'
import type { DayDetailTask } from '@/server/schemas/completed'

/** How many lines the list starts with, and how many each "Show more" adds. */
const STEP = 50

/** Asks for the newest lines of a category, its subcategories included, as one answer.
 * @param count - How many lines.
 * @example useQuery(linesOf(3, 50))
 */
function linesOf(categoryId: number, count: number) {
  return queryOptions({
    // Below the key of the Journal, so whatever reads the Journal again reads this too.
    queryKey: [...orpc.completed.journal.key(), { categoryId, count }],
    queryFn: async ({ signal }) => {
      let total = 0
      const lines = await collectLines(
        async (page) =>
          orpc.completed.journal.call({ ...page, categoryId }, { signal }),
        (_done, all) => {
          total = all
        },
        count,
      )
      return { lines, total }
    },
    // Whoever opens a list later sees it as it is then.
    staleTime: 5_000,
    gcTime: 60_000,
  })
}

/**
 * Reads the finished lines of a category, newest first and with the ones of its subcategories.
 *
 * {@link CategoryLines} uses it while its list is open. Each answer holds all lines that the list shows, so no line is
 * missing or double when a Mac sends, undoes or moves one between two answers.
 * @param categoryId - A category that the server knows.
 * @returns The query, its lines, how many there are in all, and a way to show more of them.
 * @example const { query, lines, total, showMore } = useCategoryLines(3)
 */
export function useCategoryLines(categoryId: number) {
  const queryClient = useQueryClient()
  const [count, setCount] = useState(STEP)
  const query = useQuery({
    ...linesOf(categoryId, count),
    enabled: useClerkQueryReady(),
    // The numbers tell when a line comes or goes, but not when a Mac gives an old one other words.
    refetchInterval: DASHBOARD_REFRESH_INTERVAL_MS,
  })

  return {
    query,
    lines: query.data?.lines ?? [],
    total: query.data?.total ?? 0,
    /** How many lines the list asks for. It changes together with the lines. */
    count,
    /**
     * Shows older lines too. The list stays as it is until they are here.
     * @returns Whether it worked.
     */
    showMore: async (): Promise<boolean> => {
      try {
        await queryClient.fetchQuery({
          ...linesOf(categoryId, count + STEP),
          // A longer list from a moment ago would take back what the shown one knows already.
          staleTime: 0,
          // Without a connection it would wait for one, and say nothing.
          networkMode: 'always',
        })
      } catch {
        return false
      }
      setCount(count + STEP)
      return true
    },
  }
}

/** The name of a line for a key. Old web tasks and lines from a Mac have numbers of their own.
 * @example getLineKey({ source: 'completed', id: 11 }) // => 'completed-11'
 */
export function getLineKey({
  source,
  id,
}: Pick<DayDetailTask, 'source' | 'id'>): string {
  return `${source}-${id}`
}
