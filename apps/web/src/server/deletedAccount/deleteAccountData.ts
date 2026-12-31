import { eq } from 'drizzle-orm'

import {
  categoryTable,
  completedTable,
  deletedAccountTable,
  skillTreeTable,
  todoTable,
  userTable,
} from '@/db/schema'
import { runTransaction } from '@/db/transaction'

import { lockAccount } from './lockAccount'

/** A long history takes more than the 5 seconds of an ordinary transaction. */
const DELETION_TIMEOUT_MS = 30_000

/**
 * Deletes everything that belongs to an account, and remembers that it is deleted.
 *
 * Both ways to delete an account end here: the button in Settings, through `account.delete`, and the
 * `user.deleted` webhook for an account that was deleted in Clerk. Calling it again changes nothing.
 * @param clerkId - Verified Clerk ID of the account.
 * @throws When the database fails; then nothing is deleted.
 * @example await deleteAccountData('user_123')
 */
export async function deleteAccountData(clerkId: string): Promise<void> {
  await runTransaction(async (tx) => {
    await lockAccount(tx, clerkId)
    await tx
      .insert(deletedAccountTable)
      .values({ clerkId })
      .onConflictDoNothing()
    // The lock on the row makes a sync that runs now wait, and then fail, instead of adding lines
    // between two of the statements below.
    const [user] = await tx
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.clerkId, clerkId))
      .for('update')
    if (!user) return

    // Categories, tasks and finished lines refuse to lose their owner, so they go first, and each
    // one before the table that it points to. All other tables follow the user by themselves.
    await tx.delete(skillTreeTable).where(eq(skillTreeTable.userId, user.id))
    await tx.delete(completedTable).where(eq(completedTable.userId, user.id))
    await tx.delete(todoTable).where(eq(todoTable.userId, user.id))
    // One statement, so a category and its subcategories go together.
    await tx.delete(categoryTable).where(eq(categoryTable.userId, user.id))
    await tx.delete(userTable).where(eq(userTable.id, user.id))
  }, DELETION_TIMEOUT_MS)
}
