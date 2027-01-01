/**
 * Category outbox sending, freezing and receipt dispositions (#216 D4, C8, EA3-EA5, EA8, EA16, E3).
 *
 * The worker calls these inside disk transactions on a cloned workspace. The merge
 * ({@link mergeCategories}) is the only producer of operations; this module only moves an
 * existing operation through queued -> sent -> retired/declined/parked.
 *
 * @module categoryReceipts
 */
import type {
  CategoryField,
  CategoryOperation,
  CategoryWireOperation,
  SyncOutcome,
} from '@corelive/desktop-contract/category-sync'
import type {
  AccountBinding,
  CategoryOutboxEntry,
  OfflineCompletion,
  OfflineWorkspace,
} from '@corelive/desktop-contract/offline-workspace-v2'

import { isInRing, isSameName } from './categoryChanges'
import {
  baseFieldValue,
  createKey,
  dropBinding,
  dropCategoryOperations,
  retireIntoCategory,
  fieldValue,
  hasMovedUp,
  operationField,
  operationLocalIds,
  operationMarkerId,
  pathOf,
  pushHistory,
  serverToLocalMap,
  setBaseFieldValue,
  setFieldValue,
  setMarker,
  type CategoryContext,
} from './categoryState'
import { selectUploads } from './completionUpload'

type CategoryReceipt = Extract<SyncOutcome, { kind: 'category' }>

/** Unanswered receipt lookups after which an operation shows as "Waiting for the Dashboard" (EA4). */
export const UNCERTAIN_QUERY_LIMIT = 3

/**
 * Maps an operation's local ids to server ids through the binding (C11/C24).
 *
 * @param binding - The attached account's binding.
 * @param operation - Local operation.
 * @returns The wire payload, or null when an id it needs has no server id yet (dependency wait).
 * @example wireOperation(binding, op) // { operationId, type: 'rename', serverId: 3, ... }
 */
function wireOperation(
  binding: AccountBinding,
  operation: CategoryOperation,
): CategoryWireOperation | null {
  const server = (id: string | null): number | null | undefined =>
    id === null ? null : binding.serverCategoryIds[id]
  const own = server(operationMarkerId(operation))
  switch (operation.type) {
    case 'create': {
      const parentId = server(operation.parentLocalId)
      if (parentId === undefined) return null
      return {
        operationId: operation.operationId,
        type: 'create',
        name: operation.name,
        color: operation.color,
        parentId,
      }
    }
    case 'rename':
      return typeof own === 'number'
        ? {
            operationId: operation.operationId,
            type: 'rename',
            serverId: own,
            name: operation.name,
            expected: operation.expected,
          }
        : null
    case 'recolor':
      return typeof own === 'number'
        ? {
            operationId: operation.operationId,
            type: 'recolor',
            serverId: own,
            color: operation.color,
            expected: operation.expected,
          }
        : null
    case 'reparent': {
      const parentId = server(operation.parentLocalId)
      const expectedParentId = server(operation.expected.parentLocalId)
      if (
        typeof own !== 'number' ||
        parentId === undefined ||
        expectedParentId === undefined
      )
        return null
      return {
        operationId: operation.operationId,
        type: 'reparent',
        serverId: own,
        parentId,
        expected: { parentId: expectedParentId },
      }
    }
    case 'delete': {
      const destinationId = server(operation.destinationLocalId)
      if (typeof own !== 'number' || typeof destinationId !== 'number')
        return null
      const { expected } = operation
      const parentId = server(expected?.parentLocalId ?? null)
      // A category that came back has a new id here. The next merge says again what this Mac knew.
      if (parentId === undefined) return null
      return {
        operationId: operation.operationId,
        type: 'delete',
        serverId: own,
        destinationId,
        ...(expected && { expected: { name: expected.name, parentId } }),
      }
    }
    case 'renameSet': {
      const items = operation.items.map((item) => ({
        serverId: binding.serverCategoryIds[item.localId],
        name: item.name,
        expected: item.expected,
      }))
      if (items.some((item) => item.serverId === undefined)) return null
      return {
        operationId: operation.operationId,
        type: 'renameSet',
        items: items.map((item) => ({ ...item, serverId: item.serverId! })),
      }
    }
  }
}

/**
 * Lists category work the loop may act on: uncertain entries to recover, and the queued ones up to the first
 * that cannot go yet (D4 dependency rule). None overtakes another, because it can need its effect (#412).
 *
 * @param state - Workspace snapshot.
 * @param limit - Maximum sendable entries.
 * @returns Uncertain entries and the sendable queued entries, in their order.
 * @example const { uncertain, sendable } = categoryWork(state, 16)
 */
export function categoryWork(
  state: OfflineWorkspace,
  limit: number,
): { uncertain: CategoryOutboxEntry[]; sendable: CategoryOutboxEntry[] } {
  const entries = Object.values(state.categoryOutbox)
  const uncertain = entries.filter((entry) => entry.state === 'sent')
  const blockedIds = new Set(
    uncertain.flatMap((entry) => operationLocalIds(entry.operation)),
  )
  const binding = state.binding
  const sendable: CategoryOutboxEntry[] = []
  for (const entry of binding ? entries : []) {
    if (entry.state !== 'queued' || sendable.length === limit) continue
    // It needs the id of a new category, or the answer to an uncertain operation. The ones after it can need
    // its effect, so they wait with it (EA4, #412).
    if (
      !wireOperation(binding!, entry.operation) ||
      operationLocalIds(entry.operation).some((id) => blockedIds.has(id))
    )
      break
    sendable.push(entry)
  }
  return { uncertain, sendable }
}

/**
 * Freezes the mapped wire payload and marks the operations in flight in one transaction (EA3).
 * Called with candidates from {@link categoryWork}; every retry sends these stored bytes.
 *
 * @param state - Cloned workspace, mutated.
 * @param operationIds - Candidate operation ids.
 * @returns The ids now in flight.
 * @example const sent = freezeCategoryBatch(state, ids)
 */
export function freezeCategoryBatch(
  state: OfflineWorkspace,
  operationIds: string[],
): string[] {
  const binding = state.binding
  if (!binding) return []
  const frozen: string[] = []
  const blockedIds = new Set(
    Object.values(state.categoryOutbox)
      .filter((entry) => entry.state === 'sent')
      .flatMap((entry) => operationLocalIds(entry.operation)),
  )
  for (const id of operationIds) {
    const entry = state.categoryOutbox[id]
    if (entry?.state !== 'queued') continue
    const wire = wireOperation(binding, entry.operation)
    if (!wire) continue
    // The person has changed it again since the last merge. The next merge makes the right one (#412).
    if (isOutdated(state, entry.operation)) break
    // A dependent never shares a batch with what it waits on (D4).
    const ids = operationLocalIds(entry.operation)
    if (ids.some((localId) => blockedIds.has(localId))) continue
    entry.wire = wire
    entry.state = 'sent'
    entry.frozenRevisions = frozenRevisions(state, entry.operation)
    frozen.push(id)
  }
  return frozen
}

/** Whether a name, a color or a place in the queue is no longer the one that this Mac has. */
function isOutdated(
  state: OfflineWorkspace,
  operation: CategoryOperation,
): boolean {
  const isOther = (
    localId: string,
    field: CategoryField,
    value: string | null,
  ): boolean => {
    const category = state.categories.find(({ id }) => id === localId)
    return category !== undefined && fieldValue(category, field) !== value
  }
  switch (operation.type) {
    case 'rename':
      return isOther(operation.localId, 'name', operation.name)
    case 'recolor':
      return isOther(operation.localId, 'color', operation.color)
    case 'reparent':
      return isOther(
        operation.localId,
        'parentLocalId',
        operation.parentLocalId,
      )
    case 'renameSet':
      return operation.items.some(({ localId, name }) =>
        isOther(localId, 'name', name),
      )
    case 'create':
      return (
        !state.categories.some(({ id }) => id === operation.localId) ||
        isOther(operation.localId, 'name', operation.name) ||
        isOther(operation.localId, 'parentLocalId', operation.parentLocalId)
      )
    case 'delete':
      return false
  }
}

/** Local revision of each touched field at freeze time (EA5). */
function frozenRevisions(
  state: OfflineWorkspace,
  operation: CategoryOperation,
): CategoryOutboxEntry['frozenRevisions'] {
  const revisionOf = (
    localId: string,
    field: CategoryField,
  ): CategoryOutboxEntry['frozenRevisions'][number] => ({
    localId,
    field,
    revision:
      state.categories.find((category) => category.id === localId)
        ?.fieldRevisions[field] ?? 0,
  })
  switch (operation.type) {
    case 'rename':
      return [revisionOf(operation.localId, 'name')]
    case 'recolor':
      return [revisionOf(operation.localId, 'color')]
    case 'reparent':
      return [revisionOf(operation.localId, 'parentLocalId')]
    case 'renameSet':
      return operation.items.map((item) => revisionOf(item.localId, 'name'))
    case 'delete':
      return [{ localId: operation.localId, field: 'delete', revision: 0 }]
    case 'create':
      return []
  }
}

/**
 * Records that a receipt lookup found nothing for uncertain operations (EA4).
 *
 * @example noteReceiptQuery(state, ['op-1'])
 */
export function noteReceiptQuery(
  state: OfflineWorkspace,
  operationIds: string[],
): void {
  for (const id of operationIds) {
    const entry = state.categoryOutbox[id]
    if (entry?.state === 'sent') entry.receiptQueries++
  }
}

/**
 * Parks operations a non-401 4xx rejected on their own (E3, `CATEGORY_SYNC_REJECTED`).
 * They stay in the outbox with a `parked` marker so the merge never regenerates them (EA8).
 *
 * @example parkOperations(state, ['op-1'])
 */
export function parkOperations(
  state: OfflineWorkspace,
  operationIds: string[],
): void {
  const binding = state.binding
  if (!binding) return
  for (const id of operationIds) {
    const entry = state.categoryOutbox[id]
    if (!entry || entry.state !== 'sent') continue
    entry.state = 'parked'
    const localId = operationMarkerId(entry.operation)
    const field = operationField(entry.operation)
    setMarker(binding, localId, field, {
      kind: 'parked',
      localValue: markerLocalValue(state, entry.operation),
      serverValue: markerServerValue(binding, entry.operation),
    })
  }
}

/** The local value a marker records for an operation (what the merge compares later). */
function markerLocalValue(
  state: OfflineWorkspace,
  operation: CategoryOperation,
): string | null {
  switch (operation.type) {
    case 'create': {
      const category = state.categories.find(
        (entry) => entry.id === operation.localId,
      )
      return category ? createKey(category) : null
    }
    case 'rename':
      return operation.name
    case 'recolor':
      return operation.color
    case 'reparent':
      return operation.parentLocalId
    case 'delete':
      return operation.destinationLocalId
    case 'renameSet':
      return operation.items[0]!.name
  }
}

/** The server (base) value a marker records for an operation. */
function markerServerValue(
  binding: AccountBinding,
  operation: CategoryOperation,
): string | null {
  switch (operation.type) {
    case 'create':
    case 'delete':
      return null
    case 'rename':
    case 'renameSet':
      return binding.base[operationMarkerId(operation)]?.name ?? null
    case 'recolor':
      return binding.base[operation.localId]?.color ?? null
    case 'reparent':
      return binding.base[operation.localId]?.parentLocalId ?? null
  }
}

/**
 * Applies category receipts by `operationId` only (EA16); a receipt for an operation the outbox
 * no longer holds is ignored. Writes `lastSyncedAt` in the same transaction once nothing
 * sendable is left (C22).
 *
 * Dispositions (C8, EA5, EA8): every outcome retires its operation; a refusal records a declined
 * marker, reverts the local field only when its revision is unchanged since freeze, and adds a
 * Sync details row or History item.
 *
 * @param state - Cloned workspace, mutated.
 * @param receipts - Category receipts from `syncApply` or `syncReceipts`.
 * @param context - Clock and ids.
 * @example applyCategoryReceipts(state, response.receipts.filter(isCategory), ctx)
 */
export function applyCategoryReceipts(
  state: OfflineWorkspace,
  receipts: CategoryReceipt[],
  context: CategoryContext,
): void {
  const binding = state.binding
  if (!binding) return
  for (const receipt of receipts) {
    const entry = state.categoryOutbox[receipt.operationId]
    if (!entry) continue
    applyReceipt(state, binding, entry, receipt, context)
    delete state.categoryOutbox[receipt.operationId]
  }
  if (!hasSendableWork(state, context.archivedUnsent))
    binding.lastSyncedAt = context.now
}

/**
 * Whether any completion or category operation could still be sent (C22).
 *
 * Completion work is derived: an uncertain entry, or a hot or archived completion that needs
 * an upload and whose category already has a dashboard id.
 * @param state - The workspace.
 * @param archivedUnsent - Archived never-uploaded keeps, when loaded.
 * @example if (!hasSendableWork(state)) binding.lastSyncedAt = now
 */
export function hasSendableWork(
  state: OfflineWorkspace,
  archivedUnsent: ReadonlyMap<string, OfflineCompletion> = new Map(),
): boolean {
  const binding = state.binding
  if (!binding) return false
  if (categoryWork(state, 1).sendable.length) return true
  if (Object.values(state.categoryOutbox).some((e) => e.state === 'sent'))
    return true
  return (
    Object.values(state.outbox).some((entry) => entry.state === 'sent') ||
    selectUploads(state, archivedUnsent, 1).length > 0
  )
}

/** The fields' local revision when the operation was frozen, or undefined when not recorded. */
function frozenRevision(
  entry: CategoryOutboxEntry,
  localId: string,
  field: string,
): number | undefined {
  return entry.frozenRevisions.find(
    (item) => item.localId === localId && item.field === field,
  )?.revision
}

/** True when the field is unchanged locally since freeze, so a receipt may overwrite it (EA5). */
function mayRevert(
  state: OfflineWorkspace,
  entry: CategoryOutboxEntry,
  localId: string,
  field: CategoryField,
): boolean {
  const category = state.categories.find((item) => item.id === localId)
  if (!category) return false
  const frozen = frozenRevision(entry, localId, field)
  return frozen === undefined || category.fieldRevisions[field] === frozen
}

/** One receipt's disposition. */
function applyReceipt(
  state: OfflineWorkspace,
  binding: AccountBinding,
  entry: CategoryOutboxEntry,
  receipt: CategoryReceipt,
  context: CategoryContext,
): void {
  const operation = entry.operation
  const localId = operationMarkerId(operation)
  const field = operationField(operation)
  const fieldKey: CategoryField | null =
    field === 'name' || field === 'color' || field === 'parentLocalId'
      ? field
      : null
  switch (receipt.result) {
    case 'applied':
      applyApplied(state, binding, operation, receipt.serverId)
      return
    case 'adopted':
      applyAdopted(state, binding, operation, receipt, context)
      return
    case 'conflict':
      applyConflict(state, binding, entry, receipt, localId, fieldKey)
      return
    case 'name-taken':
      applyNameTaken(state, binding, operation, localId)
      return
    case 'invalid-parent':
    case 'forbidden': {
      // Its new main category is one here, and could not become one there. The next merge decides with the new list.
      if (
        receipt.result === 'invalid-parent' &&
        operation.type === 'reparent' &&
        operation.parentLocalId !== null &&
        binding.base[operation.parentLocalId]?.parentLocalId &&
        state.categories.some(
          ({ id, parentId }) =>
            id === operation.parentLocalId && parentId === null,
        )
      )
        return
      revertRefused(
        state,
        binding,
        entry,
        localId,
        fieldKey,
        receipt.result,
        context,
      )
      return
    }
    case 'digest-mismatch': {
      setMarker(binding, localId, field, {
        kind: 'digest-mismatch',
        localValue: markerLocalValue(state, operation),
        serverValue: markerServerValue(binding, operation),
      })
      return
    }
    case 'delete-blocked': {
      setMarker(binding, localId, 'delete', {
        kind: 'delete-blocked',
        localValue: markerLocalValue(state, operation),
        serverValue: receipt.childName,
      })
      return
    }
  }
}

/**
 * `adopted`: the server already has an equivalent category, so bind the local create to it, or
 * retire it into the local category that is bound to it already. One that was deleted here has no
 * note any more, so the new category never goes into it.
 *
 * @example applyAdopted(state, binding, operation, receipt, context)
 */
function applyAdopted(
  state: OfflineWorkspace,
  binding: AccountBinding,
  operation: CategoryOperation,
  receipt: Extract<CategoryReceipt, { result: 'adopted' }>,
  context: CategoryContext,
): void {
  if (operation.type !== 'create') return
  const reverse = serverToLocalMap(binding)
  const holder = reverse.get(receipt.serverId)
  // Whether a category has that name and place here now. It can have got them on the dashboard just now, and this one
  // can have another name by now, or be gone.
  const isSame = (localId: string): boolean => {
    const category = state.categories.find(({ id }) => id === localId)
    return (
      category?.parentId === operation.parentLocalId &&
      isSameName(category.name, operation.name)
    )
  }
  if (holder && !state.categories.some(({ id }) => id === holder)) {
    // The dashboard still has the category that was deleted here, and took the new one for it. When its deletion
    // can go first, a later merge sends the new one again, as one of its own.
    // When another Mac has just given that one this name or place, the next merge takes the deletion back instead.
    const pair = { oldId: holder, newId: operation.localId }
    if (
      isChangedElsewhere(binding, holder, receipt.current) ||
      !isSame(operation.localId) ||
      !isInRing(state, binding, pair)
    )
      return
    // Neither could go first, so the new one goes on in the place of the old one. What waits for it is asked again.
    dropCategoryOperations(state, holder)
    dropCategoryOperations(state, operation.localId)
    for (const base of Object.values(binding.base))
      if (base.parentLocalId === holder) base.parentLocalId = operation.localId
    dropBinding(binding, holder)
    binding.deletionReceipts[holder] = operation.localId
  } else {
    const isDuplicate = holder !== undefined && holder !== operation.localId
    const isOneOfItsOwn =
      !isSame(operation.localId) || hasMovedUp(binding, operation.localId)
    if (isDuplicate || isOneOfItsOwn) {
      dropCategoryOperations(state, operation.localId)
      if (isDuplicate && !isOneOfItsOwn && isSame(holder))
        retireIntoCategory(state, operation.localId, holder, context.nextId)
      // Else a later merge sends it again, or asks.
      return
    }
  }
  binding.serverCategoryIds[operation.localId] = receipt.serverId
  binding.base[operation.localId] = {
    name: receipt.current.name,
    color: receipt.current.color,
    parentLocalId:
      receipt.current.parentId === null
        ? null
        : (reverse.get(receipt.current.parentId) ?? null),
  }
}

/**
 * Whether somebody has given a category another name or place since this Mac read the list.
 *
 * The deletion of its main category brings it to the top as well, and that is no choice of theirs.
 *
 * @example isChangedElsewhere(binding, booksId, receipt.current) // => true after another Mac has moved it
 */
function isChangedElsewhere(
  binding: AccountBinding,
  localId: string,
  current: { name: string; parentId: number | null },
): boolean {
  const base = binding.base[localId]
  if (!base) return false
  const mainBefore =
    base.parentLocalId === null
      ? null
      : binding.serverCategoryIds[base.parentLocalId]
  const isMainGone = mainBefore === undefined && current.parentId === null
  return (
    !isSameName(base.name, current.name) ||
    (current.parentId !== mainBefore && !isMainGone)
  )
}

/**
 * `conflict`: advance the merge base to the server value and, when the field is unchanged since
 * freeze, adopt the server value locally with a `conflict` marker (EA5).
 *
 * @example applyConflict(state, binding, entry, receipt, 'local-a', 'name')
 */
function applyConflict(
  state: OfflineWorkspace,
  binding: AccountBinding,
  entry: CategoryOutboxEntry,
  receipt: Extract<CategoryReceipt, { result: 'conflict' }>,
  localId: string,
  fieldKey: CategoryField | null,
): void {
  // Which item lost is unknown for a renameSet; the next merge re-reads each from the refreshed list.
  if (entry.operation.type === 'renameSet' || !fieldKey) return
  const current = receipt.current
  const reverse = serverToLocalMap(binding)
  const serverValue =
    'name' in current
      ? current.name
      : 'color' in current
        ? current.color
        : current.parentId === null
          ? null
          : (reverse.get(current.parentId) ?? null)
  const category = state.categories.find((item) => item.id === localId)
  const base = binding.base[localId]
  // One that was deleted here meanwhile keeps what this Mac knew. So the merge sees that somebody changed it (#364).
  if (base && category) setBaseFieldValue(base, fieldKey, serverValue)
  // Somebody else made the same change already, so there is nothing to ask. A parent that this Mac does not know
  // yet is another one.
  const isKnown =
    !('parentId' in current) ||
    current.parentId === null ||
    reverse.has(current.parentId)
  if (isKnown && serverValue === markerLocalValue(state, entry.operation))
    return
  if (category && mayRevert(state, entry, localId, fieldKey)) {
    setMarker(binding, localId, fieldKey, {
      kind: 'conflict',
      localValue: markerLocalValue(state, entry.operation),
      serverValue,
    })
    setFieldValue(category, fieldKey, serverValue)
  }
}

/**
 * `name-taken`: the local value is kept and the server keeps the old one (C8, EA5); every
 * affected category gets a `name-taken` marker.
 *
 * @example applyNameTaken(state, binding, operation, 'local-a')
 */
function applyNameTaken(
  state: OfflineWorkspace,
  binding: AccountBinding,
  operation: CategoryOperation,
  localId: string,
): void {
  const items =
    operation.type === 'renameSet'
      ? operation.items.map((item) => item.localId)
      : [localId]
  const keyField: 'name' | 'parentLocalId' =
    operation.type === 'reparent' ? 'parentLocalId' : 'name'
  for (const id of items) {
    const category = state.categories.find((item) => item.id === id)
    if (!category) continue
    const base = binding.base[id]
    setMarker(binding, id, keyField, {
      kind: 'name-taken',
      localValue: fieldValue(category, keyField),
      serverValue: base ? baseFieldValue(base, keyField) : null,
    })
  }
}

/** `applied`: update ids and the merge base to what was sent. */
function applyApplied(
  state: OfflineWorkspace,
  binding: AccountBinding,
  operation: CategoryOperation,
  serverId: number,
): void {
  switch (operation.type) {
    case 'create': {
      binding.serverCategoryIds[operation.localId] = serverId
      binding.base[operation.localId] = {
        name: operation.name,
        color: operation.color,
        parentLocalId: operation.parentLocalId,
      }
      return
    }
    case 'rename': {
      const base = binding.base[operation.localId]
      if (base) base.name = operation.name
      return
    }
    case 'recolor': {
      const base = binding.base[operation.localId]
      if (base) base.color = operation.color
      return
    }
    case 'reparent': {
      const base = binding.base[operation.localId]
      if (base) base.parentLocalId = operation.parentLocalId
      return
    }
    case 'renameSet': {
      for (const item of operation.items) {
        const base = binding.base[item.localId]
        if (base) base.name = item.name
      }
      return
    }
    case 'delete': {
      // The server promoted the children to roots with the delete. Its move of the records is not
      // predicted here: the next completion pass relocates them and the Dashboard accepts a move it
      // already made (completionSync mutateSyncIdentity), so another device's choice is never masked.
      for (const base of Object.values(binding.base))
        if (base.parentLocalId === operation.localId) base.parentLocalId = null
      dropBinding(binding, operation.localId)
      // Older finished lines went there with it. The category in between, where the person sent them first, can come
      // back later.
      binding.deletionReceipts[operation.localId] = operation.destinationLocalId
      return
    }
  }
}

/** `invalid-parent` / `forbidden`: revert to the Dashboard's value if unchanged since freeze (EA5). */
function revertRefused(
  state: OfflineWorkspace,
  binding: AccountBinding,
  entry: CategoryOutboxEntry,
  localId: string,
  fieldKey: CategoryField | null,
  kind: 'invalid-parent' | 'forbidden',
  context: CategoryContext,
): void {
  const operation = entry.operation
  const category = state.categories.find((item) => item.id === localId)
  const base = binding.base[localId]
  if (fieldKey && category && base) {
    const macValue = fieldValue(category, fieldKey)
    const serverValue = baseFieldValue(base, fieldKey)
    if (mayRevert(state, entry, localId, fieldKey)) {
      setMarker(binding, localId, fieldKey, {
        kind,
        localValue: macValue,
        serverValue,
      })
      setFieldValue(category, fieldKey, serverValue)
      pushHistory(state, context, {
        kind: 'reverted',
        categoryPath: pathOf(state, localId),
        field: fieldKey,
        macValue,
        dashboardValue: serverValue,
        reason: kind,
      })
    }
    return
  }
  // create/delete refusals stay declined so the merge does not retry them (C18).
  setMarker(binding, localId, operationField(operation), {
    kind,
    localValue: markerLocalValue(state, operation),
    serverValue: markerServerValue(binding, operation),
  })
  pushHistory(state, context, {
    kind: 'reverted',
    categoryPath: pathOf(state, localId),
    field: operationField(operation),
    macValue: null,
    dashboardValue: null,
    reason: kind,
  })
}
