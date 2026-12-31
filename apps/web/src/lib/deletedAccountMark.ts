import { ORPCError } from '@orpc/client'

import { openStorage } from '@/lib/openStorage'
import { AccountDeletedDataSchema } from '@/server/schemas/account'

/** One mark for each account, so that deleting a second one keeps the mark of the first. */
const markOf = (clerkId: string): string => `corelive_deleted_${clerkId}`
/** What this tab knows itself. */
const deletedAccounts = new Set<string>()
/** The longest time that browsers keep a cookie. A tab from before the deletion is not that old. */
const MARK_MAX_AGE_SECONDS = 400 * 24 * 60 * 60

/**
 * Marks an account as deleted in this browser, for tabs that heard nothing of it.
 *
 * The mark stands in a cookie and in localStorage: a browser can refuse or drop the first, and the
 * second can be full. The account never comes back, so nobody takes the mark away. The deletion calls
 * it, and every tab that learns of it from the server.
 * @param clerkId - Clerk ID of the deleted account.
 * @example markAccountDeleted('user_123')
 */
export function markAccountDeleted(clerkId: string): void {
  deletedAccounts.add(clerkId)
  document.cookie = [
    `${markOf(clerkId)}=1`,
    'path=/',
    `max-age=${MARK_MAX_AGE_SECONDS}`,
    'samesite=lax',
  ].join('; ')
  try {
    openStorage()?.setItem(markOf(clerkId), '1')
  } catch {
    // It is full, and the cookie has the mark. Never make room here: old drafts that exist nowhere
    // else may be in it.
  }
}

/**
 * Tells whether an account was deleted in this browser, so that no tab keeps or shows its lines.
 *
 * The query provider asks before every write and whenever its tab comes into sight. `AccountHydration`
 * asks before it takes lines from a page.
 * @param clerkId - Clerk ID of the account.
 * @example isAccountMarkedDeleted('user_123') // => true
 */
export function isAccountMarkedDeleted(clerkId: string): boolean {
  return (
    deletedAccounts.has(clerkId) ||
    document.cookie.split('; ').includes(`${markOf(clerkId)}=1`) ||
    openStorage()?.getItem(markOf(clerkId)) === '1'
  )
}

/**
 * Tells whether the server refused a request because the account was deleted.
 *
 * Browsers may drop the mark, but the server always knows. A sign-in that ran out is refused as well,
 * and says nothing of a deletion.
 * @param error - What a query failed with.
 * @example isRefusedAsDeleted(query.state.fetchFailureReason) // => true
 */
export function isRefusedAsDeleted(error: unknown): boolean {
  return (
    error instanceof ORPCError &&
    AccountDeletedDataSchema.safeParse(error.data).success
  )
}
