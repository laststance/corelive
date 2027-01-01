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
  operationField,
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
    // One that is still wanted is no part of a ring. The Mac asks then, or its lines would not go where they should.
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

/** Who has which name in which place, made once for each list. A long chain of names is slow without it. */
const HOLDERS = new WeakMap<List, Map<string, string>>()

/** Finds the category that has a name in a place of a list.
 * @example findHolder(list, { name: 'Work', parentLocalId: null }) // => the id of "Work", or undefined
 */
function findHolder(
  list: List,
  { name, parentLocalId }: Pick<Entry, 'name' | 'parentLocalId'>,
): string | undefined {
  const keyOf = (each: Pick<Entry, 'name' | 'parentLocalId'>): string =>
    `${each.parentLocalId} ${normalizeCategoryName(each.name)}`
  let holders = HOLDERS.get(list)
  if (!holders) {
    // The first one counts when two have the same.
    holders = new Map(
      [...list].reverse().map(([id, each]) => [keyOf(each), id]),
    )
    HOLDERS.set(list, holders)
  }
  return holders.get(keyOf({ name, parentLocalId }))
}

/** Whether the dashboard would take a change on this list. */
function isAllowedOn(list: List, change: Change): boolean {
  const there = list.get(change.id)
  if (change.field !== 'create' && !there) return false
  if (change.field === 'name') {
    const { parentLocalId } = there!
    const holder = findHolder(list, { name: change.value!, parentLocalId })
    if (holder !== undefined && holder !== change.id) return false
  }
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

/** Writes a step as the operation that the dashboard gets, with what it has there now. The queue gives it an id. */
function toOperation(
  { id: localId, field, value }: Change,
  list: List,
): CategoryOperation {
  const operationId = ''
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
      return {
        operationId,
        type: 'delete',
        localId,
        destinationLocalId: value,
        expected: { name: there.name, parentLocalId: there.parentLocalId },
      }
  }
}

/**
 * Finds names that go round: each one wants the name of the next. They go as one operation.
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
      const { parentLocalId }: Entry = list.get(next.id)!
      const holder = findHolder(list, {
        name: String(next.value),
        parentLocalId,
      })
      next = renames.find(({ id }) => id === holder)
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
 * @example deriveChanges(state, binding, isListed).map(({ type }) => type) // => ['delete', 'create']
 */
export function deriveChanges(
  state: OfflineWorkspace,
  binding: AccountBinding,
  isListed: (localId: string) => boolean,
): CategoryOperation[] {
  const last: List = new Map(
    Object.entries(binding.base).filter(([id]) => isListed(id)),
  )
  const isNew = (id: string | null): boolean =>
    id !== null && binding.serverCategoryIds[id] === undefined
  const idsHere = new Set(state.categories.map(({ id }) => id))
  const isDeletedHere = (id: string): boolean => !idsHere.has(id)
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
        // The deletion of its main category brings a subcategory to the top by itself.
        const main = there?.parentLocalId ?? null
        const comesByItself =
          field === 'parentLocalId' &&
          entry.parentLocalId === null &&
          main !== null &&
          isDeletedHere(main)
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

  /** Finds the categories that have the same name and place as a new one on this Mac. */
  const findNamesakes = (id: string, value: Entry): string[] =>
    entries
      .filter(
        (other) =>
          other.id !== id &&
          other.entry.parentLocalId === value.parentLocalId &&
          isSameName(other.entry.name, value.name),
      )
      .map((other) => other.id)

  const canGo = (list: List, change: Change): boolean => {
    if (change.field !== 'create') return isAllowedOn(list, change)
    const namesakes = findNamesakes(change.id, change.value)
    const oldId = findHolder(list, change.value)
    // Two with the same name and place become one, unless the dashboard gave one of them that name or place. Then the
    // Mac asks.
    if (oldId !== undefined && namesakes.includes(oldId))
      return ![
        getMarker(binding, change.id, 'name'),
        getMarker(binding, oldId, 'name'),
        getMarker(binding, oldId, 'parentLocalId'),
      ].some(Boolean)
    // The other one is new too. The one that the Mac asks about lets it go first.
    if (namesakes.length && getMarker(binding, change.id, 'name')) return false
    // If the change before it is refused, a new category would become one with the old one of its name. So its
    // name and its place have to be free on the dashboard already.
    return (
      isAllowedOn(list, change) &&
      (isNew(change.value.parentLocalId) || isAllowedOn(last, change))
    )
  }

  /**
   * Finds a subcategory that has to go to the top before the deletion of its main category.
   *
   * That deletion sends its lines into a new category inside this one, which has to be a main category for that.
   */
  const findPromotion = (list: List): Change | undefined =>
    entries
      .filter(({ id, entry }) => {
        const main = list.get(id)?.parentLocalId ?? null
        if (main === null || entry.parentLocalId !== null) return false
        const destination = findDestination(state, binding, main)
        return (
          isDeletedHere(main) &&
          entries.some(
            (other) =>
              other.id === destination &&
              other.entry.parentLocalId === id &&
              !list.has(other.id),
          )
        )
      })
      .map(({ id }): Change => ({ id, field: 'parentLocalId', value: null }))
      .find((change) => !isDeclined(change) && isAllowedOn(list, change))

  /** Takes every change that can go from a list on, each after the one that it needs. */
  const collect = (
    from: List,
  ): { operations: CategoryOperation[]; list: List } => {
    const operations: CategoryOperation[] = []
    let list = from
    const take = (change: Change): void => {
      operations.push(toOperation(change, list))
      list = applyTo(list, change)
    }
    for (;;) {
      const sent = operations.length
      const wanted = findWanted(list).filter((change) => !isDeclined(change))
      const takeAll = (...fields: Change['field'][]): boolean => {
        for (const change of wanted)
          if (fields.includes(change.field) && canGo(list, change)) take(change)
        return operations.length > sent
      }
      if (takeAll('create', 'name')) continue
      const ring = findRing(wanted, list)
      if (ring.length) {
        operations.push({
          operationId: '',
          type: 'renameSet',
          items: ring.map(({ id, value }) => ({
            localId: id,
            name: String(value),
            expected: { name: list.get(id)!.name },
          })),
        })
        for (const change of ring) list = applyTo(list, change)
        continue
      }
      if (takeAll('color', 'parentLocalId')) continue
      // Nothing else can go, so the rest can wait for a deletion. One at a time, and not one that would take the
      // name of a new category that goes with the next sync.
      const deletions = wanted.filter(({ field }) => field === 'delete')
      const canBeDeleted = (change: Change): boolean =>
        canGo(list, change) &&
        !wanted.some(
          (other) =>
            other.field === 'create' &&
            isAllowedOn(list, other) &&
            !isAllowedOn(applyTo(list, change), other),
        )
      // One whose subcategory wants to go somewhere else comes last.
      const isLeft = (id: string): boolean =>
        wanted.some(
          (move) =>
            move.field === 'parentLocalId' &&
            list.get(move.id)?.parentLocalId === id,
        )
      const next =
        deletions.find((each) => !isLeft(each.id) && canBeDeleted(each)) ??
        deletions.find(canBeDeleted) ??
        findPromotion(list)
      if (!next) return { operations, list }
      take(next)
    }
  }

  const { operations } = collect(last)
  for (const operation of operations)
    if (operation.type !== 'renameSet')
      clearMarker(binding, operation.localId, operationField(operation))

  // New categories that wait, because an old one on the dashboard has their name.
  const waiting = entries.flatMap(({ id, entry }) => {
    const oldId = isNew(id) ? findHolder(last, entry) : undefined
    // Its name is free now, here and there.
    if (oldId === undefined && isNew(id) && !findNamesakes(id, entry).length)
      clearMarker(binding, id, 'name')
    return oldId === undefined ? [] : [{ id, name: entry.name, oldId }]
  })
  if (operations.length) return operations

  // Nothing can go.
  const heir = findWanted(last).find(
    (change) =>
      change.field === 'create' &&
      !isDeclined(change) &&
      waiting.some(
        ({ id, oldId }) =>
          id === change.id && isInRing(state, binding, { oldId, newId: id }),
      ),
  )
  if (heir) return [toOperation(heir, last)]

  // If the old one is still wanted, the dashboard would make the two one. So the person decides.
  const asking = waiting.filter(({ oldId }) => !isDeletedHere(oldId))
  for (const { id, name } of asking)
    setMarker(binding, id, 'name', {
      kind: 'name-taken',
      localValue: name,
      serverValue: null,
    })
  // What can go once they have other names waits too, or the dashboard would undo it. The rest is stuck for a reason
  // of its own, so the dashboard refuses it, and the person hears of it now.
  const renamed = new Map(last)
  for (const { id } of asking) {
    const { entry } = entries.find((each) => each.id === id)!
    renamed.set(id, { ...entry, name: id })
  }
  const after = collect(renamed).list
  // The dashboard would undo a move that waits for another stuck change: the new main category has to be one
  // first, or the subcategories have to leave. The person hears of that other change.
  const findPlace = (id: string): string | null | undefined =>
    entries.find((each) => each.id === id)?.entry.parentLocalId
  const isBehindAnother = (id: string, parentLocalId: string): boolean =>
    (findPlace(parentLocalId) === null &&
      after.get(parentLocalId)?.parentLocalId !== null) ||
    [...after].some(
      ([child, there]) => there.parentLocalId === id && findPlace(child) !== id,
    )
  return findWanted(after)
    .filter((change) => {
      const { id, field, value } = change
      const isWaiting =
        field === 'create'
          ? isNew(value.parentLocalId) || findHolder(last, value) !== undefined
          : isNew(id) ||
            ((field === 'parentLocalId' || field === 'delete') &&
              isNew(value)) ||
            (field === 'parentLocalId' &&
              value !== null &&
              isBehindAnother(id, value))
      return !isWaiting && !isAllowedOn(after, change) && !isDeclined(change)
    })
    .map((change) => toOperation(change, last))
}
