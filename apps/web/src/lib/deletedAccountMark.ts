import { openStorage } from '@/lib/openStorage'

/** One entry for each account, so that deleting a second one keeps the mark of the first. */
const markOf = (clerkId: string): string =>
  `corelive-deleted-account.${clerkId}`

/**
 * Marks an account as deleted in this browser, for tabs that heard nothing of it.
 *
 * `forgetAccountInBrowser` calls it. The mark stays, because the account never comes back.
 * @param clerkId - Clerk ID of the deleted account.
 * @example markAccountDeleted('user_123')
 */
export function markAccountDeleted(clerkId: string): void {
  try {
    openStorage()?.setItem(markOf(clerkId), '')
  } catch {
    // The storage is full. The finished lines of a tab need far more room than this mark, so they do not
    // fit either. Never make room here: old drafts that exist nowhere else may be in it.
  }
}

/**
 * Tells whether an account was deleted in this browser, so that no tab keeps or shows its lines.
 *
 * The query provider asks before every write, and `AccountHydration` before it takes lines from a page.
 * @param clerkId - Clerk ID of the account.
 * @example isAccountMarkedDeleted('user_123') // => true
 */
export function isAccountMarkedDeleted(clerkId: string): boolean {
  return (openStorage()?.getItem(markOf(clerkId)) ?? null) !== null
}
