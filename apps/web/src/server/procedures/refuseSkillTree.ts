import { ORPCError, os } from '@orpc/server'
import { z } from 'zod'

/**
 * Answers every call about skills, which EXP+ has replaced.
 *
 * CoreLive for Mac 0.36.0 and older still has agents' tools that call `skillTree.getMyTree`,
 * `getUnassignedPoolPage`, `assignTask` and `unassignTask`. Without these names in the router the answer
 * would have no error code, and those versions then tell the agent that the account cannot be reached and
 * that a change may have been saved. `NOT_FOUND` is the code that they read as refused, with nothing changed.
 * It reads no account and no input, so nobody is signed in by it and nothing is written.
 * @throws ORPCError NOT_FOUND on every call.
 * @example await client.skillTree.getMyTree() // => ORPCError NOT_FOUND
 */
export const refuseSkillTree = os.input(z.unknown()).handler(() => {
  throw new ORPCError('NOT_FOUND', {
    message:
      'Skill Tree is gone. EXP+ counts each finished line in its category.',
  })
})
