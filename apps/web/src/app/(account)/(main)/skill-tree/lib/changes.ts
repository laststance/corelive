import { onlineManager, type QueryClient } from '@tanstack/react-query'

import { orpc } from '@/lib/orpc/client-query'

import { explainRefusal, NO_CONNECTION } from '../components/SkillNameDialog'

/**
 * Runs before every change of the tree, in {@link useLineChanges} and {@link useSkillChanges}.
 * @returns When it was sent, to tell a late answer from a newer one.
 * @throws `NO_CONNECTION` while the browser is offline. The request would first wait many seconds
 *   for a sign-in token and say nothing.
 * @example startSkillChange() // => 5312.4
 */
export function startSkillChange(): number {
  if (!onlineManager.isOnline()) throw NO_CONNECTION
  return performance.now()
}

/**
 * Reads the lists of the Skill Tree again after a change, also after a failed one.
 *
 * The optimistic state ends with its transition, so callers wait for this; otherwise the old numbers
 * would show until the answers arrive.
 * @example await refreshSkillTree(queryClient)
 */
export async function refreshSkillTree(
  queryClient: QueryClient,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: orpc.skillTree.getMyTree.key() }),
    queryClient.invalidateQueries({
      queryKey: orpc.skillTree.getUnassignedPool.key(),
    }),
    queryClient.invalidateQueries({
      queryKey: orpc.skillTree.listUnsortedLines.key(),
    }),
  ])
}

/** Says beside the control why a change of lines did not work, and what is safe.
 * @example explainLineFailure(NO_CONNECTION) // => "You're offline, so nothing was saved. …"
 */
export function explainLineFailure(failure: unknown): string {
  return failure === NO_CONNECTION
    ? explainRefusal(failure)
    : 'That did not work. What you see here is saved. Try again.'
}
