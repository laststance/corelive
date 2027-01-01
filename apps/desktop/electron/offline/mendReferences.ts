import type { OfflineWorkspace } from '@corelive/desktop-contract/offline-workspace-v2'

import { resolveMove } from './categoryState'

/**
 * Lets a workspace open in which something names a category that is not there any more.
 *
 * CoreLive 0.37.0 and older could throw a new category away and leave it as the open one. The notes could not
 * be opened then. The storage thread calls this for each file that it reads. What is missing is replaced by
 * the category that took its place, or by the default one. No note, finished line or category goes away.
 *
 * @returns The same object when nothing is missing.
 * @example mendReferences(state).selectedCategoryId // => General, when the open category is gone
 */
export function mendReferences(state: OfflineWorkspace): OfflineWorkspace {
  const isThere = (id: string): boolean =>
    state.drafts[id] !== undefined &&
    state.categories.some((category) => category.id === id)
  const fallback =
    state.categories.find(({ id, isDefault }) => isDefault && isThere(id)) ??
    state.categories.find(({ id }) => isThere(id))
  // Without a single note there is nothing to open.
  if (!fallback) return state
  const find = (id: string): string => {
    const moved = resolveMove(state.categoryMoves, id)
    return moved.ok && isThere(moved.id) ? moved.id : fallback.id
  }

  const moves = Object.entries(state.categoryMoves)
  const lines = Object.entries(state.completions)
  const lostMoves = moves.filter(([id]) => {
    const { id: end, ok } = resolveMove(state.categoryMoves, id)
    return !ok || !state.categories.some((category) => category.id === end)
  })
  const lostLines = lines.filter(
    ([, { categoryId }]) =>
      !state.categories.some((category) => category.id === categoryId),
  )
  if (
    isThere(state.selectedCategoryId) &&
    !lostMoves.length &&
    !lostLines.length
  )
    return state
  return {
    ...state,
    selectedCategoryId: isThere(state.selectedCategoryId)
      ? state.selectedCategoryId
      : find(state.selectedCategoryId),
    categoryMoves: {
      ...state.categoryMoves,
      ...Object.fromEntries(lostMoves.map(([id]) => [id, fallback.id])),
    },
    completions: {
      ...state.completions,
      ...Object.fromEntries(
        lostLines.map(([id, line]) => [
          id,
          { ...line, categoryId: find(line.categoryId) },
        ]),
      ),
    },
  }
}
