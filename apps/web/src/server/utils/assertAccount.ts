import { ORPCError } from '@orpc/server'

/**
 * Refuses a request that was started for another account than the one that is signed in now.
 *
 * A person can sign in as somebody else in a second tab while a request waits to be sent. The theme
 * would then change for the wrong account, and `account.delete` would delete the wrong one.
 * @param authenticated - Clerk ID that the server verified for this request.
 * @param expected - Clerk ID that the page showed; older clients of the theme do not send it.
 * @throws {ORPCError} FORBIDDEN when the two differ.
 * @example assertAccount(context.clerkId, input.expectedAccountId)
 */
export function assertAccount(
  authenticated: string,
  expected: string | undefined,
): void {
  if (expected !== undefined && expected !== authenticated)
    throw new ORPCError('FORBIDDEN', {
      message: 'The dashboard account changed before this request.',
    })
}
