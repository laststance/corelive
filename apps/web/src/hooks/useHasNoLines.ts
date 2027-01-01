import { useQuery } from '@tanstack/react-query'

import { useMounted } from '@/hooks/use-mounted'
import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { orpc } from '@/lib/orpc/client-query'

/**
 * Tells whether the account has no finished line at all, from the numbers of its categories.
 *
 * The search of the page header asks it, because a new account has nothing to search.
 * @returns False while the categories are not known.
 * @example if (useHasNoLines()) return null
 */
export function useHasNoLines(): boolean {
  const isMounted = useMounted()
  const { data } = useQuery({
    ...orpc.category.list.queryOptions({}),
    enabled: useClerkQueryReady(),
  })
  return (
    // The server does not know it, so the first paint is the same there and here.
    isMounted &&
    data !== undefined &&
    data.categories.every(({ completionCount }) => completionCount === 0)
  )
}
