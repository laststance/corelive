import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useState } from 'react'

import { useDashboardFreshness } from '@/app/(account)/(main)/home/_components/useDashboardFreshness'
import { useMounted } from '@/hooks/use-mounted'
import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import { orpc } from '@/lib/orpc/client-query'
import { isServerFailure } from '@/lib/orpc/isServerFailure'

import { gatherExp, type ExpCategory } from './lib/gatherExp'

/** What the page knows about today, as one answer, so that it never says two things at once. */
type TodayState =
  | 'offline'
  | 'failed'
  /** The numbers on the page are the ones from before. */
  | 'outdated'
  /** The account has no finished line at all. */
  | 'new account'
  | 'loading'
  | 'known'

/** Whether a question was never answered. It stays so while it is asked again, so the message does not blink. */
const hasNoAnswer = ({
  data,
  errorUpdateCount,
}: Pick<UseQueryResult, 'data' | 'errorUpdateCount'>): boolean =>
  data === undefined && errorUpdateCount > 0

/**
 * Reads the numbers of EXP+ and keeps them fresh.
 *
 * {@link ExpView} calls it. The totals are the cached answer that the sidebar shows too, and today comes from
 * the lines of the local day.
 * @returns The categories once they are known, what is known about today, and a way to ask again.
 * @example const { categories, todayState, retry } = useExpNumbers()
 */
export function useExpNumbers() {
  const isClerkQueryReady = useClerkQueryReady()
  const day = useLocalDayKey()
  useDashboardFreshness()
  const list = useQuery({
    ...orpc.category.list.queryOptions({}),
    enabled: isClerkQueryReady,
  })
  // At midnight the day of the question changes, and the numbers of yesterday are gone at once.
  const today = useQuery({
    ...orpc.completed.dayDetail.queryOptions({
      input: {
        date: day,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    }),
    enabled: isClerkQueryReady,
  })
  // The server HTML has no numbers, but saved ones can already be here on the first client render.
  const isMounted = useMounted()
  const [isRetrying, setIsRetrying] = useState(false)
  /** When somebody tried last without success. The same words again would look as if the button did nothing. */
  const [lastTry, setLastTry] = useState<Date | null>(null)
  // A new try forgets the reason, and the message about it stays until there is an answer.
  const [failure, setFailure] = useState<Error | null>(null)
  if (list.error && list.error !== failure) setFailure(list.error)

  const categories: ExpCategory[] | undefined =
    isMounted && list.data
      ? gatherExp(list.data.categories, today.data?.categories)
      : undefined
  const allLines = (categories ?? []).reduce((all, { total }) => all + total, 0)
  const hasProblem =
    hasNoAnswer(list) || hasNoAnswer(today) || list.isError || today.isError
  // The page has recovered by itself, so a later failure is another one.
  if (lastTry && !hasProblem) setLastTry(null)
  const readTodayState = (): TodayState => {
    if (list.isPaused || today.isPaused) return 'offline'
    if (hasNoAnswer(today)) return 'failed'
    if (list.isError || today.isError) return 'outdated'
    // Today can be the newer answer of the two, and then the account has its first line already.
    if (allLines === 0) return today.data?.count ? 'loading' : 'new account'
    return today.data ? 'known' : 'loading'
  }

  return {
    day,
    categories,
    todayState: readTodayState(),
    /** Finished lines of today, each one once. It is the number of lines that the day itself shows. */
    todayCount: today.data?.count ?? 0,
    isOffline: list.isPaused,
    /** The last answer about the categories came, so their totals are not old ones. */
    areTotalsCurrent: !list.isError,
    hasFailed: isMounted && (hasNoAnswer(list) || list.isPaused),
    isServerError: isServerFailure(failure),
    isRetrying,
    lastTry,
    /** Asks for both answers again. @returns Whether the message that the button belongs to is gone. */
    retry: async (): Promise<boolean> => {
      setIsRetrying(true)
      const answers = await Promise.all([list.refetch(), today.refetch()])
      const hasWorked = answers.every(({ isError }) => !isError)
      setLastTry(hasWorked ? null : new Date())
      setIsRetrying(false)
      // Without the categories there was only one message, and it goes away with them.
      return categories ? hasWorked : !answers[0].isError
    },
  }
}
