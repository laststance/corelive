import { ORPCError } from '@orpc/client'

import { CATEGORY_OFFLINE } from '@/lib/categoryOffline'
import { isServerFailure } from '@/lib/orpc/isServerFailure'

/**
 * Says why a category was not changed, what is safe, and what to do.
 *
 * Every place that changes a category shows it beside its control, so a failure has one wording.
 * @param error - Whatever the change rejected with.
 * @returns
 * - Offline: nothing was sent
 * - A server that failed: the change may have been saved, because its answer can get lost on the way
 * - Another tab or a Mac has deleted the category, or the one above it
 * - A refusal, such as a taken name: the sentence of the server, which is written for people
 * - No answer: the change may have been saved
 * @example categoryFormError(new Error('fetch')) // => 'Could not confirm the change. Look at the list, then try again.'
 */
export function categoryFormError(error: unknown): string {
  if (error === CATEGORY_OFFLINE)
    return 'You are offline. Nothing was changed. Try again when you are back online.'
  if (isServerFailure(error))
    return 'CoreLive had a problem. It is not your connection. Look at the list, then try again.'
  if (error instanceof ORPCError)
    return error.code === 'NOT_FOUND'
      ? 'A category of this change is gone by now. Nothing was changed.'
      : error.message
  return 'Could not confirm the change. Look at the list, then try again.'
}
