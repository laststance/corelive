import type { CategoryRefusal } from '@corelive/desktop-contract/category-validator'

/** Reasons the storage worker reports for a refused workspace command. */
type WorkspaceCommandReason =
  | 'revision-conflict'
  | 'command-conflict'
  | 'category-unavailable'
  | 'invalid-row'
  | 'finished-line'
  | 'record-unavailable'
  | 'conflict-unavailable'
  // The two versions of a task have to be compared before it can change.
  | 'conflict-open'
  // Local category refusals: never a storage failure.
  | CategoryRefusal

/**
 * A definite, non-storage refusal of a workspace command.
 *
 * Thrown inside the disk transaction by {@link WorkspaceService} and the category modules;
 * the worker maps it to `{ ok: false, reason, detail }` so the renderer can tell a refusal
 * from a storage failure.
 *
 * @example
 * ```ts
 * throw new WorkspaceCommandError('name-taken-local', 'Work')
 * ```
 */
export class WorkspaceCommandError extends Error {
  constructor(
    readonly reason: WorkspaceCommandReason,
    /** Extra copy input, e.g. the name of a child that would meet its own name at the top level after a delete. */
    readonly detail?: string,
  ) {
    super(`Workspace command: ${reason}`)
    this.name = 'WorkspaceCommandError'
  }
}
