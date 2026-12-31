import { eq } from 'drizzle-orm'

import { deletedAccountTable } from '@/db/schema'

import { lockAccount, type Transaction } from './lockAccount'

/**
 * Tells whether an account was deleted, before anything creates its row.
 *
 * The auth middleware and the `user.created` webhook ask it in the transaction that would insert the
 * user. A Mac that is still signed in, or a late webhook, must not bring the account back.
 * @param tx - The transaction that is about to insert the user.
 * @param clerkId - Verified Clerk ID of the account.
 * @returns
 * - true when the account was deleted
 * - false for every other account, also for one that nobody has used yet
 * @example if (await isAccountDeleted(tx, 'user_123')) return
 */
export async function isAccountDeleted(
  tx: Transaction,
  clerkId: string,
): Promise<boolean> {
  await lockAccount(tx, clerkId)
  const [deleted] = await tx
    .select({ clerkId: deletedAccountTable.clerkId })
    .from(deletedAccountTable)
    .where(eq(deletedAccountTable.clerkId, clerkId))
  return deleted !== undefined
}
