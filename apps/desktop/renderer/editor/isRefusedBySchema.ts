/** Whether main refused the form of a command before it reached the workspace (`electron/ipc/typedHandle.ts`).
 * Any other error can come after the command was saved.
 * @example if (isRefusedBySchema(error)) return { ok: false, reason: 'invalid-command' }
 */
export function isRefusedBySchema(error: unknown): boolean {
  return (
    error instanceof Error && error.message.includes('IPC validation failed')
  )
}
