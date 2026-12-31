import { isClerkAPIResponseError } from '@clerk/nextjs/errors'
import { clerkClient } from '@clerk/nextjs/server'

import { createModuleLogger } from '@/lib/logger'

const accountLog = createModuleLogger('account')

/**
 * Removes the sign-in of a deleted account, so that nobody can use it any more.
 *
 * `account.delete` calls it after the data is gone. When that failed, or the server stopped between
 * the two steps, the auth middleware calls it again at the next request with this sign-in.
 * @param clerkId - Verified Clerk ID of the account.
 * @returns
 * - true when the sign-in is gone, also when it was gone before
 * - false when Clerk could not be reached or refused; trying again is safe
 * @example await deleteSignIn('user_123') // => true
 */
export async function deleteSignIn(clerkId: string): Promise<boolean> {
  try {
    const client = await clerkClient()
    await client.users.deleteUser(clerkId)
    return true
  } catch (error) {
    if (isClerkAPIResponseError(error) && error.status === 404) return true
    // Never log the ID: the API trusts it as a credential.
    accountLog.error({ error }, 'The sign-in of a deleted account is left')
    return false
  }
}
