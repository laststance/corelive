import { ORPCError } from '@orpc/client'

/** Codes of an answer that says nothing about the request, only that the server failed. */
const SERVER_FAILURES: ReadonlySet<string> = new Set([
  'INTERNAL_SERVER_ERROR',
  'BAD_GATEWAY',
  'SERVICE_UNAVAILABLE',
  'GATEWAY_TIMEOUT',
])

/**
 * Tells an answer that says that the server failed from any other one, and from no answer at all.
 *
 * Only then it is certain that the connection works. A refused sign-in is no such answer: it also comes when the
 * account service could not be reached. {@link DeleteAccount} and the Skill Tree choose their words with it.
 * @example isServerFailure(new ORPCError('INTERNAL_SERVER_ERROR')) // => true
 * @example isServerFailure(new TypeError('Failed to fetch')) // => false
 */
export function isServerFailure(error: unknown): boolean {
  return error instanceof ORPCError && SERVER_FAILURES.has(error.code)
}
