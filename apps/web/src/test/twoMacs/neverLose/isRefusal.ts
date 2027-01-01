import { ORPCError } from '@orpc/client'

import { WorkspaceCommandError } from '../../../../../desktop/electron/offline/WorkspaceCommandError'

/** Whether the Mac or the website has refused an act with a reason that the person reads.
 * @example isRefusal(new WorkspaceCommandError('name-taken-local')) // => true
 */
export function isRefusal(error: unknown): boolean {
  return (
    error instanceof WorkspaceCommandError ||
    (error instanceof ORPCError && error.code !== 'INTERNAL_SERVER_ERROR')
  )
}
