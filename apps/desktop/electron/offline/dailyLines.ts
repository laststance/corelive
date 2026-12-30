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
 * A deleted category hands them to the one that took over its writing. When that one is gone
 * too, they go to the default category instead of a note the writer no longer sees.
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
        (row) => !row.completionId && !parseCheckboxLine(row.text, 0)?.checked,
      )
      .map((row) => getTaskKey(row.text)),
  )
  return lines.filter((line) => !open.has(getTaskKey(line)))
}

/**
 * Drops repeated lines from a daily list, keeping the first of each.
 * @param lines - The list, one task per entry.
 * @returns The list without repeats.
 * @example uniqueDailyLines(['Run', '- [ ] Run', 'Read']) // => ['Run', 'Read']
 */
export function uniqueDailyLines(lines: string[]): string[] {
  const seen = new Set<string>()
  return lines.filter((line) => {
    const key = getTaskKey(line)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
