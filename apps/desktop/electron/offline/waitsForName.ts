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

import { findDestination } from './categoryState'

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
 * Finds the change that has to reach the dashboard before a new category: the one that frees its name.
 *
 * @returns
 * - What this change needs there itself: a destination, a new parent, or null for nothing
 * - null when the name is free, or when the old one has the same name here too: then the two become one
 * @example findChange(newWork, state, binding) // => { needs: general } after the old Work was deleted into General
 */
function findChange(
  category: LocalCategory,
  state: OfflineWorkspace,
  binding: AccountBinding,
): { needs: string | null } | null {
  const oldId = findOldNamesake(category, binding)
  if (oldId === undefined) return null
  const old = state.categories.find(({ id }) => id === oldId)
  if (!old) return { needs: findDestination(state, binding, oldId) }
  const isSame =
    old.parentId === category.parentId && hasSameName(old, category)
  return isSame ? null : { needs: old.parentId }
}

/**
 * Whether one category can be on the dashboard only after another one: a circle, in which neither could go first.
 *
 * @param state - The workspace with its binding.
 * @param firstId - The category that would have to be there first.
 * @param laterId - The one that somebody wants there, or null for none.
 * @example isNeededBy(state, binding, newWork, destinationOfTheOldWork) // => false for General
 */
export function isNeededBy(
  state: OfflineWorkspace,
  { binding, firstId }: { binding: AccountBinding; firstId: string },
  laterId: string | null,
): boolean {
  const visited = new Set<string>()
  let id = laterId
  while (
    id !== null &&
    binding.serverCategoryIds[id] === undefined &&
    !visited.has(id)
  ) {
    if (id === firstId) return true
    visited.add(id)
    const category = state.categories.find((entry) => entry.id === id)
    if (!category) return false
    const { parentId } = category
    const isParentNew =
      parentId !== null && binding.serverCategoryIds[parentId] === undefined
    id = isParentNew
      ? parentId
      : (findChange(category, state, binding)?.needs ?? null)
  }
  return false
}

/**
 * Whether a new category has to wait, because the dashboard still has an old one with its name.
 *
 * It waits also while the dashboard refuses the change of the old one and the person has to decide.
 * `deriveOperations` asks at every merge.
 *
 * @returns
 * - true while the old one has the name there, and here another name, another place or no category
 * - false when its own parent is new: nobody can have the name there, and it goes right after its parent
 * - false when the change of the old one needs this category in turn, so that neither could go first
 * @example waitsForName(newWork, state, binding) // => true until the old Work is deleted there
 */
export function waitsForName(
  category: LocalCategory,
  state: OfflineWorkspace,
  binding: AccountBinding,
): boolean {
  const { id: firstId, parentId } = category
  if (parentId !== null && binding.serverCategoryIds[parentId] === undefined)
    return false
  const change = findChange(category, state, binding)
  return (
    change !== null && !isNeededBy(state, { binding, firstId }, change.needs)
  )
}
