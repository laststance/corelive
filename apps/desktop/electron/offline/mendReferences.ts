import type {
  OfflineCompletion,
  OfflineWorkspace,
} from '@corelive/desktop-contract/offline-workspace-v2'

import { effectiveCategory, settledCategory } from './effectiveCategory'

/** Whether a category is there and has a note that can be opened. */
function hasNote(state: OfflineWorkspace, id: string): boolean {
  return (
    state.drafts[id] !== undefined &&
    state.categories.some((category) => category.id === id)
  )
}

/** Finds the category that takes the place of one that is gone without a trace: the default one.
 * @example findFallback(state) // => the id of General
 */
function findFallback(state: OfflineWorkspace): string | undefined {
  const withNote = state.categories.filter(({ id }) => hasNote(state, id))
  return (withNote.find(({ isDefault }) => isDefault) ?? withNote[0])?.id
}

/** Follows the moves from a category to the one that has its writing now.
 * @returns Null when they lead in a circle or to a category that is gone.
 */
function followMoves(state: OfflineWorkspace, id: string): string | null {
  try {
    const end = effectiveCategory(state, id)
    return state.categories.some((category) => category.id === end) ? end : null
  } catch {
    // A circle: two deleted categories name each other.
    return null
  }
}

/**
 * Forgets that categories of this Mac were ones of the dashboard.
 *
 * Nobody knows any more where the lines of a category in a circle should go. Its deletion would send them to
 * General, so the next sync lists the category of the dashboard again instead.
 */
function withoutBound(
  binding: OfflineWorkspace['binding'],
  ids: string[],
): OfflineWorkspace['binding'] {
  if (!binding) return binding
  const leave = <Value>(record: Record<string, Value>): Record<string, Value> =>
    Object.fromEntries(
      Object.entries(record).filter(([id]) => !ids.includes(id)),
    )
  return {
    ...binding,
    serverCategoryIds: leave(binding.serverCategoryIds),
    base: leave(binding.base),
    declined: leave(binding.declined),
  }
}

/**
 * Lets a workspace open in which something names a category that is not there any more.
 *
 * CoreLive 0.37.0 and older could throw a new category away and leave it as the open one. The notes could not
 * be opened then. The storage thread calls this before it shows a file. What is missing is replaced by the
 * category that took its place, or by the default one. No note, finished line or category goes away.
 *
 * @returns The same object when nothing is missing.
 * @example mendReferences(state).selectedCategoryId // => General, when the open category is gone
 */
export function mendReferences(state: OfflineWorkspace): OfflineWorkspace {
  const fallback = findFallback(state)
  // Without a single note there is nothing to open.
  if (fallback === undefined) return state
  const lostMoves = Object.keys(state.categoryMoves).filter(
    (id) => followMoves(state, id) === null,
  )
  const moved: OfflineWorkspace = lostMoves.length
    ? {
        ...state,
        categoryMoves: {
          ...state.categoryMoves,
          ...Object.fromEntries(lostMoves.map((id) => [id, fallback])),
        },
        binding: withoutBound(state.binding, lostMoves),
      }
    : state
  // One that the dashboard has as it is follows the deletions by itself; one that waits would wait for ever.
  const isStranded = ({ categoryId, remote, revision }: OfflineCompletion) =>
    (remote?.revision ?? 0) < revision &&
    !state.categories.some((category) => category.id === categoryId)
  const lostLines = Object.entries(state.completions).filter(([, line]) =>
    isStranded(line),
  )
  const find = (id: string): string =>
    state.categories.some((category) => category.id === id) ? id : fallback
  const isOpenThere = hasNote(state, state.selectedCategoryId)
  if (isOpenThere && !lostMoves.length && !lostLines.length) return state
  const open = followMoves(moved, state.selectedCategoryId) ?? fallback
  return {
    ...moved,
    selectedCategoryId: isOpenThere
      ? state.selectedCategoryId
      : hasNote(state, open)
        ? open
        : fallback,
    completions: {
      ...state.completions,
      ...Object.fromEntries(
        lostLines.map(([id, line]) => [
          id,
          { ...line, categoryId: find(settledCategory(moved, line)) },
        ]),
      ),
    },
  }
}

/**
 * Whether the file before has a note that was thrown away in the current one.
 *
 * {@link mendReferences} opens the current file again, and the next save would replace the one before it. When
 * CoreLive was closed right after a category had gone away, that one is the last place with the words. A row
 * keeps its id when its category goes into another one, so a row that is in no note any more was thrown away.
 *
 * Only the save right before counts, and only the one of this Mac. Then the sync was the one that has written
 * since, so going back loses no word of the person.
 *
 * @param state - A file in which a category is missing.
 * @param previous - The file before it.
 * @example hasLostNote(state, previous) // => true when "Call Ada" stands only in the file before
 */
export function hasLostNote(
  state: OfflineWorkspace,
  previous: OfflineWorkspace,
): boolean {
  if (
    previous.deviceId !== state.deviceId ||
    previous.revision !== state.revision - 1
  )
    return false
  const kept = new Set(
    Object.values(state.drafts).flatMap(({ rows }) => rows.map(({ id }) => id)),
  )
  return Object.entries(previous.drafts).some(
    ([id, { rows }]) =>
      !hasNote(state, id) &&
      rows.some((row) => row.text.trim() !== '' && !kept.has(row.id)),
  )
}
