import { SELECTED_CATEGORY_STORAGE_KEY } from '@/hooks/useSelectedCategory'
import {
  THEME_OWNER_STORAGE_KEY,
  THEME_STORAGE_KEY,
} from '@/lib/constants/theme'
import { openStorage } from '@/lib/openStorage'

/**
 * Removes what this browser keeps of one account, after the account was deleted.
 *
 * It takes away only entries that are known to belong to the account. Anything else stays, because the
 * editor that the website had once kept drafts only in the browser. {@link DeleteAccount} calls it, and
 * `useForgetQueries` for the kept finished lines.
 * @param clerkId - Clerk ID of the deleted account.
 * @example forgetAccountInBrowser('user_123')
 */
export function forgetAccountInBrowser(clerkId: string): void {
  const storage = openStorage()
  if (!storage) return
  // It names no account, but it is a category of the one that was open last.
  storage.removeItem(SELECTED_CATEGORY_STORAGE_KEY)
  // Without its owner, the next person would start with this theme.
  if (storage.getItem(THEME_OWNER_STORAGE_KEY) === clerkId) {
    storage.removeItem(THEME_STORAGE_KEY)
    storage.removeItem(THEME_OWNER_STORAGE_KEY)
  }
  const keys = Array.from({ length: storage.length }, (_, index) =>
    storage.key(index),
  )
  for (const key of keys)
    // The mark of the deletion ends with the ID too, and has to stay: `corelive_deleted_user_123`.
    if (key?.endsWith(`.${clerkId}`)) storage.removeItem(key)
}
