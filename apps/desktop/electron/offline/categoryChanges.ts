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
  dropBinding,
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

const isSameName = (one: string, other: string): boolean =>
  normalizeCategoryName(one) === normalizeCategoryName(other)

/** Lets a new category go on as an old one of the dashboard that was deleted here. */
function takePlace(binding: AccountBinding, id: string, oldId: string): void {
  binding.serverCategoryIds[id] = binding.serverCategoryIds[oldId]!
  binding.base[id] = binding.base[oldId]!
  for (const entry of Object.values(binding.base))
    if (entry.parentLocalId === oldId) entry.parentLocalId = id
  dropBinding(binding, oldId)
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
  const live = liveCategories(state)
  const isNew = (id: string | null): boolean =>
    id !== null && binding.serverCategoryIds[id] === undefined
  const isDeletedHere = (id: string): boolean =>
    !state.categories.some((category) => category.id === id)
  const entries = live.map(({ id, name, color, parentId }) => ({
    id,
    entry: { name, color, parentLocalId: parentId },
  }))

  /** What the Mac wants and a list does not have, in the order of always. */
  const findWanted = (list: List): Change[] => [
    ...entries
      .filter(
        ({ id }) =>
          isNew(id) &&
          !list.has(id) &&
          !live.some((each) => each.id === id && each.isDefault),
      )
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
        const comesByItself =
          field === 'parentLocalId' &&
          entry[field] === null &&
          isDeletedHere(there?.[field] ?? id)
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
    if (
      !marker ||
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

  /** Whether a change needs the id of a category that this request makes. It can only go after all others. */
  const isLater = ({ field, value }: Change): boolean =>
    (field === 'parentLocalId' || field === 'delete') && isNew(value)

  /** Finds the category that has the name and the place of a new one on a list. */
  const findOld = (
    list: List,
    { name, parentLocalId }: Entry,
  ): string | undefined =>
    [...list].find(
      ([, there]) =>
        there.parentLocalId === parentLocalId && isSameName(there.name, name),
    )?.[0]
  /** Whether the old one has the same name and place on this Mac too. Then the two shall become one. */
  const isWantedTwice = (oldId: string | undefined, value: Entry): boolean =>
    entries.some(
      ({ id, entry }) =>
        id === oldId &&
        entry.parentLocalId === value.parentLocalId &&
        isSameName(entry.name, value.name),
    )

  const canGo = (list: List, change: Change): boolean => {
    if (change.field !== 'create') return isAllowedOn(list, change)
    if (isWantedTwice(findOld(list, change.value), change.value)) return true
    // If the change before it is refused, a new category would become one with the old one of its name. So its
    // name and its place have to be free on the dashboard already.
    return (
      isAllowedOn(list, change) &&
      (isNew(change.value.parentLocalId) || isAllowedOn(last, change))
    )
  }

  /** What a new category that cannot go waits for: its parent, or what the change of the old one needs. */
  const findNeeded = (
    id: string | null,
  ): { needs: string | null; oldId?: string } => {
    const entry = entries.find((each) => each.id === id)?.entry
    if (!entry || !isNew(id)) return { needs: null }
    if (isNew(entry.parentLocalId)) return { needs: entry.parentLocalId }
    const oldId = findOld(last, entry)
    if (oldId === undefined) return { needs: null }
    return {
      oldId,
      needs: isDeletedHere(oldId)
        ? findDestination(state, binding, oldId)
        : (entries.find((each) => each.id === oldId)?.entry.parentLocalId ??
          null),
    }
  }

  const operations: CategoryOperation[] = []
  let list = last
  const take = (change: Change): void => {
    operations.push(toOperation(change, list, nextId()))
    clearMarker(binding, change.id, change.field)
    list = applyTo(list, change)
  }
  for (const later of [false, true])
    for (;;) {
      const sent = operations.length
      const wanted = findWanted(list).filter((change) => !isDeclined(change))
      const canGoNow = (change: Change): boolean =>
        isLater(change) === later && canGo(list, change)
      for (const change of wanted)
        if (change.field !== 'delete' && canGoNow(change)) take(change)
      if (operations.length > sent) continue
      // Nothing else can go. So look for a ring, and only then for a deletion: others may wait for it.
      const ring = later ? [] : findRing(wanted, list)
      const deletion = wanted.find(
        (change) => change.field === 'delete' && canGoNow(change),
      )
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
      } else if (deletion) take(deletion)
      else break
    }
  /** Whether a new category is in a ring: what it waits for waits for it in turn, so that none could go first. */
  const isInRing = (id: string): boolean => {
    const passed = new Set<string>()
    let { needs } = findNeeded(id)
    while (needs !== null && needs !== id && !passed.has(needs)) {
      passed.add(needs)
      ;({ needs } = findNeeded(needs))
    }
    return needs === id
  }
  const isStuck = !operations.length
  for (const { id, entry } of entries.filter((each) => isNew(each.id))) {
    const { oldId } = findNeeded(id)
    const isRing = oldId !== undefined && isInRing(id)
    if (isRing && isStuck && isDeletedHere(oldId)) {
      // The deletion of the old one needs this one there. So it goes on as the old one, and nothing is deleted.
      takePlace(binding, id, oldId)
      return deriveChanges(state, binding, isListed, nextId)
    }
    // The old one is still wanted. The dashboard would make the two one, so the person decides.
    if (!isRing || isDeletedHere(oldId)) clearMarker(binding, id, 'name')
    else if (isStuck)
      setMarker(binding, id, 'name', {
        kind: 'name-taken',
        localValue: entry.name,
        serverValue: null,
      })
  }
  if (isStuck)
    for (const change of findWanted(list))
      if (change.field !== 'create' && !isLater(change) && !isDeclined(change))
        operations.push(toOperation(change, list, nextId()))
  return operations
}
