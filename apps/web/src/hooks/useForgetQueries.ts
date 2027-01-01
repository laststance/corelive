import { useQueryClient } from '@tanstack/react-query'

import { setCategoryNotice } from '@/lib/categoryNotice'
import { PERSISTED_QUERY_STORAGE_KEY } from '@/lib/constants/query'
import { tellTabsToForget } from '@/lib/forgottenQueries'
import { forgetKeptUndos } from '@/lib/keptUndo'
import { openStorage } from '@/lib/openStorage'

/**
 * Removes the copy of the finished lines that the browser keeps for a faster start.
 *
 * `QueryClientProvider` does it when Clerk reports that nobody is signed in. After logging out that
 * is too late: the start page has no such provider any more, so {@link useLogout} and the deletion of
 * an account call this themselves.
 * @returns The action. The queries in memory go first, so that a late write keeps an empty copy. The other
 * tabs forget theirs too.
 * @example const forgetQueries = useForgetQueries()
 */
export function useForgetQueries(): () => void {
  const queryClient = useQueryClient()
  return (): void => {
    queryClient.clear()
    openStorage()?.removeItem(PERSISTED_QUERY_STORAGE_KEY)
    forgetKeptUndos()
    // The name of a category and its Undo belong to the account too.
    setCategoryNotice(queryClient, null)
    tellTabsToForget()
  }
}
