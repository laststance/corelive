/**
 * The short form of a finished line that CoreLive Dashboard has confirmed, and the way back from it.
 *
 * @module retiredCompletion
 */
import type {
  OfflineCompletion,
  RetiredCompletion,
} from '@corelive/desktop-contract/offline-workspace-v2'

/**
 * Shortens a completion that both sides agree on to what an Undo or a move needs later.
 * @param completion - The live record.
 * @param remote - The same task as the dashboard has it.
 * @returns The record for `retiredCompletions`; {@link fromRetired} turns it back.
 * @example state.retiredCompletions[completion.id] = toRetired(completion, remote)
 */
export function toRetired(
  completion: OfflineCompletion,
  remote: NonNullable<OfflineCompletion['remote']>,
): RetiredCompletion {
  return {
    completedAt: remote.completedAt,
    originalCompletedAt: completion.originalCompletedAt,
    originalCategoryId: completion.originalCategoryId,
    categoryId: remote.categoryId,
    timezone: completion.timezone,
    cancelled: remote.cancelled,
    ...(completion.restored ? { restored: true } : {}),
    revision: completion.revision,
    remoteRevision: remote.revision,
    title: completion.title,
    rawText: completion.rawText,
  }
}

/**
 * Rebuilds a completion from a retired record, so Undo can treat it like any other.
 *
 * Retiring drops the place in the note. The finished row is found again by its completion id;
 * without one, Undo puts the text at the end of the note.
 * @param id - The completion's id.
 * @param retired - A record that kept its text; see {@link isUndoable}.
 * @param lineId - The row that still shows the completion, or a fresh id.
 * @param categoryId - Its category today, see `settledCategory`.
 * @param isLineVisible - Whether a note still shows it as a finished line.
 * @param dashboardCategoryId - Where the dashboard has it, when that is another one than `categoryId`.
 * @returns A completion the dashboard already knows.
 * @example const completion = fromRetired(id, retired, row?.id ?? this.nextId(), settledCategory(state, retired))
 */
export function fromRetired(
  id: string,
  retired: RetiredCompletion,
  lineId: string,
  categoryId: string,
  isLineVisible = false,
  dashboardCategoryId = categoryId,
): OfflineCompletion {
  const title = retired.title ?? ''
  return {
    id,
    categoryId,
    originalCategoryId: retired.originalCategoryId,
    title,
    rawText: retired.rawText ?? title,
    lineId,
    lineIndex: 0,
    completedAt: retired.completedAt,
    originalCompletedAt: retired.originalCompletedAt,
    timezone: retired.timezone,
    revision: Math.max(retired.revision, retired.remoteRevision),
    undoUntil: retired.completedAt,
    cancelled: retired.cancelled,
    restored: retired.restored ?? false,
    clearAfter: null,
    // A finished line that is still in a note can be cleared later.
    cleared: !isLineVisible,
    remote: {
      completionId: id,
      revision: retired.remoteRevision,
      cancelled: retired.cancelled,
      categoryId: dashboardCategoryId,
      title,
      completedAt: retired.completedAt,
    },
  }
}

/**
 * Whether Undo can still put this record's text back. Time plays no part.
 * @param record - A live, retired or archived completion.
 * @returns
 * - Counted completion with its text on this Mac: true
 * - Undone, canceled, or retired before CoreLive kept the text: false
 * @example records.filter(isUndoable)
 */
export function isUndoable(
  record: OfflineCompletion | RetiredCompletion,
): boolean {
  if (record.cancelled) return false
  return 'lineId' in record ? !record.restored : record.title !== undefined
}
