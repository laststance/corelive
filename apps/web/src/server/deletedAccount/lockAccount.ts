import { sql } from 'drizzle-orm'

import type { runTransaction } from '@/db/transaction'

/** The transaction that {@link runTransaction} hands to its callback. */
export type Transaction = Parameters<Parameters<typeof runTransaction>[0]>[0]

/**
 * Lets only one transaction at a time create or delete an account.
 *
 * A row lock cannot do this, because there may be no row yet: without it, a first request and a
 * deletion could each miss what the other one is writing. PostgreSQL gives the lock back at the end
 * of the transaction.
 * @param tx - The transaction that creates or deletes the account.
 * @param clerkId - Verified Clerk ID of the account.
 * @example await lockAccount(tx, 'user_123')
 */
export async function lockAccount(
  tx: Transaction,
  clerkId: string,
): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${clerkId}, 0))`,
  )
}
