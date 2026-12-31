import { SELECTED_CATEGORY_STORAGE_KEY } from '@/hooks/useSelectedCategory'
import { deletedAccountKey } from '@/lib/constants/query'
import {
  THEME_OWNER_STORAGE_KEY,
  THEME_STORAGE_KEY,
} from '@/lib/constants/theme'
import { openStorage } from '@/lib/openStorage'

/**
 * Removes what this browser keeps of one account, after the account was deleted.
 *
 * Kept queries hold finished lines, and other entries carry the ID of their account in their name or
 * their value. Entries of another person who uses this browser stay. The ID itself stays too, so that
 * no other tab writes the finished lines back. {@link DeleteAccount} calls it.
 * @param clerkId - Clerk ID of the deleted account.
 * @example forgetAccountInBrowser('user_123')
 */
export function forgetAccountInBrowser(clerkId: string): void {
  const storage = openStorage()
  if (!storage) return
  // It names no account, but it is a category of the one that was open last.
  storage.removeItem(SELECTED_CATEGORY_STORAGE_KEY)
  // Without its owner, the next person would start with this theme.
  if (storage.getItem(THEME_OWNER_STORAGE_KEY) === clerkId)
    storage.removeItem(THEME_STORAGE_KEY)
  const keys = Array.from({ length: storage.length }, (_, index) =>
    storage.key(index),
  )
  for (const key of keys) {
    if (key === null) continue
    if (key.includes(clerkId) || storage.getItem(key)?.includes(clerkId))
      storage.removeItem(key)
  }
  try {
    storage.setItem(deletedAccountKey(clerkId), '')
  } catch {
    // The storage is full. Nothing in it is worth as much as this mark: the server has the rest.
    storage.clear()
    try {
      storage.setItem(deletedAccountKey(clerkId), '')
    } catch {
      // This browser stores nothing at all, so no tab can write lines back either.
    }
  }
}
