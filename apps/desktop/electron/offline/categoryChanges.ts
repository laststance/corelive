/**
 * Which changes of the categories go to the dashboard now, and in which order (#412).
 *
 * It starts from the last list of the dashboard. It takes a change that does there exactly what this Mac wants,
 * applies it to the list, and looks again. So no change can arrive before the one that it needs.
 *
 * @module categoryChanges
 */
import {
  CATEGORY_FIELDS,
  type CategoryOperation,
} from '@corelive/desktop-contract/category-sync'
import {
  normalizeCategoryName,
  validateCategorySet,
} from '@corelive/desktop-contract/category-validator'
import type {
  AccountBinding,
  OfflineWorkspace,
} from '@corelive/desktop-contract/offline-workspace-v2'

import {
  clearMarker,
  createKey,
  findDestination,
  getMarker,
  liveCategories,
  setMarker,
  SUPPRESSING_KINDS,
} from './categoryState'

type Entry = AccountBinding['base'][string]
/** The list of the dashboard: local id to what the category is there. */
type List = ReadonlyMap<string, Entry>

/** One step: a new category, one field of a known one, or a deletion into another one. */
type Change =
  | { id: string; field: 'create'; value: Entry }
  | { id: string; field: keyof Entry; value: string | null }
  | { id: string; field: 'delete'; value: string }

/** More names than this in a ring are refused one by one, and the person decides. */
const LONGEST_RING = 16

/** Refusals that are over as soon as the dashboard would take the change. */
const PASSING_REFUSALS = new Set([
  'name-taken',
  'invalid-parent',
  'delete-blocked',
])

/** The list after a change. The subcategories of a deleted category become main ones. */
function applyTo(list: List, { id, field, value }: Change): List {
  const next = new Map(list)
  if (field === 'create') return next.set(id, value)
  if (field !== 'delete')
    return next.set(id, { ...list.get(id)!, [field]: value })
  next.delete(id)
  for (const [child, entry] of next)
    if (entry.parentLocalId === id)
      next.set(child, { ...entry, parentLocalId: null })
  return next
}

/** Whether the dashboard takes two names for the same one. */
export const isSameName = (one: string, other: string): boolean =>
  normalizeCategoryName(one) === normalizeCategoryName(other)

/**
 * Whether the deletion of an old category waits for the new one of its name: because it sends its lines there, or
 * into a category that needs the new one.
 *
 * The new one waits for that deletion too, so neither can go first. The new one goes up as it is then, and when the
 * dashboard takes it for the old one, it goes on as that one.
 *
 * @param pair - The id of the old category and of the new one.
 * @example isInRing(state, binding, { oldId: work, newId: plans }) // => true after Work was deleted into Plans
 */
export function isInRing(
  state: OfflineWorkspace,
  binding: AccountBinding,
  { oldId, newId }: { oldId: string; newId: string },
): boolean {
  const isDeletedHere = (id: string): boolean =>
    !state.categories.some((category) => category.id === id)
  const findNeeded = (id: string): string | null => {
    const category = state.categories.find((each) => each.id === id)
    if (!category || binding.serverCategoryIds[id] !== undefined) return null
    const { name, parentId } = category
    if (parentId !== null && binding.serverCategoryIds[parentId] === undefined)
      return parentId
    const namesake = Object.keys(binding.base).find((each) => {
      const there = binding.base[each]!
      return there.parentLocalId === parentId && isSameName(there.name, name)
    })
    return namesake !== undefined && isDeletedHere(namesake)
      ? findDestination(state, binding, namesake)
      : null
  }
  if (!isDeletedHere(oldId)) return false
  let needed = findDestination(state, binding, oldId)
  for (let step = 0; needed !== null && needed !== newId; step++)
    needed = step < state.categories.length ? findNeeded(needed) : null
  return needed === newId
}

/** Whether the dashboard would take a change on this list. */
function isAllowedOn(list: List, change: Change): boolean {
  const countProblems = (each: List): number =>
    validateCategorySet(
      [...each].map(([id, { name, parentLocalId }]) => ({
        id,
        name,
        parentId: parentLocalId,
        isDefault: false,
      })),
    ).length
  const hasDestination = change.field !== 'delete' || list.has(change.value)
  return (
    hasDestination &&
    countProblems(applyTo(list, change)) <= countProblems(list)
  )
}

/** Writes a step as the operation that the dashboard gets, with what it has there now. */
function toOperation(
  { id: localId, field, value }: Change,
  list: List,
  operationId: string,
): CategoryOperation {
  const there = list.get(localId)!
  switch (field) {
    case 'create':
      return {
        operationId,
        type: 'create',
        localId,
        ...value,
        isDefault: false,
      }
    case 'name':
      return {
        operationId,
        type: 'rename',
        localId,
        name: value!,
        expected: { name: there.name },
      }
    case 'color':
      return {
        operationId,
        type: 'recolor',
        localId,
        color: value as Entry['color'],
        expected: { color: there.color },
      }
    case 'parentLocalId':
      return {
        operationId,
        type: 'reparent',
        localId,
        parentLocalId: value,
        expected: { parentLocalId: there.parentLocalId },
      }
    case 'delete':
      return { operationId, type: 'delete', localId, destinationLocalId: value }
  }
}

/**
 * Finds names that go round: each one wants the name of the next (EA7). They go as one operation.
 *
 * @example findRing(wanted, list).length // => 2 for a swap of "Work" and "Home", and 0 without a ring
 */
function findRing(wanted: Change[], list: List): Change[] {
  const renames = wanted.filter(({ field }) => field === 'name')
  for (const first of renames) {
    const ring: Change[] = []
    let next: Change | undefined = first
    while (next && !ring.includes(next)) {
      ring.push(next)
      const name = String(next.value)
      const { parentLocalId }: Entry = list.get(next.id)!
      next = renames.find(({ id }): boolean => {
        const holder = list.get(id)!
        return (
          holder.parentLocalId === parentLocalId &&
          isSameName(holder.name, name)
        )
      })
    }
    if (next === first && ring.length > 1 && ring.length <= LONGEST_RING)
      return ring
  }
  return []
}

/**
 * Lists the operations to send, in their order.
 *
 * Several that could go keep the order of always: new categories, names, colors, places, deletions. What cannot
 * go yet is asked again at the next merge, after the answers to these. When nothing can go at all, the dashboard
 * gets the rest as it is and refuses it, and Sync details asks the person. Only a new category stays here then:
 * the dashboard would not refuse it, but make it one with the old one of its name.
 *
 * @param state - The workspace after the merge.
 * @param binding - Its binding. `base` is the last list of the dashboard; markers of refusals that are over go.
 * @param isListed - Whether the dashboard still has the category of a local id.
 * @param nextId - Id source for the operations.
 * @example deriveChanges(state, binding, isListed, nextId).map(({ type }) => type) // => ['delete', 'create']
 */
export function deriveChanges(
  state: OfflineWorkspace,
  binding: AccountBinding,
  isListed: (localId: string) => boolean,
  nextId: () => string,
): CategoryOperation[] {
  const last: List = new Map(
    Object.entries(binding.base).filter(([id]) => isListed(id)),
  )
  const isNew = (id: string | null): boolean =>
    id !== null && binding.serverCategoryIds[id] === undefined
  const isDeletedHere = (id: string): boolean =>
    !state.categories.some((category) => category.id === id)
  const entries = liveCategories(state).map(
    ({ id, isDefault, name, color, parentId }) => ({
      id,
      isDefault,
      entry: { name, color, parentLocalId: parentId },
    }),
  )

  /** What the Mac wants and a list does not have, in the order of always. */
  const findWanted = (list: List): Change[] => [
    ...entries
      .filter(({ id, isDefault }) => isNew(id) && !isDefault && !list.has(id))
      .sort(
        (one, other) =>
          Number(one.entry.parentLocalId !== null) -
          Number(other.entry.parentLocalId !== null),
      )
      .map(({ id, entry }): Change => ({ id, field: 'create', value: entry })),
    ...CATEGORY_FIELDS.flatMap((field) =>
      entries.flatMap(({ id, entry }): Change[] => {
        const there = list.get(id)
        // The deletion of its main category brings a subcategory to the top by itself, when it can go now.
        const main = there?.parentLocalId ?? null
        const comesByItself =
          field === 'parentLocalId' &&
          entry.parentLocalId === null &&
          main !== null &&
          isDeletedHere(main) &&
          !isNew(findDestination(state, binding, main))
        return !there || there[field] === entry[field] || comesByItself
          ? []
          : [{ id, field, value: entry[field] }]
      }),
    ),
    ...[...list.keys()].filter(isDeletedHere).flatMap((id): Change[] => {
      const destination = findDestination(state, binding, id)
      return destination === null || destination === id
        ? []
        : [{ id, field: 'delete', value: destination }]
    }),
  ]

  /** Whether the dashboard has refused just this change, and would do it again. */
  const isDeclined = (change: Change): boolean => {
    const { id, field, value } = change
    const marker = getMarker(binding, id, field)
    // The dashboard had no such destination then. It can refuse the deletion for another reason now, and tell it.
    const isThereAgain =
      field === 'delete' && marker?.kind === 'invalid-parent' && last.has(value)
    if (
      !marker ||
      isThereAgain ||
      (PASSING_REFUSALS.has(marker.kind) && isAllowedOn(last, change))
    )
      return false
    if (field === 'create')
      return (
        marker.localValue ===
        createKey({ ...value, parentId: value.parentLocalId })
      )
    if (field === 'delete') return marker.localValue === value
    return (
      SUPPRESSING_KINDS.has(marker.kind) &&
      marker.localValue === value &&
      marker.serverValue === last.get(id)?.[field]
    )
  }

  /** Finds the category that has the name and the place of a new one on a list. */
  const findOld = (
    list: List,
    { name, parentLocalId }: Entry,
  ): string | undefined =>
    [...list].find(
      ([, there]) =>
        there.parentLocalId === parentLocalId && isSameName(there.name, name),
    )?.[0]
  /**
   * Whether the old one has the same name and place on this Mac too. Then the two shall become one, unless the
   * dashboard gave it that name or place back.
   */
  const isWantedTwice = (id: string, value: Entry, oldId?: string): boolean =>
    entries.some(
      (old) =>
        old.id === oldId &&
        old.entry.parentLocalId === value.parentLocalId &&
        isSameName(old.entry.name, value.name),
    ) &&
    ![
      getMarker(binding, id, 'name'),
      getMarker(binding, oldId!, 'name'),
      getMarker(binding, oldId!, 'parentLocalId'),
    ].some(Boolean)

  const canGo = (list: List, change: Change): boolean => {
    if (change.field !== 'create') return isAllowedOn(list, change)
    if (isWantedTwice(change.id, change.value, findOld(list, change.value)))
      return true
    // If the change before it is refused, a new category would become one with the old one of its name. So its
    // name and its place have to be free on the dashboard already.
    return (
      isAllowedOn(list, change) &&
      (isNew(change.value.parentLocalId) || isAllowedOn(last, change))
    )
  }

  const operations: CategoryOperation[] = []
  let list = last
  const take = (change: Change): void => {
    operations.push(toOperation(change, list, nextId()))
    clearMarker(binding, change.id, change.field)
    list = applyTo(list, change)
  }
  for (;;) {
    const sent = operations.length
    const wanted = findWanted(list).filter((change) => !isDeclined(change))
    /** Whether a deletion would take the name of a new category that goes with the next sync. */
    const isTooEarly = (change: Change): boolean =>
      change.field === 'delete' &&
      wanted.some(
        (other) =>
          other.field === 'create' &&
          isAllowedOn(list, other) &&
          !isAllowedOn(applyTo(list, change), other),
      )
    const takeAll = (...fields: Change['field'][]): boolean => {
      for (const change of wanted)
        if (
          fields.includes(change.field) &&
          canGo(list, change) &&
          !isTooEarly(change)
        ) {
          take(change)
          // The others may wait for it, so a deletion goes alone.
          if (change.field === 'delete') break
        }
      return operations.length > sent
    }
    if (takeAll('create', 'name')) continue
    const ring = findRing(wanted, list)
    if (ring.length) {
      operations.push({
        operationId: nextId(),
        type: 'renameSet',
        items: ring.map(({ id, value }) => ({
          localId: id,
          name: String(value),
          expected: { name: list.get(id)!.name },
        })),
      })
      for (const change of ring) list = applyTo(list, change)
    } else if (!takeAll('color', 'parentLocalId') && !takeAll('delete')) break
  }

  // New categories that wait, because an old one on the dashboard has their name.
  const waiting = entries.flatMap(({ id, entry }) => {
    const oldId = isNew(id) ? findOld(last, entry) : undefined
    if (oldId === undefined && isNew(id)) clearMarker(binding, id, 'name')
    return oldId === undefined ? [] : [{ id, name: entry.name, oldId }]
  })
  if (operations.length) return operations

  // Nothing can go.
  const heir = findWanted(list).find(
    (change) =>
      change.field === 'create' &&
      !isDeclined(change) &&
      waiting.some(
        ({ id, oldId }) =>
          id === change.id && isInRing(state, binding, { oldId, newId: id }),
      ),
  )
  if (heir) return [toOperation(heir, list, nextId())]

  // If the old one is still wanted, the dashboard would make the two one. So the person decides, and the changes
  // that wait for it wait too.
  const asking = waiting.filter(({ oldId }) => !isDeletedHere(oldId))
  for (const { id, name } of asking)
    setMarker(binding, id, 'name', {
      kind: 'name-taken',
      localValue: name,
      serverValue: null,
    })
  if (asking.length) return []

  for (const change of findWanted(list)) {
    const { field, value } = change
    const isWaiting =
      field === 'create'
        ? isNew(value.parentLocalId) || findOld(last, value) !== undefined
        : (field === 'parentLocalId' || field === 'delete') && isNew(value)
    if (!isWaiting && !isDeclined(change))
      operations.push(toOperation(change, list, nextId()))
  }
  return operations
}
