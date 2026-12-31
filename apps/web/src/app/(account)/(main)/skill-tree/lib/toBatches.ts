import { SORT_LINES_MAX } from '@/server/schemas/skillTree'

import type { TodoId } from './domain-types'
import { getCompletedId } from './lineKey'

/**
 * Splits checked lines and tasks into requests, in the order they were given.
 *
 * Up to {@link SORT_LINES_MAX} go together. The procedure that adds old web tasks takes one at a time; the
 * one that puts back what was taken out takes them with the lines. {@link useLineChanges} sends one batch
 * after the other and stops at the first failure.
 * @param keys - What to send.
 * @param canMix - Whether tasks may go together with lines.
 * @returns The batches.
 * @example toBatches([-1, -2, 7], false) // => [[-1, -2], [7]]
 */
export function toBatches(
  keys: readonly TodoId[],
  canMix: boolean,
): TodoId[][] {
  const batches: TodoId[][] = []
  for (const key of keys) {
    const batch = batches.at(-1)
    const canJoin =
      batch !== undefined &&
      batch.length < SORT_LINES_MAX &&
      (canMix ||
        (getCompletedId(key) !== null && getCompletedId(batch[0]!) !== null))
    if (canJoin) batch.push(key)
    else batches.push([key])
  }
  return batches
}

/** Tells the lines among some keys from the old web tasks, for procedures that take both.
 * @example splitKeys([-42, 7]) // => { completedIds: [42], todoIds: [7] }
 */
export function splitKeys(keys: readonly TodoId[]): {
  completedIds: number[]
  todoIds: number[]
} {
  return {
    completedIds: keys
      .map(getCompletedId)
      .filter((completedId) => completedId !== null),
    todoIds: keys.filter((key) => getCompletedId(key) === null),
  }
}
