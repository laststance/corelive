/**
 * Turns a Mac that belonged to a deleted account back into one that never had an account.
 *
 * Only `WorkspaceService.forgetAccount` calls it. What the Mac shows is what counts: the deleted
 * account can neither confirm nor refuse anything any more, so nothing it once said about a line stays.
 *
 * @module forgetAccount
 */
import type {
  OfflineCompletion,
  OfflineWorkspace,
  WorkspaceArchive,
} from '@corelive/desktop-contract/offline-workspace-v2'

import type { CategoryContext } from './categoryState'
import { openCategory, settledCategory } from './effectiveCategory'
import { fromRetired } from './retiredCompletion'

type Lines = Pick<WorkspaceArchive, 'completions' | 'retiredCompletions'>

/**
 * Makes the lines of one file count as never sent, so that the usual upload takes them.
 * @param lines - The lines of the workspace or of the archive.
 * @param state - The workspace, still with the binding that knows where the deleted account moved a line.
 * @param nextId - Gives an ID to a line that no note shows any more.
 * @returns The same lines. Shortened ones are whole again, except the ones that cannot be sent.
 * @example const { completions } = asNeverSent(archive, state, randomUUID)
 */
function asNeverSent(
  lines: Lines,
  state: OfflineWorkspace,
  nextId: () => string,
): Lines {
  const rowIds = new Map(
    Object.values(state.drafts).flatMap(({ rows }) =>
      rows.map((row) => [row.completionId, row.id] as const),
    ),
  )
  const completions: Record<string, OfflineCompletion> = {
    ...lines.completions,
  }
  const retiredCompletions = { ...lines.retiredCompletions }
  for (const [id, line] of Object.entries(completions))
    if (line.remote)
      completions[id] = {
        ...line,
        categoryId: openCategory(state, settledCategory(state, line)),
        remote: null,
      }
  for (const [id, line] of Object.entries(retiredCompletions)) {
    const wasRemoved = line.cancelled && !line.restored
    // The first versions kept no words of a confirmed line, and an account takes none without them.
    if (wasRemoved || line.title === undefined) continue
    const rowId = rowIds.get(id)
    completions[id] = {
      ...fromRetired(
        id,
        line,
        rowId ?? nextId(),
        openCategory(state, settledCategory(state, line)),
        rowId !== undefined,
      ),
      remote: null,
    }
    delete retiredCompletions[id]
  }
  return { completions, retiredCompletions }
}

/**
 * Forgets the account in the archive. It comes before {@link forgetInWorkspace}, whose binding it needs.
 * @returns A new archive.
 * @example await archive.update((current) => forgetInArchive(current, state, randomUUID))
 */
export function forgetInArchive(
  archive: WorkspaceArchive,
  state: OfflineWorkspace,
  nextId: () => string,
): WorkspaceArchive {
  return { ...archive, ...asNeverSent(archive, state, nextId) }
}

/**
 * Forgets the account in the workspace, with everything that only the account could answer.
 *
 * The notes, the categories and the settings stay as they are. The next connection pairs the
 * categories with the ones of the new account, like the first one did.
 * @param current - The workspace with the binding of the deleted account; not changed.
 * @returns The workspace without a binding.
 * @example await file.update((state) => forgetInWorkspace(state, { now, nextId }))
 */
export function forgetInWorkspace(
  current: OfflineWorkspace,
  { now, nextId }: Pick<CategoryContext, 'now' | 'nextId'>,
): OfflineWorkspace {
  // Only the deleted account had these words, and nobody has decided about them yet.
  const alternatives = Object.values(current.completions).flatMap(
    ({ categoryId, title, remote }) =>
      remote && remote.title !== title
        ? [
            {
              id: nextId(),
              categoryId,
              text: remote.title,
              reason: 'Conflict alternative',
              createdAt: now,
            },
          ]
        : [],
  )
  return {
    ...current,
    ...asNeverSent(current, current, nextId),
    revision: current.revision + 1,
    recoveryCopies: [...current.recoveryCopies, ...alternatives],
    outbox: {},
    categoryOutbox: {},
    checkpoint: null,
    binding: null,
  }
}
