/**
 * The pure three-way category merge (#216 D4, C19) — the single owner of category state.
 *
 * It is the only producer of category operations. Run inside the storage worker's disk
 * transaction on a cloned workspace, it:
 *
 * 1. binds the server's categories to local ones (existing binding, else name path; the local
 *    default pairs with the server `isDefault`) and adds server-only categories (D4 table);
 * 2. mirrors server deletions with the recorded destination chain (EA11c guards);
 * 3. applies one-sided server changes and turns two-sided ones into declined rows (C18);
 * 4. validates the whole merged set with the shared validator (EA5);
 * 5. re-derives every not-yet-sent operation (create, rename/EA7 renameSet, recolor, reparent,
 *    delete) and replaces the queued set, keeping unchanged operations' ids.
 *
 * @module categoryMerge
 */
import {
  CATEGORY_FIELDS,
  type CategoryField,
  type CategoryOperation,
} from '@corelive/desktop-contract/category-sync'
import {
  normalizeCategoryName,
  validateCategorySet,
} from '@corelive/desktop-contract/category-validator'
import type { EditorCategory } from '@corelive/desktop-contract/offline-workspace'
import type {
  AccountBinding,
  CategoryOutboxEntry,
  LocalCategory,
  OfflineWorkspace,
} from '@corelive/desktop-contract/offline-workspace-v2'

import { deriveChanges, isSameName } from './categoryChanges'
import {
  baseFieldValue,
  clearMarker,
  dropBinding,
  dropCategoryOperations,
  entryTouches,
  fieldValue,
  findDestination,
  getMarker,
  hasMovedUp,
  keepOnDashboard,
  liveCategories,
  operationField,
  operationMarkerId,
  operationSignature,
  pathOf,
  pushHistory,
  retireIntoCategory,
  serverToLocalMap,
  setBaseFieldValue,
  setFieldValue,
  setMarker,
  SUPPRESSING_KINDS,
  type CategoryContext,
} from './categoryState'
import { dashboardCategory } from './effectiveCategory'

/** What the server told the desktop about one account's categories. */
export interface CategoryMergeInput {
  accountId: string
  displayEmail: string | null
  categories: EditorCategory[]
  deletions: { sourceId: number; destinationId: number }[]
}

/** Hop bound of the deletion chain walk (EA11c). */
const MAX_CHAIN_HOPS = 1000

/**
 * Whether any category operation is in flight or uncertain; the merge waits for receipts (C19).
 *
 * @param state - Workspace to inspect.
 * @returns True when a `sent` category operation exists.
 * @example if (hasUncertainCategoryOperation(state)) return
 */
function hasUncertainCategoryOperation(state: OfflineWorkspace): boolean {
  return Object.values(state.categoryOutbox).some(
    (entry) => entry.state === 'sent',
  )
}

/**
 * Runs the whole merge against the server's current list (see module doc).
 *
 * @param state - A clone of the workspace; mutated in place.
 * @param input - The verified account and the server's categories and deletions.
 * @param context - Clock and id source.
 * @returns False when it deferred because an operation is still uncertain (nothing changed).
 * @throws {@link WorkspaceCommandError} never; refusals become declined rows.
 * @example
 * ```ts
 * const merged = mergeCategories(clone, { accountId, displayEmail, categories, deletions }, ctx)
 * ```
 */
export function mergeCategories(
  state: OfflineWorkspace,
  input: CategoryMergeInput,
  context: CategoryContext,
): boolean {
  // C19: in-flight / uncertain operations settle by receipts first.
  if (hasUncertainCategoryOperation(state)) return false
  const binding = (state.binding ??= {
    accountId: input.accountId,
    displayEmail: input.displayEmail,
    serverCategoryIds: {},
    base: {},
    declined: {},
    deletionReceipts: {},
    lastSyncedAt: null,
  })
  if (input.displayEmail) binding.displayEmail = input.displayEmail
  const serverLive = input.categories.filter((category) => !category.removed)
  const serverById = new Map(
    serverLive.map((category) => [category.id, category]),
  )

  bindServerCategories(state, binding, serverLive, context)
  const moved = mirrorServerDeletions(
    state,
    binding,
    serverById,
    input.deletions,
    context,
  )
  const keptElsewhere = keepChangedElsewhere(
    state,
    binding,
    serverById,
    context,
  )
  syncFields(state, binding, serverById)
  // All names and places are the ones of now. One that got a main category meanwhile was put there on purpose.
  for (const category of moved)
    if (category.parentId === null && liveCategories(state).includes(category))
      askAboutNamesake(state, binding, category)
  for (const category of keptElsewhere)
    askAboutNamesake(state, binding, category)
  for (const category of liveCategories(state)) {
    if (!hasMovedUp(binding, category.id)) continue
    // The dashboard has it now, or somebody has put it somewhere here.
    if (binding.serverCategoryIds[category.id] || category.parentId !== null)
      clearMarker(binding, category.id, 'parentLocalId')
    else askAboutNamesake(state, binding, category)
  }
  validateMergedSet(state, binding, context)
  const isListed = (localId: string): boolean =>
    serverById.has(binding.serverCategoryIds[localId] ?? -1)
  replaceQueuedOperations(
    state,
    deriveChanges(state, binding, isListed),
    context.nextId,
  )
  return true
}

/**
 * Pairs unbound local categories with server ones and adds server-only categories (D4 table).
 *
 * @example bindServerCategories(state, binding, serverLive, ctx)
 */
function bindServerCategories(
  state: OfflineWorkspace,
  binding: AccountBinding,
  serverLive: EditorCategory[],
  context: CategoryContext,
): void {
  const ordered = [
    ...serverLive.filter((category) => category.parentId === null),
    ...serverLive.filter((category) => category.parentId !== null),
  ]
  const serverToLocal = serverToLocalMap(binding)
  for (const server of ordered) {
    if (serverToLocal.has(server.id)) continue
    const parentLocal =
      server.parentId === null
        ? null
        : (serverToLocal.get(server.parentId) ?? null)
    // An existing unbound local category with the same name path (or the default pair) binds.
    const match = liveCategories(state).find(
      (category) =>
        binding.serverCategoryIds[category.id] === undefined &&
        !(isAskedAbout(binding, category) && hasNamesake(state, category)) &&
        !hasMovedUp(binding, category.id) &&
        (server.isDefault
          ? category.isDefault
          : !category.isDefault &&
            category.parentId === parentLocal &&
            normalizeCategoryName(category.name) ===
              normalizeCategoryName(server.name)),
    )
    let localId: string
    if (match) {
      localId = match.id
      if (server.isDefault) {
        // The default's name and place are fixed; the pairing adopts the server's.
        match.name = server.name
        match.parentId = null
      }
    } else {
      localId = context.nextId()
      state.categories.push({
        id: localId,
        name: server.name,
        color: server.color,
        isDefault: server.isDefault,
        parentId: parentLocal,
        removed: false,
        historical: false,
        notesOnly: false,
        file: null,
        fieldRevisions: { name: 0, color: 0, parentLocalId: 0 },
      })
      state.drafts[localId] ??= {
        revision: 0,
        rows: [{ id: context.nextId(), text: '' }],
      }
    }
    binding.serverCategoryIds[localId] = server.id
    binding.base[localId] = {
      name: server.name,
      color: server.color,
      parentLocalId: parentLocal,
    }
    serverToLocal.set(server.id, localId)
  }
}

/**
 * Mirrors categories the server (web or another Mac) deleted, using the recorded destination chain.
 *
 * Children become roots. A category with no draft text and no pending operation is removed and
 * `categoryMoves` records the destination; otherwise it stays as a `removed` recovery entry with
 * the server-recorded destination as the suggestion (10-21 flow). An unknown destination falls
 * back to the default category with a History entry (never a silent drop).
 *
 * @example mirrorServerDeletions(state, binding, serverById, deletions, ctx)
 */
function mirrorServerDeletions(
  state: OfflineWorkspace,
  binding: AccountBinding,
  serverById: Map<number, EditorCategory>,
  deletions: { sourceId: number; destinationId: number }[],
  context: CategoryContext,
): LocalCategory[] {
  const moved: LocalCategory[] = []
  const next = new Map(
    deletions.map((entry) => [entry.sourceId, entry.destinationId] as const),
  )
  const serverToLocal = serverToLocalMap(binding)
  for (const [localId, serverId] of Object.entries(binding.serverCategoryIds)) {
    if (serverById.has(serverId)) continue
    const local = state.categories.find((category) => category.id === localId)
    const chain = walkDeletionChain(serverId, next, serverById, serverToLocal)
    if (!local) {
      // Deleted on both sides: the intent is satisfied.
      if (chain.local)
        noteDeletedOnBothSides(state, binding, localId, chain.local)
      dropCategoryOperations(state, localId)
      dropBinding(binding, localId)
      continue
    }
    let destination = chain.local
    if (!destination) {
      destination = state.categories.find(
        (category) => category.isDefault && !category.removed,
      )?.id
      pushHistory(state, context, {
        kind: chain.cyclic
          ? 'server-delete-cycle'
          : 'server-delete-unknown-destination',
        categoryPath: pathOf(state, localId),
        field: 'delete',
        macValue: null,
        dashboardValue: null,
      })
    }
    if (!destination || destination === localId) continue
    for (const child of state.categories)
      if (child.parentId === localId) {
        child.parentId = null
        moved.push(child)
        rememberMovedUp(binding, child)
        const childBase = binding.base[child.id]
        if (childBase?.parentLocalId === localId) childBase.parentLocalId = null
      }
    const hasDraft = Boolean(
      state.drafts[localId]?.rows.some((row) => row.text.length > 0),
    )
    const hasPending =
      Object.values(state.categoryOutbox).some((entry) =>
        entryTouches(entry, localId),
      ) || Boolean(binding.declined[localId])
    dropCategoryOperations(state, localId)
    if (hasDraft || hasPending) {
      local.removed = true
      binding.deletionReceipts[localId] = destination
    } else {
      retireIntoCategory(state, localId, destination, context.nextId)
    }
    dropBinding(binding, localId)
  }
  return moved
}

/**
 * Remembers where the dashboard has the finished lines of a category that was deleted here and there.
 *
 * Older lines went where the dashboard's deletion sent them. A newer one goes with the deletion of this Mac, and is
 * asked about when the two sent it into different categories.
 *
 * @param destination - The category that took the lines on the dashboard.
 * @example noteDeletedOnBothSides(state, binding, workId, gardenId)
 */
function noteDeletedOnBothSides(
  state: OfflineWorkspace,
  binding: AccountBinding,
  localId: string,
  destination: string,
): void {
  const chosen = findDestination(state, binding, localId)
  if (chosen !== null && chosen !== destination)
    for (const [id, completion] of Object.entries(state.completions)) {
      const { remote } = completion
      // An earlier deletion can have brought the line there.
      if (remote && dashboardCategory(state, remote.categoryId) === localId)
        state.completions[id] = {
          ...completion,
          remote: { ...remote, categoryId: chosen },
        }
    }
  binding.deletionReceipts[localId] = destination
}

/**
 * Follows chained server deletions to a live, bound local category (EA11c visited-set + 1,000 hops).
 *
 * @returns The local destination, or `undefined` with `cyclic` set when the chain loops or is cut.
 * @example walkDeletionChain(7, next, serverById, serverToLocal)
 */
function walkDeletionChain(
  sourceServerId: number,
  next: Map<number, number>,
  serverById: Map<number, EditorCategory>,
  serverToLocal: Map<number, string>,
): { local?: string; cyclic: boolean } {
  const visited = new Set<number>([sourceServerId])
  let current = next.get(sourceServerId)
  for (let hop = 0; current !== undefined; hop++) {
    if (hop >= MAX_CHAIN_HOPS) return { cyclic: true }
    const local = serverById.has(current)
      ? serverToLocal.get(current)
      : undefined
    if (local) return { local, cyclic: false }
    if (visited.has(current)) return { cyclic: true }
    visited.add(current)
    current = next.get(current)
  }
  return { cyclic: false }
}

/**
 * Takes back the deletion of a category that has got another name or place elsewhere since (#364).
 *
 * Somebody wants to keep it then. What was written in it stays where the deletion had put it. Another color alone
 * is no reason. Neither is the top, when its main category is gone: nobody has chosen that place.
 *
 * @returns The categories that came back.
 * @example keepChangedElsewhere(state, binding, serverById, context)
 */
function keepChangedElsewhere(
  state: OfflineWorkspace,
  binding: AccountBinding,
  serverById: Map<number, EditorCategory>,
  context: CategoryContext,
): LocalCategory[] {
  const all: LocalCategory[] = []
  const serverToLocal = serverToLocalMap(binding)
  for (const [localId, serverId] of Object.entries(binding.serverCategoryIds)) {
    const server = serverById.get(serverId)
    const base = binding.base[localId]
    if (!server || !base || state.categories.some(({ id }) => id === localId))
      continue
    const parentLocalId =
      server.parentId === null
        ? null
        : (serverToLocal.get(server.parentId) ?? null)
    // Compared by the ids of the website, because a main category that came back just now has a new one here.
    const mainBefore = base.parentLocalId
      ? (binding.serverCategoryIds[base.parentLocalId] ?? null)
      : null
    const isMainGone =
      base.parentLocalId !== null && !serverById.has(mainBefore ?? -1)
    const isMoved =
      server.parentId !== mainBefore &&
      !(server.parentId === null && isMainGone)
    if (isSameName(server.name, base.name) && !isMoved) continue
    binding.base[localId] = {
      name: server.name,
      color: server.color,
      parentLocalId,
    }
    // They go back into it too. One of them can have been moved to the top by hand, so History names each that does.
    const subcategories = state.categories.filter(
      ({ id, parentId }) =>
        parentId === null &&
        serverById.get(binding.serverCategoryIds[id] ?? -1)?.parentId ===
          serverId,
    )
    const kept = keepOnDashboard(state, localId, context)
    all.push(kept)
    for (const { id, parentId } of subcategories)
      if (parentId === kept.id)
        pushHistory(state, context, {
          kind: 'reverted',
          categoryPath: pathOf(state, id),
          field: 'parentLocalId',
          macValue: null,
          dashboardValue: kept.id,
          reason: 'changed-elsewhere',
        })
    pushHistory(state, context, {
      kind: 'reverted',
      categoryPath: pathOf(state, kept.id),
      field: 'delete',
      macValue: null,
      dashboardValue: null,
      reason: 'changed-elsewhere',
    })
  }
  return all
}

/**
 * Three-way sync of each bound pair's fields (D4 merge table).
 *
 * Server-only change: apply it. Both changed and different: the server value wins locally and a
 * `conflict` row keeps the Mac's value (no clocks). Local-only change: untouched here, derived later.
 *
 * @example syncFields(state, binding, serverById)
 */
function syncFields(
  state: OfflineWorkspace,
  binding: AccountBinding,
  serverById: Map<number, EditorCategory>,
): void {
  const serverToLocal = serverToLocalMap(binding)
  for (const [localId, serverId] of Object.entries(binding.serverCategoryIds)) {
    const local = state.categories.find((category) => category.id === localId)
    const server = serverById.get(serverId)
    if (!server) continue
    const serverState = {
      name: server.name,
      color: server.color,
      parentLocalId:
        server.parentId === null
          ? null
          : (serverToLocal.get(server.parentId) ?? null),
    }
    if (!local) {
      // Deleted here, and the deletion waits. A new category asks by this name whether the old one is gone.
      binding.base[localId] = serverState
      continue
    }
    const base = (binding.base[localId] ??= { ...serverState })
    for (const field of CATEGORY_FIELDS) {
      const serverValue = baseFieldValue(serverState, field)
      // A default category's name and place never change locally; adopt the server's.
      if (local.isDefault && field !== 'color') {
        setFieldValue(local, field, serverValue)
        setBaseFieldValue(base, field, serverValue)
        continue
      }
      syncField(binding, local, base, field, serverValue)
    }
  }
}

/** One field of {@link syncFields}. */
function syncField(
  binding: AccountBinding,
  local: LocalCategory,
  base: AccountBinding['base'][string],
  field: CategoryField,
  serverValue: string | null,
): void {
  const localValue = fieldValue(local, field)
  const baseValue = baseFieldValue(base, field)
  const marker = getMarker(binding, local.id, field)
  if (marker && SUPPRESSING_KINDS.has(marker.kind)) {
    // C18: declined while both sides still hold the values it was recorded with. A marker that
    // outlived a revert (local back on the server value) stays as a row; it goes stale only when
    // the dashboard's value moved on.
    if (serverValue !== marker.serverValue)
      clearMarker(binding, local.id, field)
    else if (localValue === marker.localValue) return
  }
  if (localValue === serverValue) {
    setBaseFieldValue(base, field, serverValue)
    return
  }
  if (localValue === baseValue) {
    // Only the server changed: take its value.
    setFieldValue(local, field, serverValue)
    setBaseFieldValue(base, field, serverValue)
    return
  }
  if (serverValue === baseValue) return // only this Mac changed: derived below
  // Both changed: the dashboard value is already visible there, so it wins; the Mac's is kept as a row.
  setMarker(binding, local.id, field, {
    kind: 'conflict',
    localValue,
    serverValue,
  })
  setFieldValue(local, field, serverValue)
  setBaseFieldValue(base, field, serverValue)
}

/**
 * Brings each category to the top whose main category is gone. No list would show it inside that one.
 *
 * Its main category can be deleted here while that deletion waits, and it brings the subcategories there too. One that
 * was deleted elsewhere, and still has writing, also comes out of a main category that is none any more. It takes no
 * part in the rules of the merged set, so nobody is asked about it.
 *
 * @example bringToTop(state, binding)
 */
function bringToTop(state: OfflineWorkspace, binding: AccountBinding): void {
  for (const category of state.categories) {
    const main = state.categories.find(({ id }) => id === category.parentId)
    const isInPlace = main && (!category.removed || main.parentId === null)
    if (category.parentId === null || isInPlace) continue
    category.parentId = null
    if (!category.removed && !category.historical)
      askAboutNamesake(state, binding, category)
  }
}

/**
 * EA5: after every merge the shared validator runs over the whole set. A desired local value
 * that now collides with an applied server value is not applied locally: the category shows the
 * server (base) value and the desired value becomes a "Choose another name" row.
 *
 * @example validateMergedSet(state, binding)
 */
function validateMergedSet(
  state: OfflineWorkspace,
  binding: AccountBinding,
  context: CategoryContext,
): void {
  for (let pass = 0; pass < 8; pass++) {
    bringToTop(state, binding)
    const set = liveCategories(state)
    const problems = validateCategorySet(set)
    if (!problems.length) return
    let changed = false
    for (const problem of problems) {
      const target = set.find(({ id }) => id === problem.id)!
      // The Mac asks about one of the two already, so the other one keeps its name and place.
      const isAsked =
        problem.reason === 'name-taken-local' &&
        set.some(
          (category) =>
            isAskedAbout(binding, category) &&
            category.parentId === target.parentId &&
            isSameName(category.name, target.name),
        )
      if (isAsked) continue
      const culprit = pickCulprit(set, binding, problem)
      if (!culprit) {
        // The dashboard moved the main category of a new one into another one. It cannot stay on a third level,
        // where no list shows it (#384).
        if (
          problem.reason === 'invalid-parent' &&
          binding.serverCategoryIds[target.id] === undefined
        ) {
          pushHistory(state, context, {
            kind: 'reverted',
            categoryPath: target.name,
            field: 'parentLocalId',
            macValue: target.parentId,
            dashboardValue: null,
            reason: 'invalid-parent',
          })
          target.parentId = null
          rememberMovedUp(binding, target)
          askAboutNamesake(state, binding, target)
          changed = true
        }
        continue
      }
      const base = binding.base[culprit.id]!
      const field: CategoryField =
        problem.reason === 'name-taken-local' && culprit.name !== base.name
          ? 'name'
          : 'parentLocalId'
      const desired = fieldValue(culprit, field)
      // The Mac asks about the place of its new main category, so this move waits for the same answer.
      const isBehindQuestion =
        culprit.parentId !== null &&
        getMarker(binding, culprit.parentId, 'parentLocalId')?.kind ===
          'name-taken'
      const kind =
        problem.reason === 'name-taken-local'
          ? 'name-taken'
          : isBehindQuestion
            ? 'conflict'
            : 'invalid-parent'
      setMarker(binding, culprit.id, field, {
        kind,
        localValue: desired,
        serverValue: baseFieldValue(base, field),
      })
      if (kind === 'invalid-parent')
        pushHistory(state, context, {
          kind: 'reverted',
          categoryPath: culprit.name,
          field,
          macValue: desired,
          dashboardValue: baseFieldValue(base, field),
          reason: kind,
        })
      setFieldValue(culprit, field, baseFieldValue(base, field))
      changed = true
    }
    if (!changed) return
  }
}

/**
 * Lets the Mac ask for another name when a category came to a name or a place that another one has already.
 *
 * The question is about the one that the dashboard does not have yet. Without it, the two would become one.
 *
 * @example askAboutNamesake(state, binding, books)
 */
function askAboutNamesake(
  state: OfflineWorkspace,
  binding: AccountBinding,
  category: LocalCategory,
): void {
  for (const other of liveCategories(state)) {
    if (
      other.id === category.id ||
      other.parentId !== category.parentId ||
      !isSameName(other.name, category.name) ||
      isAskedAbout(binding, other)
    )
      continue
    const added = [category, other].find(
      ({ id }) => binding.serverCategoryIds[id] === undefined,
    )
    if (added)
      setMarker(binding, added.id, 'name', {
        kind: 'name-taken',
        localValue: added.name,
        serverValue: null,
      })
  }
}

/**
 * Remembers that nobody put a new category at the top, until the dashboard has it.
 *
 * Another one can get its name there later, when the connection breaks before the new one is sent.
 */
function rememberMovedUp(binding: AccountBinding, { id }: LocalCategory): void {
  if (binding.serverCategoryIds[id] !== undefined) return
  setMarker(binding, id, 'parentLocalId', {
    kind: 'invalid-parent',
    localValue: null,
    serverValue: null,
  })
}

/** Whether another category has the same name and place on this Mac. */
function hasNamesake(
  state: OfflineWorkspace,
  category: LocalCategory,
): boolean {
  return liveCategories(state).some(
    (other) =>
      other.id !== category.id &&
      other.parentId === category.parentId &&
      isSameName(other.name, category.name),
  )
}

/** Whether the Mac asks about the name of a category that the dashboard does not have yet. */
function isAskedAbout(binding: AccountBinding, { id }: LocalCategory): boolean {
  return (
    binding.serverCategoryIds[id] === undefined &&
    getMarker(binding, id, 'name') !== undefined
  )
}

/** Picks the bound category with an unsent local change that causes the violation. */
function pickCulprit(
  set: LocalCategory[],
  binding: AccountBinding,
  problem: { id: string; reason: string },
): LocalCategory | undefined {
  const target = set.find((category) => category.id === problem.id)
  if (!target) return undefined
  const group =
    problem.reason === 'name-taken-local'
      ? set.filter(
          (category) =>
            category.parentId === target.parentId &&
            normalizeCategoryName(category.name) ===
              normalizeCategoryName(target.name),
        )
      : [target, ...set.filter(({ id }) => id === target.parentId)]
  return group.find((category) => {
    const base = binding.base[category.id]
    if (!base || binding.serverCategoryIds[category.id] === undefined)
      return false
    // A child promoted by this Mac's own pending delete is not a local edit to revert.
    const promoted =
      category.parentId === null &&
      base.parentLocalId !== null &&
      !set.some((entry) => entry.id === base.parentLocalId)
    const parentEdited = category.parentId !== base.parentLocalId && !promoted
    return problem.reason === 'name-taken-local'
      ? category.name !== base.name || parentEdited
      : parentEdited
  })
}

/**
 * Replaces the queued category operations with the derived set, preserving the ids of unchanged ones.
 *
 * @example replaceQueuedOperations(state, derived, nextId)
 */
function replaceQueuedOperations(
  state: OfflineWorkspace,
  derived: CategoryOperation[],
  operationId: () => string,
): void {
  const binding = state.binding!
  const existing = Object.entries(state.categoryOutbox)
  const queuedBySignature = new Map(
    existing
      .filter(
        ([, entry]) => entry.state === 'queued' || entry.state === 'blocked',
      )
      .map(
        ([id, entry]) =>
          [operationSignature(entry.operation), [id, entry]] as const,
      ),
  )
  const next: Record<string, CategoryOutboxEntry> = {}
  for (const [id, entry] of existing) {
    if (entry.state === 'sent') next[id] = entry
    else if (entry.state === 'parked') {
      // A parked operation lives while its declined marker still holds (EA8).
      const marker = getMarker(
        binding,
        operationMarkerId(entry.operation),
        operationField(entry.operation),
      )
      if (marker?.kind === 'parked') next[id] = entry
    }
  }
  for (const operation of derived) {
    const reused = queuedBySignature.get(operationSignature(operation))
    if (reused) next[reused[0]] = reused[1]
    else {
      const id = operation.operationId || operationId()
      next[id] = {
        operation: { ...operation, operationId: id },
        state: 'queued',
        receiptQueries: 0,
        frozenRevisions: [],
      }
    }
  }
  state.categoryOutbox = next
}
