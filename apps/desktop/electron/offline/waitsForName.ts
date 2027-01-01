/**
 * Which change has to reach the dashboard first, when a new category has the name of an old one.
 *
 * Somebody can delete, rename or move "Work" and make a new "Work" before the Mac has synced. Sent first, the
 * dashboard would take the new one for the old one.
 *
 * @module waitsForName
 */
import { normalizeCategoryName } from '@corelive/desktop-contract/category-validator'
import type {
  AccountBinding,
  LocalCategory,
  OfflineWorkspace,
} from '@corelive/desktop-contract/offline-workspace-v2'

import { resolveMove } from './categoryState'

/** Whether two categories have the same name for a person. */
function hasSameName(one: { name: string }, other: { name: string }): boolean {
  return normalizeCategoryName(one.name) === normalizeCategoryName(other.name)
}

/**
 * Finds the synced category that has the name and the place of a new one on the dashboard.
 *
 * @returns Its local id, also when it was deleted here; undefined when the name is free there.
 * @example findOldNamesake(newWork, binding) // => the id of the Work that was deleted here
 */
function findOldNamesake(
  category: LocalCategory,
  { base, serverCategoryIds }: AccountBinding,
): string | undefined {
  return Object.keys(serverCategoryIds).find((id) => {
    const old = base[id]
    return (
      old &&
      old.parentLocalId === category.parentId &&
      hasSameName(old, category)
    )
  })
}

/**
 * Finds the category into which one goes that was deleted here.
 *
 * The dashboard can have deleted the destination since, while its writing still waits here. Then its lines are
 * in another one there, and the deletion goes to that one too.
 *
 * @returns Null when the moves lead in a circle.
 * @example findDestination(state, binding, oldWork) // => the id of General
 */
export function findDestination(
  state: OfflineWorkspace,
  binding: AccountBinding,
  localId: string,
): string | null {
  const chosen = resolveMove(state.categoryMoves, localId)
  if (!chosen.ok) return null
  const visited = new Set<string>()
  let current = chosen.id
  for (;;) {
    const isRemoved = state.categories.some(
      (category) => category.id === current && category.removed,
    )
    const tookOver = isRemoved ? binding.deletionReceipts[current] : undefined
    if (tookOver === undefined) return current
    visited.add(current)
    const next = resolveMove(state.categoryMoves, tookOver)
    // Each side deleted one into the other. It waits until the person has moved the writing.
    if (!next.ok || next.id === localId || visited.has(next.id))
      return chosen.id
    current = next.id
  }
}

/**
 * Whether a new category has to wait, because the dashboard still has an old one with its name.
 *
 * It waits also while the dashboard refuses the change of the old one and the person has to decide.
 * `deriveOperations` asks at every merge, and `applyAdopted` when the dashboard has taken a new one for an old one.
 *
 * @returns
 * - true while the old one has the name there, and here another name, another place or no category
 * - false when the old one has the same name here too: then the two become one
 * - false when the change of the old one waits for this category in turn, so that neither could go first
 * @example waitsForName(newWork, state, binding) // => true until the old Work is deleted there
 */
export function waitsForName(
  category: LocalCategory,
  state: OfflineWorkspace,
  binding: AccountBinding,
): boolean {
  const isNew = (id: string): boolean =>
    binding.serverCategoryIds[id] === undefined
  // Its place is not on the dashboard yet, so nobody can have the name there. It goes right after its parent.
  if (category.parentId !== null && isNew(category.parentId)) return false
  const visited = new Set<string>()
  let current: LocalCategory | undefined = category
  // From a new category to the new one that has to be on the dashboard before it.
  while (current && isNew(current.id)) {
    // Only a category of the circle itself goes ahead. Another one waits for them.
    if (visited.has(current.id)) return current !== category
    visited.add(current.id)
    const waiting: LocalCategory = current
    let neededId: string | null = waiting.parentId
    if (neededId === null || !isNew(neededId)) {
      const oldId = findOldNamesake(waiting, binding)
      const old = state.categories.find(({ id }) => id === oldId)
      const isSame =
        old && old.parentId === waiting.parentId && hasSameName(old, waiting)
      // This one can go at once, and everything that waits for it can go after it.
      if (oldId === undefined || isSame) return waiting !== category
      neededId = old ? old.parentId : findDestination(state, binding, oldId)
    }
    current = state.categories.find(({ id }) => id === neededId)
  }
  return true
}
