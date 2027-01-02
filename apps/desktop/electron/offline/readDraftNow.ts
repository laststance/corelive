import { isDeepStrictEqual } from 'node:util'

import type {
  OfflineDraftRecord,
  OfflineWorkspace,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { z } from 'zod'

import type { AtomicWorkspaceFile } from './AtomicWorkspaceFile'
import { effectiveCategory } from './effectiveCategory'
import { WorkspaceCommandError } from './WorkspaceCommandError'

/** Finds the note of a category, or the one that took over its writing, without changing the selection.
 * @returns A projection for {@link AtomicWorkspaceFile}, so that only this one note is cloned.
 * @example await file.readProjection(draftOf(categoryId))
 */
export function draftOf(
  requestedCategoryId: string,
): (state: Readonly<OfflineWorkspace>) => OfflineDraftRecord {
  const requested = z.uuid().parse(requestedCategoryId)
  return (state) => {
    const categoryId = effectiveCategory(state, requested)
    const draft = state.drafts[categoryId]
    if (!draft) throw new WorkspaceCommandError('category-unavailable')
    return { categoryId, draft }
  }
}

/**
 * Reads a note for a page that stands still until it has the rows.
 *
 * A change that a slow disk is still writing is in them already, except one that moves the writing of a category into
 * another one. When the disk refuses that one, both notes are as before, and letters that the page has moved along
 * would stand in the wrong note.
 * @example const note = await readDraftNow(file, categoryId)
 */
export async function readDraftNow(
  file: AtomicWorkspaceFile<OfflineWorkspace>,
  requestedCategoryId: string,
): Promise<OfflineDraftRecord> {
  return file.readNewest(
    draftOf(requestedCategoryId),
    // Both notes of a merge change, so the one that somebody asks for does not tell.
    (writing, committed) =>
      isDeepStrictEqual(writing.categoryMoves, committed.categoryMoves),
  )
}
