import { clerkClient } from '@clerk/nextjs/server'
import {
  AccountWasDeletedInputSchema,
  AccountWasDeletedOutputSchema,
  AccountWhoamiOutputSchema,
} from '@corelive/desktop-contract/offline-sync'
import { os } from '@orpc/server'
import { eq } from 'drizzle-orm'

import { db } from '@/db'
import { deletedAccountTable } from '@/db/schema'
import { deleteAccountData } from '@/server/deletedAccount/deleteAccountData'
import { deleteSignIn } from '@/server/deletedAccount/deleteSignIn'
import { authMiddleware, signInMiddleware } from '@/server/middleware/auth'
import {
  DeleteAccountInputSchema,
  DeleteAccountOutputSchema,
} from '@/server/schemas/account'
import { assertAccount } from '@/server/utils/assertAccount'

/**
 * Reads the primary email of a Clerk user server-side, whenever `User.email` is still null (EA2).
 *
 * @param clerkId - Verified Clerk id of the bearer credential (never a client value).
 * @returns The primary email address, or null when Clerk has none or cannot be reached.
 * @example await readClerkPrimaryEmail('user_123') // => 'a@example.com'
 */
async function readClerkPrimaryEmail(clerkId: string): Promise<string | null> {
  try {
    const client = await clerkClient()
    const user = await client.users.getUser(clerkId)
    const primary = user.emailAddresses.find(
      (address) => address.id === user.primaryEmailAddressId,
    )
    return primary?.emailAddress ?? null
  } catch {
    // Best effort: a Clerk outage must not break identity verification.
    return null
  }
}

/**
 * Returns the account behind the bearer credential: its Clerk id and primary email (#216 EA2).
 *
 * The desktop controller treats `auth-set-user` as a trigger only and calls this with the
 * TokenBroker token before it binds or attaches anything, so the identity shown in Settings
 * and stored in the binding comes from the server, never from a renderer payload.
 *
 * @returns `{ clerkId, email }`; `email` falls back to Clerk's primary email while the webhook has not synced one.
 * @example await call(whoami, undefined, { context })
 */
export const whoami = authMiddleware
  .output(AccountWhoamiOutputSchema)
  .handler(async ({ context }) => ({
    clerkId: context.user.clerkId,
    email:
      context.user.email ?? (await readClerkPrimaryEmail(context.user.clerkId)),
  }))

/**
 * Deletes the account of the caller for good, when Settings ▸ Delete account is confirmed.
 *
 * The data goes first. If Clerk fails after that, the person can still sign in and press again; the
 * other order could leave data that nobody can reach. Every step can be repeated.
 * @returns `isSignInDeleted`: false when the data is gone and the sign-in is not.
 * @throws {ORPCError} FORBIDDEN when another account signed in after the person confirmed.
 * @example await orpc.account.delete.call({ confirmation: 'delete', expectedAccountId: 'user_123' }) // => { isSignInDeleted: true }
 */
export const deleteAccount = signInMiddleware
  .input(DeleteAccountInputSchema)
  .output(DeleteAccountOutputSchema)
  .handler(async ({ context, input }) => {
    assertAccount(context.clerkId, input.expectedAccountId)
    await deleteAccountData(context.clerkId)
    return { isSignInDeleted: await deleteSignIn(context.clerkId) }
  })

/**
 * Tells a Mac whether the account it belongs to was deleted.
 *
 * The desktop controller asks when the account gives out no more tokens, and when somebody signs in
 * with another account. A deleted account has no sign-in, so nobody can be asked for one here. The
 * answer goes to whoever knows the random ID, and says nothing else about the account.
 * @returns `isDeleted`: true only for an account in the table of deleted ones.
 * @example await call(wasDeleted, { accountId: 'user_123' }, { context }) // => { isDeleted: true }
 */
export const wasDeleted = os
  .$context<{ headers: Headers }>()
  .input(AccountWasDeletedInputSchema)
  .output(AccountWasDeletedOutputSchema)
  .handler(async ({ input }) => {
    const [deleted] = await db
      .select({ clerkId: deletedAccountTable.clerkId })
      .from(deletedAccountTable)
      .where(eq(deletedAccountTable.clerkId, input.accountId))
    return { isDeleted: deleted !== undefined }
  })
