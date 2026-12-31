import { useQueryClient } from '@tanstack/react-query'

import { PERSISTED_QUERY_STORAGE_KEY } from '@/lib/constants/query'
import { openStorage } from '@/lib/openStorage'

/**
 * Removes the copy of the finished lines that the browser keeps for a faster start.
 *
 * `QueryClientProvider` does it when Clerk reports that nobody is signed in. After logging out that
 * is too late: the start page has no such provider any more, so {@link useLogout} and the deletion of
 * an account call this themselves.
 * @returns The action. The queries in memory go first, so that a late write keeps an empty copy.
 * @example const forgetQueries = useForgetQueries()
 */
export function useForgetQueries(): () => void {
  const queryClient = useQueryClient()
  return (): void => {
    queryClient.clear()
    const storage = openStorage()
    if (!storage) return
    try {
      // The other tabs forget their copy when this entry goes, and the browser tells them only of
      // an entry that was there.
      storage.setItem(PERSISTED_QUERY_STORAGE_KEY, '')
    } catch {
      // A full storage takes no copy from another tab either.
    }
    storage.removeItem(PERSISTED_QUERY_STORAGE_KEY)
  }
}
