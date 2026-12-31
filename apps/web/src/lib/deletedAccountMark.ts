import { ORPCError } from '@orpc/client'

import { AccountDeletedDataSchema } from '@/server/schemas/account'

/** One cookie for each account, so that deleting a second one keeps the mark of the first. */
const markOf = (clerkId: string): string => `corelive_deleted_${clerkId}=1`
/** What this tab knows itself, because a browser may refuse or drop the cookie. */
const deletedAccounts = new Set<string>()
/** The longest time that browsers keep a cookie. A tab from before the deletion is not that old. */
const MARK_MAX_AGE_SECONDS = 400 * 24 * 60 * 60

/**
 * Marks an account as deleted in this browser, for tabs that heard nothing of it.
 *
 * It is a cookie, because localStorage can be full. The account never comes back, so nobody takes the
 * mark away. The deletion calls it, and every tab that learns of it from the server.
 * @param clerkId - Clerk ID of the deleted account.
 * @example markAccountDeleted('user_123')
 */
export function markAccountDeleted(clerkId: string): void {
  deletedAccounts.add(clerkId)
  document.cookie = [
    markOf(clerkId),
    'path=/',
    `max-age=${MARK_MAX_AGE_SECONDS}`,
    'samesite=lax',
  ].join('; ')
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
    document.cookie.split('; ').includes(markOf(clerkId))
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
