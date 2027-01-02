import { randomUUID } from 'node:crypto'
import { parentPort, workerData } from 'node:worker_threads'

import { CompletionRangeSchema } from '@corelive/desktop-contract/completion-history'
import {
  FinishedDayQuerySchema,
  FinishedYearQuerySchema,
  HISTORY_LIMIT,
  type OfflineRecoveryPreview,
} from '@corelive/desktop-contract/offline-editor-api'
import {
  DEVICE_ARCHIVE_FILE_NAME,
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  type OfflineCompletion,
  type OfflineWorkspace,
  validateWorkspaceChange,
  WorkspaceArchiveSchema,
  type WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { z } from 'zod'

import { deviceCompletionHistory } from '../mcp/historyDevice'

import { AtomicWorkspaceFile, WorkspaceFileError } from './AtomicWorkspaceFile'
import {
  buildOperation,
  outboxByCompletion,
  uploadKind,
} from './completionUpload'
import { draftTextPage } from './draftTextPage'
import { finishedDay, finishedYear } from './finishedLines'
import { mendReferences } from './mendReferences'
import { separateRows } from './separateRows'
import { openRecoveryCopyCount } from './syncDetails'
import {
  workspaceView,
  type WorkspaceView,
  type WorkspaceWorkerRequest,
  type WorkspaceWorkerActivity,
  type WorkspaceWorkerCalls,
} from './workspace-worker-protocol'
import { checkpointIdentities } from './workspaceCounts'
import {
  effectiveCategory,
  WorkspaceCommandError,
  WorkspaceService,
} from './WorkspaceService'

const options = z
  .object({ directory: z.string(), ownerId: z.literal(DEVICE_OWNER_ID) })
  .parse(workerData as unknown)
/** Gives main evidence of actual storage progress while an operation owns the file queue.
 * @example progress()
 */
function progress(): void {
  parentPort?.postMessage({
    activity: 'storage-progress',
  } satisfies WorkspaceWorkerActivity)
}

const file = new AtomicWorkspaceFile({
  directory: options.directory,
  ownerId: options.ownerId,
  onOperationStart: progress,
  onStage: progress,
  fileName: DEVICE_WORKSPACE_FILE_NAME,
  parse: (value) => {
    const state = OfflineWorkspaceSchema.parse(value)
    // The worker accepts only the device workspace.
    if (state.ownerId !== DEVICE_OWNER_ID)
      throw new WorkspaceFileError('invalid')
    return separateRows(state)
  },
  // Commands change a few entries; only those are re-validated (#216 perf gate).
  validateChange: validateWorkspaceChange,
})
const archive = new AtomicWorkspaceFile({
  directory: options.directory,
  ownerId: options.ownerId,
  onOperationStart: progress,
  onStage: progress,
  fileName: DEVICE_ARCHIVE_FILE_NAME,
  parse: WorkspaceArchiveSchema.parse,
})
const service = new WorkspaceService(file, Date.now, randomUUID, archive)
/** Quiet period before the archive roll, so it never lands inside a keep. */
const ARCHIVE_IDLE_MS = 1500
let archivedDay: string | null = null
let archiveTimer: ReturnType<typeof setTimeout> | undefined

/**
 * Schedules one archive roll per local day (and one at startup), after a quiet period.
 * `force` adds a roll when an upload drain moved many records back out of the archive.
 * Failures only delay the roll: the workspace keeps every record until it is archived.
 *
 * @example scheduleArchive()
 */
function scheduleArchive(force = false): void {
  const day = new Date().toDateString()
  if ((archivedDay === day && !force) || archiveTimer) return
  archiveTimer = setTimeout(() => {
    archiveTimer = undefined
    service.archiveSettled().then(
      () => {
        archivedDay = day
      },
      () => undefined,
    )
  }, ARCHIVE_IDLE_MS)
  archiveTimer.unref()
}
/**
 * Projects a workspace for the renderer, counting never-uploaded archived keeps as waiting.
 *
 * @param state - A committed workspace.
 * @returns The bounded view.
 * @example return view(await service.clearDue())
 */
function view(state: OfflineWorkspace): WorkspaceView {
  return workspaceView(state, service.archivedPendingCount())
}

/** Drops leftovers of older builds, clears finished lines whose time has come, then adds today's daily lines.
 * Runs at open and at least once a minute, so work that the disk refused is done later.
 * @example const opened = await finishDueWork()
 */
async function finishDueWork(): Promise<WorkspaceView> {
  // Files written before uploads were derived may hold never-sent entries (#216).
  await service.dropDerivableEntries()
  await service.clearDue()
  return view(await service.addDailyLines())
}

/** Opens the workspace. Notes that can be read are shown even when the disk takes no change right now.
 * @throws The storage error when the notes cannot be read either; the editor then offers its recovery page.
 * @example const opened = await openWorkspace()
 */
async function openWorkspace(): Promise<WorkspaceView> {
  try {
    await service.mendFile()
    return await finishDueWork()
  } catch {
    // Without an open note this throws too. Then the recovery page with "Retry" comes, and nothing is written over.
    return view(await file.read())
  }
}

const pageSchema = z.object({
  offset: z.number().int().nonnegative(),
  limit: z.number().int().min(1).max(HISTORY_LIMIT),
})

const undoPageSchema = pageSchema.extend({
  search: z.string().max(255).optional(),
})

/** Narrows {@link WorkspaceWorkerRequest} to the requests of the given types. */
type RequestOf<Type extends WorkspaceWorkerRequest['type']> = Extract<
  WorkspaceWorkerRequest,
  { type: Type }
>

type CategorySyncType =
  | 'forgetAccount'
  | 'reconcile'
  | 'categoryPending'
  | 'markCategorySent'
  | 'categoryReceipts'
  | 'noteCategoryQuery'
  | 'parkCategory'
type ReadType =
  | 'draft'
  | 'draftNow'
  | 'draftPage'
  | 'pendingTotal'
  | 'syncDetails'
  | 'binding'
  | 'localCategory'
  | 'pending'
  | 'details'
  | 'tracked'
type HistoryType =
  | 'recoveryCopies'
  | 'undoHistory'
  | 'finishedLine'
  | 'export'
  | 'previewRecovery'
  | 'recover'
  | 'mcpCompletionHistory'
  | 'finishedYear'
  | 'finishedDay'

/** Executes trusted main-process requests in the same process's dedicated storage thread.
 * Domain commands and persisted inputs still cross runtime validation boundaries.
 * Lifecycle, command and sync-receipt requests are handled here; the rest are delegated by
 * family to keep each switch small.
 * @example const result = await dispatch(request)
 */
async function dispatch(request: WorkspaceWorkerRequest): Promise<unknown> {
  switch (request.type) {
    case 'appendTask': {
      const { state, addition } = await service.appendTask(request.input)
      return { view: view(state), addition }
    }
    case 'findTaskAddition':
      return service.findTaskAddition(request.input)
    case 'open': {
      const opened = await openWorkspace()
      scheduleArchive()
      return opened
    }
    case 'archive':
      return { archived: await service.archiveSettled() }
    case 'clearDue':
      return finishDueWork()
    case 'command': {
      const result = await executeCommand(request.input)
      scheduleArchive()
      return result
    }
    case 'markSentBatch': {
      const sent = await service.markSentBatch(
        request.input.accountId,
        request.input.limit,
      )
      // Records moved back from the archive for upload leave the keep path again soon.
      if (service.needsArchiveRoll()) scheduleArchive(true)
      return sent
    }
    case 'receipts':
      return view(
        await service.acceptReceipts(
          request.input.accountId,
          request.input.receipts,
        ),
      )
    case 'markSynced': {
      const synced = await service.markSynced(
        request.input.accountId,
        request.input.at,
      )
      if (service.hasUnarchivedLines()) scheduleArchive(true)
      return view(synced)
    }
    case 'checkpoint': {
      const state = await service.checkpoint(
        request.input.accountId,
        request.input.expectedRevision,
        request.input.checkpoint,
      )
      return view(state)
    }
    default:
      return dispatchCategorySync(request)
  }
}

/** Runs the category work of the sync loop, forgets a deleted account, and passes the reads on.
 * @example const result = await dispatchCategorySync(request)
 */
async function dispatchCategorySync(
  request: RequestOf<CategorySyncType | ReadType | HistoryType>,
): Promise<unknown> {
  switch (request.type) {
    case 'forgetAccount': {
      const forgotten = await service.forgetAccount(request.input.accountId)
      // The view counts old lines only after they were read.
      await service.pendingTotal()
      return view(forgotten)
    }
    case 'reconcile':
      return view(await service.reconcileCategories(request.input))
    case 'categoryPending':
      return service.categoryPending(request.input.limit)
    case 'markCategorySent':
      return service.markCategorySent(
        request.input.accountId,
        request.input.operationIds,
      )
    case 'categoryReceipts':
      return view(
        await service.acceptCategoryReceipts(
          request.input.accountId,
          request.input.receipts,
        ),
      )
    case 'noteCategoryQuery':
      return view(
        await service.noteCategoryQuery(
          request.input.accountId,
          request.input.operationIds,
        ),
      )
    case 'parkCategory':
      return view(
        await service.parkCategory(
          request.input.accountId,
          request.input.operationIds,
        ),
      )
    default:
      return dispatchRead(request)
  }
}

/** Side-effect-free reads of drafts, bindings, pending work and details.
 * @example const result = await dispatchRead(request)
 */
async function dispatchRead(
  request: RequestOf<ReadType | HistoryType>,
): Promise<unknown> {
  switch (request.type) {
    case 'draft':
      return file.readProjection(draftOf(request.input.categoryId))
    case 'draftNow':
      // A merge that the disk refuses in the end leaves the category where it is, and so the letters for it.
      return file.readNewest(
        draftOf(request.input.categoryId),
        ({ categoryId }) => categoryId === request.input.categoryId,
      )
    case 'draftPage': {
      const { categoryId, page } = request.input
      return file.readProjection<WorkspaceWorkerCalls['draftPage']['output']>(
        (state) => {
          const id = effectiveCategory(state, categoryId)
          const draft = state.drafts[id]
          if (id !== categoryId || !draft)
            return { status: 'category-unavailable' }
          return draftTextPage(draft, page)
        },
      )
    }
    case 'pendingTotal':
      return service.pendingTotal()
    case 'syncDetails':
      return service.syncDetails()
    case 'binding': {
      const { binding } = await file.read()
      return binding
        ? {
            accountId: binding.accountId,
            displayEmail: binding.displayEmail,
            lastSyncedAt: binding.lastSyncedAt,
          }
        : null
    }
    case 'localCategory': {
      const { binding } = await file.read()
      const entry = Object.entries(binding?.serverCategoryIds ?? {}).find(
        ([, serverId]) => serverId === request.input.serverId,
      )
      return entry?.[0] ?? null
    }
    case 'pending':
      return service.pendingWork(
        z.number().int().min(1).max(100).parse(request.input.limit),
      )
    case 'details':
      return readDetails(request.input)
    case 'tracked': {
      const state = await file.read()
      return checkpointIdentities(state, Date.now())
    }
    default:
      return dispatchHistory(request)
  }
}

/** Paged history, export and recovery requests.
 * @example const result = await dispatchHistory(request)
 */
async function dispatchHistory(
  request: RequestOf<HistoryType>,
): Promise<unknown> {
  switch (request.type) {
    case 'mcpCompletionHistory': {
      const range = CompletionRangeSchema.parse(request.input)
      // Capture hot storage before the archive roll can remove its copies. Neither projection mutates it.
      const state = await file.update((current) => current, { shared: true })
      const archived = await readHistoryArchive()
      return deviceCompletionHistory(state, archived, range)
    }
    case 'finishedYear': {
      const query = FinishedYearQuerySchema.parse(request.input)
      const { state, archived, isArchiveUnreadable } = await readFinishedLines()
      return { ...finishedYear(state, archived, query), isArchiveUnreadable }
    }
    case 'finishedDay': {
      const query = FinishedDayQuerySchema.parse(request.input)
      const { state, archived, isArchiveUnreadable } = await readFinishedLines()
      return { ...finishedDay(state, archived, query), isArchiveUnreadable }
    }
    case 'recoveryCopies': {
      const { offset, limit } = pageSchema.parse(request.input)
      const state = await file.read()
      const copies = state.recoveryCopies.filter(
        (copy) => copy.restoredTo === undefined,
      )
      return {
        total: copies.length,
        copies: copies.slice(offset, offset + limit),
      }
    }
    case 'undoHistory': {
      const page = await service.undoable(undoPageSchema.parse(request.input))
      return { ...page, ...(await readWaiting(page.completions)) }
    }
    case 'finishedLine':
      return service.finishedLine(z.uuid().parse(request.input.completionId))
    case 'export':
      return exportWriting()
    case 'previewRecovery': {
      const preview = await file.previewRecoveryInfo()
      const workspace = mendReferences(preview.workspace)
      return {
        workspace: view(workspace),
        savedAt: preview.savedAt,
        notes: previewNotes(workspace),
        otherTextCount: countOtherTexts(workspace),
        finishedLines: previewFinishedLines(workspace),
      }
    }
    case 'recover':
      return view(
        await file.restoreRecovery((current) => ({
          ...mendReferences(current),
          revision: current.revision + 1,
          // A previous file generation cannot prove that a retained queued operation was never sent later.
          checkpoint: null,
          outbox: Object.fromEntries(
            Object.entries(current.outbox).map(([id, entry]) => [
              id,
              entry.state === 'queued'
                ? { ...entry, state: 'sent' as const }
                : entry,
            ]),
          ),
        })),
      )
  }
}

/** Shows what a recovery copy holds, without sending all of it to the page.
 * @example previewNotes(state) // => [{ categoryId, lineCount: 12, firstLines: ['Water the plants'] }]
 */
function previewNotes(
  state: OfflineWorkspace,
): OfflineRecoveryPreview['notes'] {
  return state.categories
    .filter(({ removed, historical }) => !removed && !historical)
    .map(({ id }) => {
      const lines = (state.drafts[id]?.rows ?? [])
        .map(({ text }) => text)
        .filter((text) => text.trim() !== '')
      return {
        categoryId: id,
        lineCount: lines.length,
        firstLines: lines.slice(0, 3),
      }
    })
}

/** Counts the texts of a recovery copy that {@link previewNotes} leaves out, so that no copy with writing looks empty.
 * @example countOtherTexts(state) // => 1 with a note in a deleted category
 */
function countOtherTexts(state: OfflineWorkspace): number {
  const listed = new Set(
    state.categories
      .filter(({ removed, historical }) => !removed && !historical)
      .map(({ id }) => id),
  )
  const notes = Object.entries(state.drafts).filter(
    ([id, { rows }]) =>
      !listed.has(id) && rows.some(({ text }) => text.trim() !== ''),
  )
  return notes.length + openRecoveryCopyCount(state)
}

/** Counts the finished lines of a recovery copy and names the newest.
 * @example previewFinishedLines(state) // => { count: 12, newest: 'Water the plants' }
 */
function previewFinishedLines(
  state: OfflineWorkspace,
): OfflineRecoveryPreview['finishedLines'] {
  const finished = [
    ...Object.values(state.completions).filter(({ restored }) => !restored),
    // Lines that CoreLive Dashboard has already; some of them have no words here.
    ...Object.values(state.retiredCompletions),
  ].filter(({ cancelled }) => !cancelled)
  const newest = finished.reduce<(typeof finished)[number] | null>(
    (last, each) =>
      last === null || each.completedAt > last.completedAt ? each : last,
    null,
  )
  return { count: finished.length, newest: newest?.title ?? null }
}

/** An archive that has never been created is empty. A surviving backup only means its primary is missing.
 * @example const archived = await readHistoryArchive()
 */
async function readHistoryArchive() {
  try {
    // The read-only projector needs no clone of the entire multi-year archive.
    return await archive.update((current) => current, { shared: true })
  } catch (error) {
    if (!(error instanceof WorkspaceFileError) || error.reason !== 'missing')
      throw error
    const recovery = await archive
      .previewRecoveryInfo()
      .catch((cause: unknown) => {
        if (
          cause instanceof WorkspaceFileError &&
          cause.reason === 'recovery-missing'
        )
          return null
        throw cause
      })
    if (recovery) throw error
    return null
  }
}

/** Reads both files for "Your year". The lines of the workspace are worth showing without the older ones,
 * so an archive that cannot be read is reported and not thrown, whether it is damaged or the disk refuses it.
 * @throws The storage error when the workspace itself cannot be read.
 * @example const { state, archived, isArchiveUnreadable } = await readFinishedLines()
 */
async function readFinishedLines() {
  // The workspace first: a line that moves to the archive meanwhile is then in both, and never in neither.
  const state = await file.update((current) => current, { shared: true })
  try {
    const archived = await readHistoryArchive()
    return { state, archived, isArchiveUnreadable: false }
  } catch {
    return { state, archived: null, isArchiveUnreadable: true }
  }
}

/** Combines workspace writing and settled history for export, recovering raw files independently.
 * @throws Storage errors, including {@link WorkspaceFileError} when a damaged partition has no readable owned files.
 * @example const json = await exportWriting()
 */
async function exportWriting(): Promise<string> {
  const workspace = await file.read().catch(async (error: unknown) => {
    if (!(error instanceof WorkspaceFileError)) throw error
    const result = await file.exportRecoveryFiles()
    if (result.status !== 'available')
      throw new WorkspaceFileError('recovery-missing')
    return result.recovery
  })
  // Read the workspace first so a completion moved into the archive during export is still included.
  const history = await exportArchive()
  return JSON.stringify({ ...workspace, ...history }, null, 2)
}

/** Provides settled history or its surviving raw files for {@link exportWriting}.
 * @example const history = await exportArchive()
 */
async function exportArchive() {
  try {
    const archived = await archive.read()
    if (
      Object.keys(archived.completions).length ||
      Object.keys(archived.retiredCompletions).length
    )
      return { archive: archived }
  } catch (error) {
    if (!(error instanceof WorkspaceFileError)) throw error
    // The primary may be gone while its recovery copy still holds history.
    const result = await archive.exportRecoveryFiles()
    if (result.status !== 'missing')
      return { archiveRecoveryFiles: result.recovery }
    if (error.reason !== 'missing')
      throw new WorkspaceFileError('recovery-missing')
  }
  return {}
}

/** Finds the note of a category, or the one that took over its writing, without changing the selection.
 * @returns A projection for {@link AtomicWorkspaceFile}, so that only this one note is cloned.
 * @example await file.readProjection(draftOf(categoryId))
 */
function draftOf(
  requestedCategoryId: string,
): (state: OfflineWorkspace) => WorkspaceWorkerCalls['draft']['output'] {
  const requested = z.uuid().parse(requestedCategoryId)
  return (state) => {
    const categoryId = effectiveCategory(state, requested)
    const draft = state.drafts[categoryId]
    if (!draft) throw new WorkspaceCommandError('category-unavailable')
    return { categoryId, draft }
  }
}

/** Publishes a bounded view and the specifically affected draft after a durable command.
 * @example const result = await executeCommand(command)
 */
async function executeCommand(
  command: WorkspaceCommand,
): Promise<WorkspaceWorkerCalls['command']['output']> {
  const before =
    command.type === 'undo'
      ? await file.update((current) => current, { shared: true })
      : null
  const state = await service.execute(command)
  const completion =
    'completionId' in command ? state.completions[command.completionId] : null
  // After a move, the note with a task's line is another one than its category's.
  const shownIn =
    completion &&
    Object.entries(state.drafts).find(([, draft]) =>
      draft.rows.some((row) => row.id === completion.lineId),
    )?.[0]
  const affected =
    'categoryId' in command
      ? command.categoryId
      : 'completionId' in command
        ? (shownIn ?? completion?.categoryId ?? state.selectedCategoryId)
        : 'destinationId' in command
          ? command.destinationId
          : state.selectedCategoryId
  const categoryId = effectiveCategory(state, affected)
  const draft = state.drafts[categoryId]
  if (!draft) throw new WorkspaceCommandError('category-unavailable')
  const undone =
    before && completion
      ? {
          undone: completion,
          isNewLine: Object.values(before.drafts).every(({ rows }) =>
            rows.every((row) => row.id !== completion.lineId),
          ),
        }
      : {}
  return { ...view(state), writtenDraft: { categoryId, draft, ...undone } }
}

/** Finds what CoreLive Dashboard does not have yet, for the rows of Details, which uses it only with an account.
 * @param completions - The lines of one page.
 * @returns The ids among them that still have to be sent, and how many opened lines it still counts. Refused
 * ones are not in that number, because Details asks about each of them.
 * @example const { waitingIds } = await readWaiting(page.completions)
 */
async function readWaiting(
  completions: OfflineCompletion[],
): Promise<{ waitingIds: string[]; openedCount: number }> {
  const state = await file.read()
  // An old line that was opened offline can be in the archive before it could be sent. Details counts without a damaged one.
  const archived = await readHistoryArchive().catch(() => null)
  const records = { ...archived?.completions, ...state.completions }
  const grouped = outboxByCompletion(state)
  const isWaiting = (completion: OfflineCompletion): boolean => {
    const entries = grouped.get(completion.id) ?? []
    return entries.length > 0 || uploadKind(completion, entries) !== null
  }
  return {
    waitingIds: completions.filter(isWaiting).map(({ id }) => id),
    openedCount: Object.values(records).filter(
      (completion) =>
        completion.cancelled &&
        !state.retiredCompletions[completion.id] &&
        isWaiting(completion) &&
        !grouped.get(completion.id)?.some(({ state }) => state === 'blocked'),
    ).length,
  }
}

/** Returns one page of distinct completion identities, prioritizing records that need repair.
 * @example const page = await readDetails({ offset: 0, limit: 20 })
 */
async function readDetails(
  input: unknown,
): Promise<WorkspaceWorkerCalls['details']['output']> {
  const { offset, limit } = pageSchema.parse(input)
  const state = await file.read()
  const latest = new Map<string, (typeof state.outbox)[string]>()
  for (const entry of Object.values(state.outbox)) {
    const previous = latest.get(entry.operation.completionId)
    if (!previous || previous.operation.revision < entry.operation.revision)
      latest.set(entry.operation.completionId, entry)
  }
  // Keeps that wait for the dashboard have no outbox entry (uploads are derived, #216); they
  // are listed as queued rows keyed by the completion id, which is not a real operation id.
  const grouped = outboxByCompletion(state)
  for (const completion of Object.values(state.completions)) {
    if (latest.has(completion.id)) continue
    const kind = uploadKind(completion, grouped.get(completion.id) ?? [])
    if (kind)
      latest.set(completion.id, {
        state: 'queued',
        operation: buildOperation(
          state.deviceId,
          completion,
          kind,
          completion.id,
        ),
      })
  }
  const entries = [...latest.values()].sort(
    (left, right) =>
      Number(right.state === 'blocked') - Number(left.state === 'blocked'),
  )
  return {
    total: entries.length,
    records: entries.slice(offset, offset + limit).map((entry) => {
      const completion = state.completions[entry.operation.completionId]
      if (!completion) throw new WorkspaceFileError('invalid')
      return { entry, completion }
    }),
  }
}

// The serialized file queue orders state changes; replies contain projections instead of the full history.
parentPort?.on('message', (request: WorkspaceWorkerRequest) => {
  void dispatch(request)
    .then(
      (result) =>
        parentPort?.postMessage({
          requestId: request.requestId,
          ok: true,
          result,
        }),
      (error: unknown) => {
        const reason =
          error instanceof WorkspaceFileError ||
          error instanceof WorkspaceCommandError
            ? error.reason
            : 'storage-failed'
        parentPort?.postMessage({
          requestId: request.requestId,
          ok: false,
          reason,
          ...(error instanceof WorkspaceCommandError && error.detail
            ? { detail: error.detail }
            : {}),
        })
      },
    )
    .finally(() => {
      // Port ordering lets main distinguish a lost reply from still-running work.
      parentPort?.postMessage({
        activity: 'request-settled',
        requestId: request.requestId,
      } satisfies WorkspaceWorkerActivity)
    })
})
