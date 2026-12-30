/**
 * The lines CoreLive puts into a note once a day.
 *
 * {@link WorkspaceService} applies them inside its own transaction; the functions here only decide
 * where they go and which of them are missing.
 *
 * @module dailyLines
 */
import type { OfflineWorkspace } from '@corelive/desktop-contract/offline-workspace-v2'

import {
  getTaskKey,
  parseCheckboxLine,
} from '../../renderer/editor/liveEditorUtils'

import { effectiveCategory } from './effectiveCategory'

/**
 * Finds the category whose note gets the daily lines now.
 *
 * A deleted category hands them to the one that took over its writing. One that was removed on the
 * dashboard first waits for the writer to choose a place for its writing; until then the lines go
 * to the default category, so nothing new is written into a removed one.
 * @param state - The workspace with the daily list.
 * @returns A category id, or null while no list was ever saved.
 * @example const categoryId = dailyLinesCategory(state)
 */
export function dailyLinesCategory(state: OfflineWorkspace): string | null {
  if (state.dailyLines.categoryId === null) return null
  const chosen = effectiveCategory(state, state.dailyLines.categoryId)
  const live = state.categories.filter(
    (category) => !category.removed && !category.historical,
  )
  return (
    (
      live.find((category) => category.id === chosen) ??
      live.find((category) => category.isDefault)
    )?.id ?? null
  )
}

/**
 * Leaves out the daily lines that are still open in the note.
 * @param rows - The note's rows.
 * @param lines - The daily lines to add.
 * @returns The lines the note does not have, in their order.
 * @example missingDailyLines([{ id, text: '- [ ] Run' }], ['Run', 'Read']) // => ['Read']
 */
export function missingDailyLines(
  rows: OfflineWorkspace['drafts'][string]['rows'],
  lines: string[],
): string[] {
  const open = new Set(
    rows
      .filter(
        (row) =>
          !row.completionId && !parseCheckboxLine(row.text.trim(), 0)?.checked,
      )
      .map((row) => getTaskKey(row.text)),
  )
  return lines.filter((line) => !open.has(getTaskKey(line)))
}
