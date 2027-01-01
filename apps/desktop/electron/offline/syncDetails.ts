/**
 * Sync details data model and the reducers of its actions (#216).
 *
 * This module builds the rows of the page from the declined markers and
 * uncertain operations, and turns an action into the resulting change. Every action only edits
 * local state (or clears a marker); the category merge then derives the operation with the current base
 * as `expected`. **Try again** on a parked operation puts the same one back into the queue.
 *
 * @module syncDetails
 */
import type {
  SyncDetailAction,
  SyncDetailRow,
  SyncDetailRowType,
} from '@corelive/desktop-contract/category-sync'
import {
  normalizeCategoryName,
  validateCategoryAction,
} from '@corelive/desktop-contract/category-validator'
import type {
  OfflineWorkspace,
  SyncHistoryItem,
} from '@corelive/desktop-contract/offline-workspace-v2'

import { UNCERTAIN_QUERY_LIMIT } from './categoryReceipts'
import {
  baseFieldValue,
  clearMarker,
  displayValue,
  pathOf,
  pushHistory,
  keepOnDashboard,
  setFieldValue,
  type CategoryContext,
  type DeclinedMarker,
} from './categoryState'
import { WorkspaceCommandError } from './WorkspaceCommandError'

/** The kinds of a declined change that get a row under "Needs a look". */
const ROW_KINDS = new Set<string>([
  'conflict',
  'name-taken',
  'digest-mismatch',
  'delete-blocked',
  'parked',
])

/** Everything the Sync details page renders (rows, History, migration summary, v1 backups). */
export interface SyncDetailsView {
  rows: SyncDetailRow[]
  history: SyncHistoryItem[]
  migrationSummary: NonNullable<OfflineWorkspace['migration']['summary']> | null
  preservedBackups: { fileName: string; accountId: string | null }[]
  dashboardOnlyCount: number
  /** Recovery copies not yet restored, whatever created them; drives "Open recovery copies". */
  recoveryCopyCount: number
}

/**
 * Counts the recovery copies that are still waiting to be restored.
 *
 * The migration summary only counts the copies the v1 to v2 migration itself created, so
 * copies carried over from v1 or added later by an older build need this live count.
 * Called by {@link buildSyncDetails} and by the worker's workspace view.
 *
 * @param state - Workspace snapshot.
 * @returns How many recovery copies have no `restoredTo` destination yet (0 when none).
 * @example openRecoveryCopyCount(state) // => 2 for three copies, one of them restored
 */
export function openRecoveryCopyCount(state: OfflineWorkspace): number {
  return state.recoveryCopies.filter((copy) => copy.restoredTo === undefined)
    .length
}

/** Actions each row type offers. A new category has no name on the dashboard that could stay. */
function actionsFor(
  { kind, serverValue }: DeclinedMarker,
  field: string,
): SyncDetailAction[] {
  switch (kind) {
    case 'conflict':
      return ['use-mac-value', 'keep-dashboard-value']
    case 'name-taken':
      if (field !== 'name') return ['keep-dashboard-value', 'try-again']
      return serverValue === null
        ? ['choose-another-name']
        : ['choose-another-name', 'keep-dashboard-value']
    case 'delete-blocked':
      return ['choose-another-name', 'keep-dashboard-value']
    case 'digest-mismatch':
    case 'parked':
      return ['try-again']
    default:
      return []
  }
}

/**
 * Builds the Sync details page data from the workspace.
 *
 * @param state - Workspace snapshot.
 * @returns "Needs a look" rows, latest History, the migration summary, preserved v1 backups and the
 * count of recovery copies still waiting to be restored.
 * @example const details = buildSyncDetails(state)
 */
export function buildSyncDetails(state: OfflineWorkspace): SyncDetailsView {
  const rows: SyncDetailRow[] = []
  const binding = state.binding
  if (binding) {
    for (const [localId, fields] of Object.entries(binding.declined))
      for (const [field, marker] of Object.entries(fields)) {
        if (!ROW_KINDS.has(marker.kind)) continue
        const type = marker.kind as SyncDetailRowType
        rows.push({
          id: `${localId}:${field}`,
          type,
          categoryPath: pathOf(state, localId),
          field,
          macValue:
            marker.kind === 'delete-blocked'
              ? null
              : displayValue(state, field, marker.localValue),
          dashboardValue:
            marker.kind === 'delete-blocked'
              ? null
              : displayValue(state, field, marker.serverValue),
          ...(marker.kind === 'delete-blocked' && marker.serverValue
            ? { childName: marker.serverValue }
            : {}),
          actions: actionsFor(marker, field),
        })
      }
    // Three unanswered receipt lookups surface as a waiting row; what comes after it in the queue waits.
    for (const entry of Object.values(state.categoryOutbox))
      if (
        entry.state === 'sent' &&
        entry.receiptQueries >= UNCERTAIN_QUERY_LIMIT
      ) {
        const localId =
          entry.operation.type === 'renameSet'
            ? entry.operation.items[0]!.localId
            : entry.operation.localId
        rows.push({
          id: `${entry.operation.operationId}:waiting`,
          type: 'waiting-confirm',
          categoryPath: pathOf(state, localId),
          field: entry.operation.type,
          macValue: null,
          dashboardValue: null,
          actions: [],
        })
      }
  }
  const receipts = Object.values(state.migration.receipts)
  return {
    rows,
    history: state.syncHistory,
    migrationSummary: state.migration.summary,
    preservedBackups: receipts
      .filter((receipt) => receipt.outcome === 'backup-preserved')
      .map((receipt) => ({
        fileName: receipt.fileName,
        accountId: receipt.accountId,
      })),
    dashboardOnlyCount: Object.keys(state.migration.dashboardOnly).length,
    recoveryCopyCount: openRecoveryCopyCount(state),
  }
}

/** Number of "Needs a look" rows, for the Account link. */
export function needsALookCount(state: OfflineWorkspace): number {
  return buildSyncDetails(state).rows.length
}

/**
 * Applies an action to its row (the `syncDetailAction` command reducer).
 *
 * - `use-mac-value` (conflict): restores the Mac's value as a new local edit; the merge derives
 *   the operation with `expected` = the current dashboard value.
 * - `keep-dashboard-value`: takes the Dashboard's value here and queues nothing. After a blocked delete
 *   the category comes back here.
 * - `choose-another-name`: renames locally through the shared validator and retries.
 *   For a blocked delete it renames the blocking child so the delete can retry.
 * - `try-again`: a parked operation goes back into the queue. For the others the merge derives a new one.
 *
 * @param state - Cloned workspace, mutated.
 * @param command - Row id, action and optional new name.
 * @param context - Clock and ids.
 * @throws {@link WorkspaceCommandError} `record-unavailable` for a row that no longer exists,
 *   or a local refusal reason for an invalid new name.
 * @example applySyncDetailAction(state, { rowId, action: 'try-again' }, ctx)
 */
export function applySyncDetailAction(
  state: OfflineWorkspace,
  command: { rowId: string; action: SyncDetailAction; name?: string },
  context: CategoryContext,
): void {
  const binding = state.binding
  const [localId, field] = command.rowId.split(':')
  const marker = binding?.declined[localId ?? '']?.[field ?? '']
  if (!binding || !localId || !field || !marker || !ROW_KINDS.has(marker.kind))
    throw new WorkspaceCommandError('record-unavailable')
  // Only an action the page offers for this row may run; a stale or malformed command is refused.
  const offered = actionsFor(marker, field)
  if (!offered.includes(command.action))
    throw new WorkspaceCommandError('record-unavailable')
  const category = state.categories.find((item) => item.id === localId)
  const resolved = (
    macValue: string | null,
    dashboardValue: string | null,
  ): void =>
    pushHistory(state, context, {
      kind: 'resolved',
      categoryPath: pathOf(state, localId),
      field,
      macValue,
      dashboardValue,
    })
  const syncField =
    field === 'name' || field === 'color' || field === 'parentLocalId'
      ? field
      : null

  switch (command.action) {
    case 'use-mac-value': {
      if (!category || !syncField)
        throw new WorkspaceCommandError('record-unavailable')
      if (syncField === 'parentLocalId')
        assertCanStandIn(state, localId, marker.localValue)
      setFieldValue(category, syncField, marker.localValue)
      category.fieldRevisions[syncField]++
      clearMarker(binding, localId, field)
      resolved(marker.localValue, marker.serverValue)
      return
    }
    case 'keep-dashboard-value': {
      if (marker.kind === 'delete-blocked') {
        keepOnDashboard(state, localId, context)
        resolved(null, null)
        return
      }
      if (category && syncField && binding.base[localId]) {
        setFieldValue(
          category,
          syncField,
          baseFieldValue(binding.base[localId], syncField),
        )
        category.fieldRevisions[syncField]++
      }
      clearMarker(binding, localId, field)
      resolved(marker.localValue, marker.serverValue)
      return
    }
    case 'choose-another-name': {
      const target =
        marker.kind === 'delete-blocked'
          ? blockingChild(state, localId, marker.serverValue)
          : category
      if (!target || command.name === undefined)
        throw new WorkspaceCommandError('record-unavailable')
      const verdict = validateCategoryAction(state.categories, {
        type: 'rename',
        id: target.id,
        name: command.name,
      })
      if (!verdict.ok) throw new WorkspaceCommandError(verdict.reason)
      target.name = verdict.name ?? command.name
      target.fieldRevisions.name++
      clearMarker(binding, target.id, 'name')
      clearMarker(binding, localId, field)
      resolved(marker.localValue, marker.serverValue)
      return
    }
    case 'try-again': {
      if (marker.kind === 'parked') {
        for (const entry of Object.values(state.categoryOutbox))
          if (
            entry.state === 'parked' &&
            (entry.operation.type === 'renameSet'
              ? entry.operation.items[0]!.localId
              : entry.operation.localId) === localId
          )
            entry.state = 'queued'
      }
      clearMarker(binding, localId, field)
      return
    }
  }
}

/**
 * Checks that a category can go to the place that the person wanted for it.
 *
 * Its new main category can be a subcategory by now, and no list shows what stands in one.
 *
 * @throws {@link WorkspaceCommandError} the reason why it cannot go there.
 * @example assertCanStandIn(state, booksId, workId)
 */
function assertCanStandIn(
  state: OfflineWorkspace,
  localId: string,
  parentId: string | null,
): void {
  const verdict = validateCategoryAction(state.categories, {
    type: 'reparent',
    id: localId,
    parentId,
  })
  if (!verdict.ok) throw new WorkspaceCommandError(verdict.reason)
}

/** The bound child whose name blocked the delete. */
function blockingChild(
  state: OfflineWorkspace,
  deletedLocalId: string,
  childName: string | null,
) {
  const binding = state.binding
  if (!binding || childName === null) return undefined
  return state.categories.find(
    (category) =>
      binding.base[category.id]?.parentLocalId === deletedLocalId &&
      normalizeCategoryName(category.name) === normalizeCategoryName(childName),
  )
}
