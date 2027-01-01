import type {
  OfflineCompletion,
  OfflineWorkspace,
  RetiredCompletion,
} from '@corelive/desktop-contract/offline-workspace-v2'

import { WorkspaceCommandError } from './WorkspaceCommandError'

/** Resolves chained category moves without restoring into a retired source.
 * @example effectiveCategory(workspace, 3)
 */
export function effectiveCategory(
  state: OfflineWorkspace,
  categoryId: string,
): string {
  const visited = new Set<string>()
  let current = categoryId
  while (state.categoryMoves[current]) {
    if (visited.has(current))
      throw new WorkspaceCommandError('category-unavailable')
    visited.add(current)
    current = state.categoryMoves[current]!
  }
  return current
}

/**
 * Finds the category that a record outside the live completions has today.
 *
 * Deleting a category rewrites live completions only, so an older record can still name it.
 * @param state - The workspace with the categories that were deleted into others.
 * @param record - A retired or archived completion.
 * @returns The id of the category that holds it now.
 * @example settledCategory(state, retired) // => the category that took over
 */
export function settledCategory(
  state: OfflineWorkspace,
  record: OfflineCompletion | RetiredCompletion,
): string {
  const categoryId = record.categoryId ?? record.originalCategoryId
  // The dashboard never had this one, so its upload follows the note's writing and not the dashboard's deletion.
  if ('remote' in record && !record.remote)
    return effectiveCategory(state, categoryId)
  return categoryThatTookOver(state, categoryId)
}

/**
 * Follows the deletions of a category on this Mac and on the dashboard to where its tasks are now.
 *
 * A deletion on the dashboard leaves the category here while its note has writing; `deletionReceipts`
 * then names the destination, which can have been deleted later itself.
 * @param state - The workspace with the deleted categories.
 * @param categoryId - The category a task was in.
 * @returns
 * - The last destination, or the same id when it was not deleted
 * - The default category when two were deleted into each other
 * @example categoryThatTookOver(state, known.categoryId)
 */
export function categoryThatTookOver(
  state: OfflineWorkspace,
  categoryId: string,
): string {
  const receipts = state.binding?.deletionReceipts ?? {}
  const visited = new Set<string>()
  let current = categoryId
  // The dashboard's own deletion comes first: the writer can have moved the note's writing elsewhere since.
  let next = receipts[current] ?? state.categoryMoves[current]
  while (next !== undefined && !visited.has(current)) {
    visited.add(current)
    current = next
    next = receipts[current] ?? state.categoryMoves[current]
  }
  // This Mac and the dashboard deleted two categories into each other, so neither is left.
  const isCircle = next !== undefined
  return isCircle
    ? (state.categories.find((category) => category.isDefault)?.id ?? current)
    : current
}

/**
 * Finds the category in which the dashboard has the lines of a category that was deleted on this Mac.
 *
 * It follows only the deletions that the dashboard knows. One that still waits here has moved nothing there yet.
 * @example dashboardCategory(state, homeId) // => the old "Work", when only its deletion waits
 */
export function dashboardCategory(
  state: OfflineWorkspace,
  categoryId: string,
): string {
  const { binding, categoryMoves } = state
  const visited = new Set<string>()
  let current = categoryId
  while (
    binding?.serverCategoryIds[current] === undefined &&
    !visited.has(current)
  ) {
    visited.add(current)
    current =
      binding?.deletionReceipts[current] ?? categoryMoves[current] ?? current
  }
  // Two that were deleted into each other lead nowhere.
  return binding?.serverCategoryIds[current] === undefined
    ? categoryThatTookOver(state, categoryId)
    : current
}

/** Finds a category whose note can be opened: the default one for a category that the old format lost.
 * @example openCategory(state, completion.categoryId)
 */
export function openCategory(
  state: OfflineWorkspace,
  categoryId: string,
): string {
  const isLost = state.categories.some(
    (category) => category.id === categoryId && category.historical,
  )
  const fallback = state.categories.find((category) => category.isDefault)
  return isLost && fallback ? fallback.id : categoryId
}
