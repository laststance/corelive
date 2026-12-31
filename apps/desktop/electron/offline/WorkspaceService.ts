import { createHash, randomUUID } from 'node:crypto'

import type { SyncOutcome } from '@corelive/desktop-contract/category-sync'
import {
  normalizeCategoryName,
  validateCategoryAction,
  type CategoryAction,
} from '@corelive/desktop-contract/category-validator'
import {
  CompletionSyncReceiptSchema,
  CountCheckpointSchema,
  type CompletionProjection,
  type CompletionSyncReceipt,
  type DraftRow,
  type OfflineDraft,
} from '@corelive/desktop-contract/offline-workspace'
import {
  WorkspaceCommandSchema,
  type LocalCompletionProjection,
  type OfflineCompletion,
  type OfflineWorkspace,
  type OutboxEntry,
  type RetiredCompletion,
  type WorkspaceArchive,
  type WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import {
  getTaskKey,
  markPlainLineCompleted,
  normalizeCompletedTitle,
  parseCheckboxLine,
  uniqueTaskLines,
  setCheckboxStateAtLine,
} from '@corelive/live-editor/checkbox-lines'
import { toLocalDayKey } from '@corelive/live-editor/day'
import { readLineMark } from '@corelive/live-editor/line-marks'

import { diffDraftRows } from '../../renderer/editor/draftEdits'
import { getDraftInputLimit } from '../../renderer/editor/draftInputLimit'

import {
  WorkspaceFileError,
  type AtomicWorkspaceFile,
} from './AtomicWorkspaceFile'
import { mergeCategories, type CategoryMergeInput } from './categoryMerge'
import {
  applyCategoryReceipts,
  categoryWork,
  freezeCategoryBatch,
  hasSendableWork,
  noteReceiptQuery,
  parkOperations,
} from './categoryReceipts'
import { clearMarker, pathOf, type CategoryContext } from './categoryState'
import {
  buildOperation,
  selectUploads,
  uploadKind,
  waitingCompletionCount,
} from './completionUpload'
import { dailyLinesCategory, missingDailyLines } from './dailyLines'
import {
  categoryThatTookOver,
  effectiveCategory,
  settledCategory,
} from './effectiveCategory'
import { keepRows } from './keepRows'
import { applySyncDetailAction, buildSyncDetails } from './syncDetails'
import type { WorkspaceWorkerCalls } from './workspace-worker-protocol'
import { WorkspaceCommandError } from './WorkspaceCommandError'

export { WorkspaceCommandError, effectiveCategory }

/**
 * Commands whose receipts are kept. A receipt only answers a replay of the same command id
 * (a lost reply, a retried IPC), which can only span a handful of commits; an unbounded map
 * grew by about 160 bytes per command forever (#216 perf gate).
 */
export const COMMAND_RECEIPT_WINDOW = 2000

/** Records moved back from the archive for upload before the roll moves settled ones out again. */
const ARCHIVE_DRAIN_ROLL_THRESHOLD = 1000

const EMPTY_ARCHIVE: ReadonlyMap<string, OfflineCompletion> = new Map()

/** Settled records must be older than this before they leave the keep-path snapshot. */
export const ARCHIVE_MIN_AGE_MS = 48 * 60 * 60 * 1000

/**
 * Copies a workspace for a reducer that only adds or replaces whole records.
 *
 * Small fields are deep-cloned. The growing records get new containers but share their
 * entry objects with `current`, so a reducer must replace an entry (`state.x[id] = {...}`)
 * and never mutate one in place. Sharing is also what lets
 * the file's change validator skip the untouched entries. Used by the hot save and
 * keep commands.
 *
 * @param current - The committed state; never mutated.
 * @returns A state safe for typing and completion creation in {@link WorkspaceService.apply}.
 * @example const state = forkWorkspace(current)
 */
function forkWorkspace(current: OfflineWorkspace): OfflineWorkspace {
  const {
    completions,
    retiredCompletions,
    outbox,
    categoryOutbox,
    commandReceipts,
    taskAdditionReceipts,
    ...small
  } = current
  return {
    ...structuredClone(small),
    completions: { ...completions },
    retiredCompletions: { ...retiredCompletions },
    outbox: { ...outbox },
    categoryOutbox: { ...categoryOutbox },
    commandReceipts: { ...commandReceipts },
    taskAdditionReceipts,
  }
}

/**
 * Drops ordinary receipts older than {@link COMMAND_RECEIPT_WINDOW} commits (by workspace revision).
 * Older builds embedded task receipts here; their operation IDs still protect committed writing.
 *
 * @param state - The candidate state, already at its new revision; mutated in place.
 * @example pruneCommandReceipts(state)
 */
function pruneCommandReceipts(state: OfflineWorkspace): void {
  const receipts = Object.keys(state.commandReceipts)
  if (receipts.length <= COMMAND_RECEIPT_WINDOW) return
  const oldest = state.revision - COMMAND_RECEIPT_WINDOW
  for (const id of receipts) {
    const receipt = state.commandReceipts[id]
    if (receipt && !receipt.taskAddition && receipt.revision <= oldest)
      delete state.commandReceipts[id]
  }
}

/** Looks up an operation ID for appending or confirming a task, including older snapshots.
 * @example const receipt = taskReceipt(state, operationId)
 */
function taskReceipt(state: OfflineWorkspace, operationId: string) {
  return (
    state.taskAdditionReceipts[operationId] ??
    state.commandReceipts[operationId]
  )
}

/**
 * Whether a live completion can no longer be touched by Undo, a delayed clear, a sync
 * operation or a conflict flow, so it may move to the archive.
 *
 * @param completion - A record from `completions`.
 * @param pending - Completion ids that still have an outbox entry.
 * @param now - Epoch ms.
 * @returns True when nothing in the product reads or writes it any more.
 * @example if (isSettledCompletion(c, pending, Date.now())) archive(c)
 */
function isSettledCompletion(
  completion: OfflineCompletion,
  pending: ReadonlySet<string>,
  now: number,
): boolean {
  const cutoff = now - ARCHIVE_MIN_AGE_MS
  return (
    !pending.has(completion.id) &&
    completion.completedAt < cutoff &&
    completion.originalCompletedAt < cutoff &&
    (completion.restored || completion.undoUntil < now) &&
    (completion.cancelled ||
      completion.cleared ||
      completion.clearAfter === null)
  )
}

/**
 * Whether a retired record is old enough to leave the keep-path snapshot.
 *
 * @param retired - A record from `retiredCompletions`.
 * @param now - Epoch ms.
 * @returns True when it can no longer count toward today.
 * @example if (isSettledRetired(r, Date.now())) archive(r)
 */
function isSettledRetired(retired: RetiredCompletion, now: number): boolean {
  const cutoff = now - ARCHIVE_MIN_AGE_MS
  return retired.completedAt < cutoff && retired.originalCompletedAt < cutoff
}

/** Lets a request go on without an archive that cannot be read; any other error still counts.
 * @example await this.findArchived(command).catch(ignoreDamage)
 */
function ignoreDamage(error: unknown): null {
  if (error instanceof WorkspaceFileError) return null
  throw error
}

/** Finds a category whose note can be opened: the default one for a category that the old format lost.
 * @example openCategory(state, completion.categoryId)
 */
function openCategory(state: OfflineWorkspace, categoryId: string): string {
  const isLost = state.categories.some(
    (category) => category.id === categoryId && category.historical,
  )
  const fallback = state.categories.find((category) => category.isDefault)
  return isLost && fallback ? fallback.id : categoryId
}

/**
 * Shortens a completion that both sides agree on to what an Undo or a move needs later.
 * @param completion - The live record.
 * @param remote - The same task as the dashboard has it.
 * @returns The record for `retiredCompletions`; {@link fromRetired} turns it back.
 * @example state.retiredCompletions[completion.id] = toRetired(completion, remote)
 */
function toRetired(
  completion: OfflineCompletion,
  remote: NonNullable<OfflineCompletion['remote']>,
): RetiredCompletion {
  return {
    completedAt: remote.completedAt,
    originalCompletedAt: completion.originalCompletedAt,
    originalCategoryId: completion.originalCategoryId,
    categoryId: remote.categoryId,
    timezone: completion.timezone,
    cancelled: remote.cancelled,
    ...(completion.restored ? { restored: true } : {}),
    revision: completion.revision,
    remoteRevision: remote.revision,
    title: completion.title,
    rawText: completion.rawText,
  }
}

/**
 * Rebuilds a completion from a retired record, so Undo can treat it like any other.
 *
 * Retiring drops the place in the note. The finished row is found again by its completion id;
 * without one, Undo puts the text at the end of the note.
 * @param id - The completion's id.
 * @param retired - A record that kept its text; see {@link isUndoable}.
 * @param lineId - The row that still shows the completion, or a fresh id.
 * @param categoryId - Its category today, see {@link settledCategory}.
 * @param isLineVisible - Whether a note still shows it as a finished line.
 * @returns A completion the dashboard already knows.
 * @example const completion = fromRetired(id, retired, row?.id ?? this.nextId(), settledCategory(state, retired))
 */
function fromRetired(
  id: string,
  retired: RetiredCompletion,
  lineId: string,
  categoryId: string,
  isLineVisible = false,
): OfflineCompletion {
  const title = retired.title ?? ''
  return {
    id,
    categoryId,
    originalCategoryId: retired.originalCategoryId,
    title,
    rawText: retired.rawText ?? title,
    lineId,
    lineIndex: 0,
    completedAt: retired.completedAt,
    originalCompletedAt: retired.originalCompletedAt,
    timezone: retired.timezone,
    revision: Math.max(retired.revision, retired.remoteRevision),
    undoUntil: retired.completedAt,
    cancelled: retired.cancelled,
    restored: retired.restored ?? false,
    clearAfter: null,
    // A finished line that is still in a note can be cleared later.
    cleared: !isLineVisible,
    remote: {
      completionId: id,
      revision: retired.remoteRevision,
      cancelled: retired.cancelled,
      categoryId,
      title,
      completedAt: retired.completedAt,
    },
  }
}

/**
 * Whether an edit was refused only because the dashboard deleted the task's category.
 *
 * The server raises a record's revision then, so an edit made on this Mac looks stale although
 * nobody else touched the task.
 * @param state - The workspace with the deleted categories.
 * @param kind - What the refused edit wanted.
 * @param known - The dashboard's copy before the edit.
 * @param receipt - The refusal, with the server's own category id.
 * @returns
 * - Same text and time, in the category that took over: true
 * - Anything else changed, or a category this Mac does not know yet: false, so the user decides
 * @example isRefusedByDeletion(state, 'relocate', known, receipt)
 */
function isRefusedByDeletion(
  state: OfflineWorkspace,
  kind: OfflineWorkspace['outbox'][string]['operation']['kind'],
  known: LocalCompletionProjection,
  { reason, projection }: CompletionSyncReceipt,
): boolean {
  if (reason !== 'conflict' || !projection || projection.cancelled) return false
  if (kind !== 'relocate' && kind !== 'correctTime') return false
  const destination = categoryThatTookOver(state, known.categoryId)
  return (
    projection.revision > known.revision &&
    projection.title === known.title &&
    projection.completedAt === known.completedAt &&
    projection.categoryId === state.binding?.serverCategoryIds[destination]
  )
}

/** Commands about one category itself: its name, color, place and mark, or its file. */
type CategoryCommand = Extract<
  WorkspaceCommand,
  { type: `category${string}` | `file${string}` }
>

/** Whether {@link WorkspaceService} handles a command in its reducer for categories.
 * @example isCategoryCommand({ type: 'categoryRename', ... }) // => true
 */
function isCategoryCommand(
  command: WorkspaceCommand,
): command is CategoryCommand {
  return /^(?:category|file)[A-Z]/.test(command.type)
}

/**
 * Turns a file name into a category name that is free at the top level.
 * @param state - The workspace with the names in use.
 * @param fileName - The file's name without its extension.
 * @returns At most 30 characters; " 2", " 3" and so on follow a name that is taken.
 * @example freeCategoryName(state, 'Plan') // => 'Plan 2'
 */
function freeCategoryName(state: OfflineWorkspace, fileName: string): string {
  const wanted = normalizeCategoryName(fileName) || 'File'
  for (let attempt = 1; ; attempt++) {
    const suffix = attempt === 1 ? '' : ` ${attempt}`
    let name = ''
    // Whole characters only, so an emoji is never cut in half.
    for (const character of wanted) {
      if (name.length + character.length + suffix.length > 30) break
      name += character
    }
    name = name.trimEnd() + suffix
    const verdict = validateCategoryAction(state.categories, {
      type: 'create',
      name,
      parentId: null,
    })
    if (verdict.ok) return name
    if (verdict.reason !== 'name-taken-local')
      throw new WorkspaceCommandError(verdict.reason)
  }
}

/**
 * Whether Undo can still put this record's text back. Time plays no part.
 * @param record - A live, retired or archived completion.
 * @returns
 * - Counted completion with its text on this Mac: true
 * - Undone, canceled, or retired before CoreLive kept the text: false
 * @example records.filter(isUndoable)
 */
function isUndoable(record: OfflineCompletion | RetiredCompletion): boolean {
  if (record.cancelled) return false
  return 'lineId' in record ? !record.restored : record.title !== undefined
}

/**
 * Commits editor commands, captured Undo and outgoing completion identities together.
 * The storage worker owns one instance for the device workspace. Renderer commands
 * never receive success until {@link AtomicWorkspaceFile} has flushed the transaction.
 * No credentials, network calls or UI callbacks enter the reducer.
 *
 * @example
 * const service = new WorkspaceService(file)
 * await service.execute({ type: 'undo', commandId: crypto.randomUUID(), completionId })
 */
export class WorkspaceService {
  constructor(
    readonly file: AtomicWorkspaceFile<OfflineWorkspace>,
    private readonly now: () => number = Date.now,
    private readonly nextId: () => string = randomUUID,
    private readonly archive: AtomicWorkspaceFile<WorkspaceArchive> | null = null,
  ) {}

  /**
   * Archived completions that were never uploaded, keyed by id; null until first needed.
   * Local-only history is archivable after two days yet stays derivable for upload (#216 D1),
   * so the sync paths read the archive file once into this map instead of once per batch.
   */
  private archivedUnsent: Map<string, OfflineCompletion> | null = null

  /** Records moved back from the archive since the last roll; bounds the drain's hot growth. */
  private unarchivedSinceRoll = 0

  /** The archive roll in progress. Undo waits for it, so a record is never between the two files. */
  private archiving: Promise<unknown> = Promise.resolve()

  /**
   * Validates/idempotently applies one user intent. Same command ID with different bytes
   * is rejected; stale full-draft writes are returned as conflicts for live-text rebase.
   * @example await service.execute({ type: 'select', commandId, categoryId: 1 })
   */
  async execute(input: unknown): Promise<OfflineWorkspace> {
    const command = WorkspaceCommandSchema.parse(input)
    const commandDigest = digest(JSON.stringify(command))
    // These also change a completion that left the live ones.
    const late =
      command.type === 'undo' ||
      command.type === 'moveCompletion' ||
      command.type === 'correctWords' ||
      command.type === 'clear'
        ? command
        : null
    const archived =
      command.type === 'recordCompletedTask'
        ? // New work is recorded also when the old archive is damaged.
          await this.findArchived(command).catch(ignoreDamage)
        : late && (await this.findArchived(late))
    const saved = await this.file.update(
      (current) => {
        if (current.taskAdditionReceipts[command.commandId])
          throw new WorkspaceCommandError('command-conflict')
        const receipt = current.commandReceipts[command.commandId]
        if (receipt) {
          if (receipt.digest !== commandDigest)
            throw new WorkspaceCommandError('command-conflict')
          return current
        }
        // These commands update drafts and add or replace map entries. Other reducers can mutate existing records.
        const state =
          command.type === 'save' ||
          command.type === 'complete' ||
          command.type === 'recordCompletedTask'
            ? forkWorkspace(current)
            : structuredClone(current)
        if ('requireActiveCategory' in command && command.requireActiveCategory)
          this.requireActiveCategory(state, command.categoryId)
        if (late) this.reviveSettled(state, late.completionId, archived)
        this.apply(state, command, archived)
        // Trusted reducers can preserve larger documents; normal saves cannot grant themselves capacity.
        for (const [id, draft] of Object.entries(state.drafts)) {
          if (draft.revision !== current.drafts[id]?.revision)
            draft.inputLimit = getDraftInputLimit(draft)
        }
        state.revision++
        state.commandReceipts[command.commandId] = {
          digest: commandDigest,
          revision: state.revision,
          ...('completionId' in command
            ? { completionId: command.completionId }
            : {}),
        }
        pruneCommandReceipts(state)
        return state
        // The worker only projects the result, so it skips the defensive clone.
      },
      { shared: true },
    )
    // Only a durable change takes the record out of the archive's waiting uploads.
    if (late && archived && saved.completions[late.completionId])
      this.archivedUnsent?.delete(late.completionId)
    return saved
  }

  /**
   * Gives records the words of lines that were corrected when the app ended before LiveEditor could ask for it.
   *
   * The worker calls it once when it opens the workspace. A name that CoreLive Dashboard gave to a record is no
   * reason, because the words of the note are compared with the ones that the record was made of.
   * @example await service.correctLeftLines()
   */
  async correctLeftLines(): Promise<void> {
    const state = await this.file.update((current) => current, { shared: true })
    if (state.preferences.settings.liveEditorClearOnComplete) return
    for (const [noteId, { rows }] of Object.entries(state.drafts)) {
      if (isForNotes(state, noteId)) continue
      for (const { text, completionId } of rows) {
        if (!completionId || !parseCheckboxLine(text, 0)?.checked) continue
        const record =
          state.completions[completionId] ??
          state.retiredCompletions[completionId]
        if (!record?.rawText || record.cancelled) continue
        if (hasWordsOf(text, record.rawText)) continue
        await this.execute({
          type: 'correctWords',
          commandId: this.nextId(),
          completionId,
        }).catch((error: unknown) => {
          // A record that waits for a decision keeps its words until then.
          if (!(error instanceof WorkspaceCommandError)) throw error
        })
      }
    }
  }

  /** Refuses a retired category at commit time so simultaneous deletion cannot redirect an agent's edit.
   * @example this.requireActiveCategory(state, categoryId)
   */
  private requireActiveCategory(
    state: OfflineWorkspace,
    categoryId: string,
  ): void {
    if (
      !state.categories.some(
        (category) =>
          category.id === categoryId &&
          !category.removed &&
          !category.historical,
      )
    )
      throw new WorkspaceCommandError('category-unavailable')
  }

  /**
   * Appends to the latest committed draft and writes its durable answer in the same transaction.
   * The main process supplies the verified account. Only a lookup may resolve an interrupted call.
   * @example await service.appendTask({ operationId, title: 'Send the invoice', accountId: null })
   */
  async appendTask(input: WorkspaceWorkerCalls['appendTask']['input']) {
    const { operationId, categoryId: requested, accountId, title } = input
    const intent = taskAdditionDigest(input, accountId)
    const state = await this.file.update(
      (current) => {
        const receipt = taskReceipt(current, operationId)
        if (receipt) {
          if (
            receipt.digest !== intent ||
            !receipt.taskAddition ||
            receipt.taskAddition.deviceId !== current.deviceId
          )
            throw new WorkspaceCommandError('command-conflict')
          return current
        }
        const categoryId =
          requested ?? input.selectedAtStart ?? current.selectedCategoryId
        // Deleted categories may redirect ordinary editor commands; an explicit MCP target must never redirect.
        this.requireActiveCategory(current, categoryId)
        const state = forkWorkspace(current)
        const draft = this.draft(state, categoryId)
        const blank =
          draft.rows.length === 1 && draft.rows[0]?.text === ''
            ? draft.rows[0]
            : undefined
        const row = { id: blank?.id ?? this.nextId(), text: '- [ ] ' + title }
        const rows = blank ? [row] : [...draft.rows, row]
        this.saveDraft(state, {
          type: 'save',
          commandId: operationId,
          categoryId,
          baseRevision: draft.revision,
          rows,
        })
        draft.inputLimit = getDraftInputLimit(draft)
        state.revision++
        // Keep this receipt as long as the workspace so a retry cannot duplicate an old task.
        state.taskAdditionReceipts = {
          ...state.taskAdditionReceipts,
          [operationId]: {
            digest: intent,
            taskAddition: {
              accountId,
              deviceId: state.deviceId,
              categoryId,
              categoryPath: pathOf(state, categoryId),
              rowId: row.id,
              title,
            },
          },
        }
        return state
      },
      { shared: true },
    )
    const addition = taskReceipt(state, operationId)?.taskAddition
    if (!addition) throw new WorkspaceCommandError('command-conflict')
    return { state, addition }
  }

  /** Looks up a durable addition without resubmitting it or matching draft text.
   * @example await service.findTaskAddition({ operationId, accountId: null })
   */
  async findTaskAddition({
    operationId,
    accountId,
    original,
  }: WorkspaceWorkerCalls['findTaskAddition']['input']) {
    // A rename can leave a readable receipt before the directory flush succeeds.
    const state = await this.file.update((current) => current, { shared: true })
    const receipt = taskReceipt(state, operationId)
    const saved = receipt?.taskAddition
    if (
      !saved ||
      saved.deviceId !== state.deviceId ||
      saved.accountId !== accountId
    )
      return null
    // An implicit selection and an explicit UUID are different intents even when both resolve to the same category.
    if (original && receipt.digest !== taskAdditionDigest(original, accountId))
      throw new WorkspaceCommandError('command-conflict')
    return structuredClone(saved)
  }

  /**
   * Moves settled history out of the keep-path snapshot into the archive file.
   *
   * Order is the safety argument: the records are made durable in the archive first, and only
   * then removed from the workspace, re-checked against the then-current state. A crash in
   * between leaves a record in both files (the workspace wins on read, the next pass rewrites
   * the archive copy); nothing can be in neither. Runs off the keep path (startup, day roll).
   * @returns How many records left the workspace.
   * @example const moved = await service.archiveSettled()
   */
  async archiveSettled(): Promise<number> {
    const roll = this.moveSettled()
    this.archiving = roll.catch(() => undefined)
    return roll
  }

  /** Does the two durable steps of {@link archiveSettled}.
   * @example const moved = await this.moveSettled()
   */
  private async moveSettled(): Promise<number> {
    const archive = this.archive
    if (!archive) return 0
    const now = this.now()
    const chosen: {
      completions: Record<string, OfflineCompletion>
      retired: Record<string, RetiredCompletion>
    } = { completions: {}, retired: {} }
    // A shared no-op update scans the cached state without cloning it (the callback only reads).
    await this.file.update(
      (state) => {
        const pending = new Set(
          Object.values(state.outbox).map(
            (entry) => entry.operation.completionId,
          ),
        )
        for (const [id, completion] of Object.entries(state.completions))
          if (isSettledCompletion(completion, pending, now))
            chosen.completions[id] = completion
        for (const [id, record] of Object.entries(state.retiredCompletions))
          if (isSettledRetired(record, now)) chosen.retired[id] = record
        return state
      },
      { shared: true },
    )
    if (
      !Object.keys(chosen.completions).length &&
      !Object.keys(chosen.retired).length
    )
      return 0
    await archive.updateOrInitialize(
      {
        version: 1,
        ownerId: 'device',
        completions: {},
        retiredCompletions: {},
      },
      (current) => {
        const completions = { ...current.completions, ...chosen.completions }
        // A retired record supersedes any stale never-uploaded copy left by an earlier upload.
        for (const id of Object.keys(chosen.retired)) delete completions[id]
        const retiredCompletions = { ...current.retiredCompletions }
        // A late Undo brought this record back; its older retired copy would offer Undo again.
        for (const id of Object.keys(chosen.completions))
          delete retiredCompletions[id]
        return {
          ...current,
          // The newest copy wins if a record was archived before and has changed since.
          completions,
          retiredCompletions: { ...retiredCompletions, ...chosen.retired },
        }
      },
    )
    let moved = 0
    await this.file.update((current) => {
      const pending = new Set(
        Object.values(current.outbox).map(
          (entry) => entry.operation.completionId,
        ),
      )
      const completions = { ...current.completions }
      const retiredCompletions = { ...current.retiredCompletions }
      for (const [id, archived] of Object.entries(chosen.completions)) {
        const live = completions[id]
        // Skip anything that changed or became active since it was archived.
        if (
          live &&
          live.revision === archived.revision &&
          isSettledCompletion(live, pending, now)
        ) {
          delete completions[id]
          moved++
          // Never-uploaded history stays derivable for the next attach (#216 D1).
          if (this.archivedUnsent && uploadKind(archived, []))
            this.archivedUnsent.set(id, archived)
        }
      }
      for (const [id, archived] of Object.entries(chosen.retired)) {
        const live = retiredCompletions[id]
        if (live && live.revision === archived.revision) {
          delete retiredCompletions[id]
          moved++
        }
      }
      if (!moved) return current
      return {
        ...current,
        revision: current.revision + 1,
        completions,
        retiredCompletions,
      }
    })
    this.unarchivedSinceRoll = 0
    return moved
  }

  /**
   * Drops outbox entries that were queued but never offered to the dashboard.
   *
   * Uploads are derived from completion state now, so such an entry (written by an earlier build
   * of this workspace version) is re-derivable; `sent` (uncertain) and `blocked` entries stay
   * for their receipts and for the user's decision (P3). Without such an entry it writes nothing.
   * @returns How many entries were dropped.
   * @example await service.dropDerivableEntries()
   */
  async dropDerivableEntries(): Promise<number> {
    let dropped = 0
    await this.file.update((current) => {
      const queued = Object.keys(current.outbox).filter(
        (id) => current.outbox[id]!.state === 'queued',
      )
      if (!queued.length) return current
      const next = forkWorkspace(current)
      for (const id of queued) delete next.outbox[id]
      dropped = queued.length
      next.revision++
      return next
    })
    return dropped
  }

  /**
   * Reads the archive file. Callers must not change what they get.
   * @returns The stored archive, or null before anything was archived.
   * @throws {@link WorkspaceFileError} when the archive exists but cannot be read.
   * @example const stored = await this.readArchive()
   */
  private async readArchive(): Promise<WorkspaceArchive | null> {
    if (!this.archive) return null
    try {
      // A shared no-op read avoids cloning a multi-year archive.
      return await this.archive.update((current) => current, { shared: true })
    } catch (error) {
      if (error instanceof WorkspaceFileError && error.reason === 'missing')
        return null
      throw error
    }
  }

  /**
   * Finds a completion that only the archive still has, for an Undo, a move or a repeated record.
   * @param command - The completion to change; a command that was applied before needs no search.
   * @returns The archived record, or null when the workspace has it or nothing does.
   * @throws {@link WorkspaceFileError} when the archive is needed and cannot be read.
   * @example const archived = await this.findArchived(command)
   */
  private async findArchived({
    commandId,
    completionId,
  }: {
    commandId: string
    completionId: string
  }): Promise<OfflineCompletion | RetiredCompletion | null> {
    await this.archiving
    const hot = await this.file.update((current) => current, { shared: true })
    if (
      hot.commandReceipts[commandId] ||
      hot.completions[completionId] ||
      hot.retiredCompletions[completionId]
    )
      return null
    const stored = await this.readArchive()
    return (
      stored?.retiredCompletions[completionId] ??
      stored?.completions[completionId] ??
      null
    )
  }

  /**
   * Brings a completion back among the live ones, so the undo command can change it.
   *
   * It does nothing for a live completion, or when no record can be undone; the command then
   * refuses or, for an archived one that is already undone, changes nothing.
   * @param state - The workspace being changed.
   * @param completionId - The completion to undo.
   * @param archived - What {@link findArchived} found.
   * @example this.reviveSettled(state, command.completionId, archived)
   */
  private reviveSettled(
    state: OfflineWorkspace,
    completionId: string,
    archived: OfflineCompletion | RetiredCompletion | null,
  ): void {
    if (state.completions[completionId]) return
    const record = state.retiredCompletions[completionId] ?? archived
    // The dashboard canceled it, so there is nothing to undo here; the command refuses.
    if (!record || (record.cancelled && !record.restored)) return
    if ('lineId' in record) {
      state.completions[completionId] = {
        ...structuredClone(record),
        categoryId: settledCategory(state, record),
      }
    } else if (isUndoable(record) || record.restored) {
      const row = Object.values(state.drafts)
        .flatMap((draft) => draft.rows)
        .find((candidate) => candidate.completionId === completionId)
      state.completions[completionId] = fromRetired(
        completionId,
        record,
        row?.id ?? this.nextId(),
        settledCategory(state, record),
        row !== undefined,
      )
    } else return
    delete state.retiredCompletions[completionId]
    // Today's number was read with this record as the dashboard has it, so a change counts against that.
    const { remote } = state.completions[completionId]
    if (state.checkpoint && remote)
      state.checkpoint.identities[completionId] ??= remote
  }

  /**
   * Lists every completion on this Mac that Undo can put back, newest first.
   *
   * The worker answers Details and the agent tool with it. An archive that cannot be read is left
   * out, so Details stays usable.
   * @param page - How many to skip and how many to return.
   * @returns The page, and how many there are in all.
   * @example const { total, completions } = await service.undoable({ offset: 0, limit: 20 })
   */
  async undoable(page: {
    offset: number
    limit: number
    /** Leaves only the lines that contain this text, in any case. */
    search?: string | undefined
  }): Promise<{
    total: number
    completions: OfflineCompletion[]
  }> {
    await this.archiving
    const stored = await this.readArchive().catch(ignoreDamage)
    const hot = await this.file.update((current) => current, { shared: true })
    // Later sources win: the workspace over the archive, a retired record over a completion.
    const records = new Map<string, OfflineCompletion | RetiredCompletion>()
    for (const source of [
      stored?.completions,
      stored?.retiredCompletions,
      hot.completions,
      hot.retiredCompletions,
    ])
      for (const [id, record] of Object.entries(source ?? {}))
        records.set(id, record)
    const search = page.search?.trim().toLocaleLowerCase() ?? ''
    const undoable = [...records]
      .filter(
        ([, record]) =>
          isUndoable(record) &&
          (record.title ?? '').toLocaleLowerCase().includes(search),
      )
      .sort(
        ([leftId, left], [rightId, right]) =>
          right.completedAt - left.completedAt || (leftId < rightId ? -1 : 1),
      )
    return {
      total: undoable.length,
      completions: undoable
        .slice(page.offset, page.offset + page.limit)
        .map(([id, record]) => {
          const categoryId = settledCategory(hot, record)
          return 'lineId' in record
            ? { ...record, categoryId }
            : fromRetired(id, record, this.nextId(), categoryId)
        }),
    }
  }

  /**
   * Reads the never-uploaded archived records once (see {@link archivedUnsent}).
   *
   * Ids that also live in the workspace or in either retired map are skipped: a stale archive
   * copy is left behind when an upload moved the record back (crash or pending roll), and the
   * workspace always wins on read.
   * @returns The shared map; callers must not mutate its records.
   * @throws {@link WorkspaceFileError} when the archive exists but cannot be read.
   * @example const unsent = await this.loadArchivedUnsent()
   */
  private async loadArchivedUnsent(): Promise<Map<string, OfflineCompletion>> {
    if (this.archivedUnsent) return this.archivedUnsent
    const unsent = new Map<string, OfflineCompletion>()
    const stored = await this.readArchive()
    if (stored) {
      const hot = await this.file.update((current) => current, {
        shared: true,
      })
      for (const [id, completion] of Object.entries(stored.completions))
        if (
          !hot.completions[id] &&
          !hot.retiredCompletions[id] &&
          !stored.retiredCompletions[id] &&
          uploadKind(completion, [])
        )
          unsent.set(id, completion)
    }
    // An archive roll that finished while reading may already have filled the map.
    this.archivedUnsent ??= unsent
    return this.archivedUnsent
  }

  /**
   * How many archived completions still wait for their first upload (0 until the archive was read).
   * Added to the view's waiting count so the footer and the attach progress include archive.
   * @example view.pendingCount + service.archivedPendingCount()
   */
  archivedPendingCount(): number {
    return this.archivedUnsent?.size ?? 0
  }

  /**
   * Whether enough records came back from the archive that a roll should move them out again.
   * @example if (service.needsArchiveRoll()) scheduleArchive()
   */
  needsArchiveRoll(): boolean {
    return this.unarchivedSinceRoll >= ARCHIVE_DRAIN_ROLL_THRESHOLD
  }

  /**
   * Counts every completion still waiting to be sent, archive included (D2/DA4 progress).
   * Read when the user presses Connect so "Sending N keeps…" is the true total.
   * @returns Hot completions needing upload or holding an entry, plus archived unsent ones.
   * @example const total = await service.pendingTotal()
   */
  async pendingTotal(): Promise<number> {
    const archivedUnsent = await this.loadArchivedUnsent()
    const state = await this.file.update((current) => current, { shared: true })
    return waitingCompletionCount(state) + archivedUnsent.size
  }

  /**
   * Lists the work the sync loop can do now: uncertain entries to recover plus how many
   * completions could be frozen and sent (capped at `limit`). Nothing is written (EA3).
   * @param limit - Upper bound for both numbers.
   * @example const { uncertain, sendable } = await service.pendingWork(16)
   */
  async pendingWork(
    limit: number,
  ): Promise<{ uncertain: OutboxEntry[]; sendable: number }> {
    const state = await this.file.update((current) => current, { shared: true })
    const uncertain = Object.values(state.outbox)
      .filter((entry) => entry.state === 'sent')
      .slice(0, limit)
    if (!state.binding) return { uncertain, sendable: 0 }
    const archivedUnsent = await this.loadArchivedUnsent()
    return {
      uncertain,
      sendable: selectUploads(state, archivedUnsent, limit).length,
    }
  }

  /**
   * Derives the next sendable operations from completion state and freezes each wire payload
   * into the outbox in the same transaction that marks it in flight, before any request leaves
   * the process (D1, EA3). Only the bound account can send; a completion whose category has no
   * server id yet is skipped (D4 last bullet). Uncertain entries are returned unchanged so the
   * loop replays their stored bytes.
   * @param accountId - The attached account; anything but the binding's account sends nothing.
   * @param limit - Maximum number of operations in the batch, replays included.
   * @returns Uncertain entries first, then the newly frozen ones, each with its `wire` payload.
   * @example const sent = await service.markSentBatch(accountId, 16)
   */
  async markSentBatch(
    accountId: string,
    limit: number,
  ): Promise<OutboxEntry[]> {
    const probe = await this.file.update((current) => current, { shared: true })
    if (probe.binding?.accountId !== accountId) return []
    const archivedUnsent = await this.loadArchivedUnsent()
    let replay: OutboxEntry[] = []
    const frozen: string[] = []
    const fromArchive: string[] = []
    const state = await this.file.update((current) => {
      const binding = current.binding
      if (binding?.accountId !== accountId) return current
      replay = Object.values(current.outbox)
        .filter((entry) => entry.state === 'sent')
        .slice(0, limit)
      const candidates = selectUploads(
        current,
        archivedUnsent,
        limit - replay.length,
      )
      if (!candidates.length) return current
      // Replace entries, never mutate: the fork shares them with the committed state.
      const next = forkWorkspace(current)
      for (const { completion, kind, archived } of candidates) {
        // A proven-unsent or rejected entry is superseded by the operation frozen now.
        for (const [id, entry] of Object.entries(next.outbox))
          if (
            entry.operation.completionId === completion.id &&
            entry.state !== 'sent'
          )
            delete next.outbox[id]
        const operationId = this.nextId()
        const operation = buildOperation(
          next.deviceId,
          completion,
          kind,
          operationId,
        )
        // Server ids are mapped exactly once here; every retry sends these stored bytes.
        next.outbox[operationId] = {
          state: 'sent',
          operation,
          wire: {
            ...operation,
            categoryId: binding.serverCategoryIds[operation.categoryId]!,
          },
        }
        if (archived) {
          next.completions[completion.id] = completion
          fromArchive.push(completion.id)
        }
        frozen.push(operationId)
      }
      next.revision++
      return next
    })
    // The workspace now owns these records; any archive copy is stale and loses on read.
    for (const id of fromArchive) archivedUnsent.delete(id)
    this.unarchivedSinceRoll += fromArchive.length
    return [...replay, ...frozen.flatMap((id) => state.outbox[id] ?? [])]
  }

  /**
   * Stores all returned receipts with one durable acknowledgement before retiring their work.
   * A late receipt after detach still applies, but only to its own `operationId` (EA16).
   * @param accountId - Must equal the binding's account (C10, P3).
   * @param inputs - Wire receipts with server category ids.
   * @example await service.acceptReceipts(accountId, response.receipts)
   */
  async acceptReceipts(
    accountId: string,
    inputs: unknown[],
  ): Promise<OfflineWorkspace> {
    const receipts = inputs.map((input) =>
      CompletionSyncReceiptSchema.parse(input),
    )
    return this.file.update((current) => {
      if (current.binding?.accountId !== accountId)
        throw new WorkspaceCommandError('command-conflict')
      if (!receipts.some((receipt) => current.outbox[receipt.operationId]))
        return current
      // A fork is enough: applyReceipt replaces the entries it changes.
      const state = forkWorkspace(current)
      for (const receipt of receipts) this.applyReceipt(state, receipt)
      // C22: written with the receipt that leaves nothing sendable.
      if (!this.hasSendableWork(state)) state.binding!.lastSyncedAt = this.now()
      state.revision++
      return state
    })
  }

  /**
   * Whether anything could still be sent: category work, uncertain entries, or derivable keeps
   * (archive included).
   * @example if (!this.hasSendableWork(state)) binding.lastSyncedAt = now
   */
  private hasSendableWork(state: OfflineWorkspace): boolean {
    return hasSendableWork(state, this.archivedUnsent ?? EMPTY_ARCHIVE)
  }

  /** Reduces one receipt without changing an uncertain operation's original payload.
   * @example this.applyReceipt(state, receipt)
   */
  private applyReceipt(
    state: OfflineWorkspace,
    wireReceipt: CompletionSyncReceipt,
  ): void {
    const pending = state.outbox[wireReceipt.operationId]
    if (!pending) return
    if (
      pending.operation.completionId !== wireReceipt.completionId ||
      pending.operation.revision !== wireReceipt.revision
    )
      throw new WorkspaceCommandError('command-conflict')
    let completion = this.completion(state, wireReceipt.completionId)
    const known = completion.remote
    // For a category this Mac does not know yet, the last known one shows the writer that the two differ.
    const toLocal = localProjectionMapper(
      state,
      known?.categoryId ?? completion.categoryId,
    )
    const receipt = {
      ...wireReceipt,
      projection: wireReceipt.projection
        ? toLocal(wireReceipt.projection)
        : null,
    }
    if (
      receipt.projection &&
      receipt.projection.revision >= (completion.remote?.revision ?? 0)
    ) {
      // Replace, never mutate: the receipt commit forks the workspace and shares entries.
      completion = { ...completion, remote: receipt.projection }
      state.completions[completion.id] = completion
    }
    if (receipt.projection?.cancelled && !completion.cancelled) {
      state.outbox[receipt.operationId] = {
        ...pending,
        state: 'blocked',
        receipt,
        failure: 'conflict',
      }
    } else if (receipt.status === 'applied') {
      delete state.outbox[receipt.operationId]
      this.supersedeUnsent(state, completion)
    } else if (
      known &&
      isRefusedByDeletion(state, pending.operation.kind, known, wireReceipt)
    ) {
      delete state.outbox[receipt.operationId]
      this.resendAfterDeletion(state, completion, known)
    } else {
      state.outbox[receipt.operationId] = {
        ...pending,
        state: 'blocked',
        receipt,
        failure: receipt.reason,
      }
      // An explicit repair made during delivery proceeds only after a definite non-conflict result.
      if (
        completion.revision > receipt.revision &&
        receipt.reason !== 'conflict'
      )
        this.supersedeUnsent(state, completion)
    }
  }

  /** Sends an edit again on top of the server's new revision; see {@link isRefusedByDeletion}.
   * @param completion - The task, already with the server's newest copy.
   * @param known - The copy from before the deletion.
   * @example this.resendAfterDeletion(state, completion, known)
   */
  private resendAfterDeletion(
    state: OfflineWorkspace,
    completion: OfflineCompletion,
    known: LocalCompletionProjection,
  ): void {
    const latest = completion.remote ?? known
    // Without its own new category the task follows the deletion; the old one takes no uploads any more.
    if (completion.categoryId === known.categoryId)
      completion.categoryId = latest.categoryId
    completion.revision = Math.max(completion.revision, latest.revision) + 1
    this.supersedeUnsent(state, completion)
  }

  /**
   * Runs the D4 three-way category merge against the attached account's server list.
   * The first call binds the account (name-path match, local default pairs with the server
   * default); every call re-derives the not-yet-sent operations (C19). It defers, changing
   * nothing, while a category operation is still uncertain.
   * @param input - The verified account id/email and the server category list with deletions.
   * @throws {@link WorkspaceCommandError} `command-conflict` when another account is bound (C10).
   * @example await service.reconcileCategories({ accountId, displayEmail, categories, deletions })
   */
  async reconcileCategories(
    input: CategoryMergeInput,
  ): Promise<OfflineWorkspace> {
    return this.file.update((current) => {
      if (current.binding && current.binding.accountId !== input.accountId)
        throw new WorkspaceCommandError('command-conflict')
      const state = structuredClone(current)
      if (!mergeCategories(state, input, this.categoryContext())) return current
      state.revision++
      return state
    })
  }

  /** Clock and id source handed to the pure category modules. */
  private categoryContext(): CategoryContext {
    return {
      now: this.now(),
      nextId: this.nextId,
      archivedUnsent: this.archivedUnsent ?? EMPTY_ARCHIVE,
    }
  }

  /**
   * Lists category work for the sync loop: uncertain entries to recover and sendable queued ones.
   * @example const { uncertain, sendable } = await service.categoryPending(16)
   */
  async categoryPending(limit: number) {
    // A shared no-op read avoids cloning the whole workspace; callers only serialize the entries.
    const state = await this.file.update((current) => current, { shared: true })
    return categoryWork(state, limit)
  }

  /**
   * Freezes and marks category operations in flight in one transaction (EA3, D1).
   * @param accountId - Must be the binding's account.
   * @param operationIds - Candidates from {@link categoryPending}.
   * @returns The entries now in flight, each with its frozen wire payload.
   * @example const sent = await service.markCategorySent(accountId, ids)
   */
  async markCategorySent(accountId: string, operationIds: string[]) {
    const state = await this.file.update((current) => {
      if (current.binding?.accountId !== accountId) return current
      const next = structuredClone(current)
      if (!freezeCategoryBatch(next, operationIds).length) return current
      next.revision++
      return next
    })
    return operationIds.flatMap((id) =>
      state.categoryOutbox[id]?.state === 'sent'
        ? [state.categoryOutbox[id]]
        : [],
    )
  }

  /**
   * Stores category receipts durably, applying each only to its own `operationId` (EA16).
   * @example await service.acceptCategoryReceipts(accountId, response.receipts)
   */
  async acceptCategoryReceipts(
    accountId: string,
    receipts: SyncOutcome[],
  ): Promise<OfflineWorkspace> {
    return this.file.update((current) => {
      if (current.binding?.accountId !== accountId)
        throw new WorkspaceCommandError('command-conflict')
      const categoryReceipts = receipts.flatMap((receipt) =>
        receipt.kind === 'category' &&
        current.categoryOutbox[receipt.operationId]
          ? [receipt]
          : [],
      )
      if (!categoryReceipts.length) return current
      const state = structuredClone(current)
      applyCategoryReceipts(state, categoryReceipts, this.categoryContext())
      state.revision++
      return state
    })
  }

  /**
   * Durably applies a category-outbox edit only while the workspace is still bound to the account.
   * A stale account (signed out or switched meanwhile) leaves the file untouched.
   * @example await this.updateBoundAccount(accountId, (state) => parkOperations(state, ids))
   */
  private async updateBoundAccount(
    accountId: string,
    edit: (state: OfflineWorkspace) => void,
  ): Promise<OfflineWorkspace> {
    return this.file.update((current) => {
      if (current.binding?.accountId !== accountId) return current
      const state = structuredClone(current)
      edit(state)
      state.revision++
      return state
    })
  }

  /** Counts an unanswered receipt lookup for uncertain operations (EA4).
   * @example await service.noteCategoryQuery(accountId, ids)
   */
  async noteCategoryQuery(
    accountId: string,
    operationIds: string[],
  ): Promise<OfflineWorkspace> {
    return this.updateBoundAccount(accountId, (state) =>
      noteReceiptQuery(state, operationIds),
    )
  }

  /** Parks operations a 4xx rejected on their own (E3).
   * @example await service.parkCategory(accountId, ids)
   */
  async parkCategory(
    accountId: string,
    operationIds: string[],
  ): Promise<OfflineWorkspace> {
    return this.updateBoundAccount(accountId, (state) =>
      parkOperations(state, operationIds),
    )
  }

  /** Reads the Sync details page data (rows, History, C34 summary, v1 backups).
   * @example const details = await service.syncDetails()
   */
  async syncDetails() {
    // A shared no-op read avoids cloning the whole workspace; the view is serialized across the worker boundary.
    const state = await this.file.update((current) => current, { shared: true })
    return buildSyncDetails(state)
  }

  /**
   * Records the end of a sync pass with nothing sendable left (C22).
   * @example await service.markSynced(accountId, Date.now())
   */
  async markSynced(accountId: string, at: number): Promise<OfflineWorkspace> {
    return this.file.update((current) => {
      if (current.binding?.accountId !== accountId) return current
      const state = structuredClone(current)
      state.binding!.lastSyncedAt = at
      state.revision++
      return state
    })
  }

  /** Persists a coherent count checkpoint and retires only fully resolved payloads.
   * Undo, delayed clear and uncertain delivery keep their original recovery text alive.
   * Retirement keeps each completion's text on the Mac (C28).
   * @example await service.checkpoint(accountId, expectedRevision, checkpoint)
   */
  async checkpoint(
    accountId: string,
    expectedRevision: number,
    input: unknown,
  ): Promise<OfflineWorkspace> {
    const wire = CountCheckpointSchema.parse(input)
    return this.file.update((current) => {
      if (
        current.revision !== expectedRevision ||
        current.binding?.accountId !== accountId
      )
        return current
      const state = structuredClone(current)
      const toLocal = localProjectionMapper(state, null)
      const identities: NonNullable<
        OfflineWorkspace['checkpoint']
      >['identities'] = {}
      for (const [id, projection] of Object.entries(wire.identities))
        identities[id] = projection ? toLocal(projection) : null
      state.checkpoint = { ...wire, identities }
      const checkpoint = state.checkpoint
      const pending = new Set(
        Object.values(state.outbox).map(
          (entry) => entry.operation.completionId,
        ),
      )
      const conflicts = new Set(
        Object.values(state.outbox)
          .filter((entry) => entry.failure === 'conflict')
          .map((entry) => entry.operation.completionId),
      )
      for (const completion of Object.values(state.completions)) {
        const remote = checkpoint.identities[completion.id]
        const wireCopy = wire.identities[completion.id]
        if (remote && wireCopy && hasServerCategory(state, wireCopy.categoryId))
          refreshRemote(
            completion,
            {
              ...remote,
              // The server can still name a category that was deleted on this Mac a moment ago.
              categoryId: categoryThatTookOver(state, remote.categoryId),
            },
            {
              isWaiting: pending.has(completion.id),
              isConflict: conflicts.has(completion.id),
            },
          )
        if (
          pending.has(completion.id) ||
          (!completion.restored && completion.undoUntil >= this.now()) ||
          (!completion.cancelled &&
            !completion.cleared &&
            completion.clearAfter !== null) ||
          !completion.remote ||
          // A local change the dashboard has not received yet (an Undo, a move) must outlive the
          // checkpoint; retiring now would replace it with the dashboard's older state.
          uploadKind(completion, []) !== null ||
          !remote ||
          remote.revision < completion.remote.revision ||
          // Its category arrives with the next category sync; retired now, it would keep a wrong one for good.
          !hasServerCategory(state, wire.identities[completion.id]!.categoryId)
        )
          continue
        state.retiredCompletions[completion.id] = toRetired(completion, remote)
        delete state.completions[completion.id]
      }
      // Keep the small occurrence link on unchanged visible rows; retiring payloads must not enable duplicate keeps.
      state.revision++
      return state
    })
  }

  /** Finishes due clear-on-complete work after restart without losing an edited occurrence.
   * Called by main's scheduled worker request; the same guarded clear reducer serves UI requests.
   * @example await service.clearDue()
   */
  async clearDue(): Promise<OfflineWorkspace> {
    return this.file.update((current) => {
      const due = Object.values(current.completions).filter(
        (completion) =>
          !completion.cleared &&
          !completion.cancelled &&
          completion.clearAfter !== null &&
          completion.clearAfter <= this.now(),
      )
      if (!due.length) return current
      const state = structuredClone(current)
      for (const completion of due)
        this.clearCompletedLine(state, {
          type: 'clear',
          commandId: this.nextId(),
          completionId: completion.id,
        })
      state.revision++
      return state
    })
  }

  /**
   * Adds the daily lines to their note, once per local day.
   *
   * The worker calls it with the other due work: when the workspace opens, at midnight and at
   * least once a minute. The day is stored with the lines, so a crash or a restart cannot add
   * them twice. A clock that went back does not add them again either.
   * @returns The workspace, unchanged when there was nothing to do.
   * @example await service.addDailyLines()
   */
  async addDailyLines(): Promise<OfflineWorkspace> {
    return this.file.update(
      (current) => {
        // Read here, because midnight can pass while an earlier write finishes.
        const today = this.today()
        const { lines, lastAddedDay } = current.dailyLines
        // Tomorrow's date stays after a trip west; a later one came from a wrong clock.
        const isDone =
          lastAddedDay !== null &&
          lastAddedDay >= today &&
          lastAddedDay <= this.today(1)
        if (!lines.length || isDone) return current
        const state = forkWorkspace(current)
        this.appendDailyLines(state, lines)
        state.dailyLines.lastAddedDay = today
        state.revision++
        return state
      },
      { shared: true },
    )
  }

  /** The current day on this Mac's clock, or a day some days later.
   * @example this.today() // => '2026-12-31'
   */
  private today(daysLater = 0): string {
    return toLocalDayKey(
      new Date(this.now() + daysLater * 24 * 60 * 60 * 1000),
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    )
  }

  /** Puts the missing daily lines at the end of their note, or leaves a note without room alone.
   * @example this.appendDailyLines(state, state.dailyLines.lines)
   */
  private appendDailyLines(state: OfflineWorkspace, lines: string[]): void {
    const categoryId = dailyLinesCategory(state)
    if (categoryId === null) return
    const draft = this.draft(state, categoryId)
    const added = missingDailyLines(draft.rows, lines).map((text) => ({
      id: this.nextId(),
      text,
    }))
    if (!added.length) return
    // An empty note is one empty row; the first line takes its place.
    const isEmpty = draft.rows.length === 1 && draft.rows[0]?.text === ''
    const rows = isEmpty ? added : [...draft.rows, ...added]
    const length = rows.reduce(
      (sum, row) => sum + row.text.length,
      rows.length - 1,
    )
    if (length > getDraftInputLimit(draft)) return
    draft.rows = rows
    draft.revision++
    draft.inputLimit = getDraftInputLimit(draft)
  }

  /** Makes a category for a file that was opened, with the file's text as its note, and selects it.
   * @example this.openFile(state, command)
   */
  private openFile(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'fileOpened' }>,
  ): void {
    this.categoryCreate(state, {
      type: 'categoryCreate',
      commandId: command.commandId,
      categoryId: command.categoryId,
      name: freeCategoryName(state, command.name),
      color: 'blue',
      parentId: null,
    })
    const category = this.liveCategory(state, command.categoryId)
    category.notesOnly = true
    this.unlinkFiles(state, command.unlinkedCategoryIds)
    category.file = { ...command.file, savedRevision: 0 }
    state.drafts[command.categoryId] = {
      revision: 0,
      rows: this.rows(command.text),
    }
  }

  /** Replaces a note with the text of its file and selects it. The replaced text stays under Recovery copies.
   * @example this.loadFile(state, command)
   */
  private loadFile(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'fileLoaded' }>,
  ): void {
    const category = this.noteCategory(state, command.categoryId)
    const draft = this.draft(state, category.id)
    const replaced = draft.rows.map((row) => row.text).join('\n')
    if (replaced !== command.text) {
      if (replaced !== '')
        state.recoveryCopies.push({
          id: this.nextId(),
          categoryId: category.id,
          text: replaced,
          reason: 'Replaced by the text of its file',
          createdAt: this.now(),
        })
      draft.rows = keepRows(draft.rows, this.rows(command.text))
      draft.revision++
    }
    category.file = { ...command.file, savedRevision: draft.revision }
    state.selectedCategoryId = category.id
  }

  /** Remembers which file holds which revision of a note after main wrote it.
   * @example this.linkSavedFile(state, command)
   */
  private linkSavedFile(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'fileSaved' }>,
  ): void {
    this.noteCategory(state, command.categoryId).file = command.file
    this.unlinkFiles(state, command.unlinkedCategoryIds)
  }

  /** Takes a file away from categories whose place another note took.
   * @example this.unlinkFiles(state, command.unlinkedCategoryIds)
   */
  private unlinkFiles(state: OfflineWorkspace, categoryIds: string[]): void {
    for (const category of state.categories)
      if (categoryIds.includes(category.id)) category.file = null
  }

  /** Finds a category that has a note. One that was removed on the Dashboard still has, so it can have a file too.
   * @example const category = this.noteCategory(state, command.categoryId)
   */
  private noteCategory(
    state: OfflineWorkspace,
    categoryId: string,
  ): OfflineWorkspace['categories'][number] {
    const category = state.categories.find(
      (entry) => entry.id === categoryId && !entry.historical,
    )
    if (!category) throw new WorkspaceCommandError('category-unavailable')
    return category
  }

  /** Finds a category the writer can still see.
   * @example const category = this.liveCategory(state, command.categoryId)
   */
  private liveCategory(
    state: OfflineWorkspace,
    categoryId: string,
  ): OfflineWorkspace['categories'][number] {
    const category = state.categories.find(
      (entry) => entry.id === categoryId && !entry.removed && !entry.historical,
    )
    if (!category) throw new WorkspaceCommandError('category-unavailable')
    return category
  }

  /** Saves the daily list and brings today's note up to date with it.
   * @example this.setDailyLines(state, command)
   */
  private setDailyLines(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'dailyLinesSet' }>,
  ): void {
    this.requireActiveCategory(state, command.categoryId)
    const today = this.today()
    const before = state.dailyLines
    const { lastAddedDay } = before
    const lines = uniqueTaskLines(command.lines)
    const isAddedToday =
      lastAddedDay !== null &&
      lastAddedDay >= today &&
      dailyLinesCategory(state) === command.categoryId
    const known = new Set(before.lines.map(getTaskKey))
    state.dailyLines = {
      categoryId: command.categoryId,
      lines,
      // Tomorrow's date stays after a trip west; a later one came from a wrong clock.
      lastAddedDay:
        isAddedToday && lastAddedDay <= this.today(1) ? lastAddedDay : today,
    }
    // Today's lines are in the note already; one that was finished since must not come back.
    this.appendDailyLines(
      state,
      isAddedToday
        ? lines.filter((line) => !known.has(getTaskKey(line)))
        : lines,
    )
  }

  /** Applies a validated discriminated command inside the serialized disk transaction.
   * @param archived - What {@link findArchived} found for the command's completion.
   * @example this.apply(state, command, archived)
   */
  private apply(
    state: OfflineWorkspace,
    command: WorkspaceCommand,
    archived: OfflineCompletion | RetiredCompletion | null,
  ): void {
    if (isCategoryCommand(command)) return this.applyToCategory(state, command)
    switch (command.type) {
      case 'save':
        return this.saveDraft(state, command)
      case 'complete':
        return this.completeLine(state, command)
      case 'recordCompletedTask':
        return this.recordCompletedTask(state, command, archived)
      case 'undo':
        return this.undoCompletion(state, command)
      case 'clear':
        return this.clearCompletedLine(state, command)
      case 'select':
        return this.selectCategory(state, command)
      case 'moveCategory':
        return this.moveCategory(state, command)
      case 'moveCompletion':
        return this.moveCompletion(state, command)
      case 'correctTime':
        return this.correctCompletionTime(state, command)
      case 'correctWords':
        return this.correctCompletionWords(state, command)
      case 'resolveConflict':
        return this.resolveConflict(state, command)
      case 'retrySync':
        return this.retrySync(state, command)
      case 'dailyLinesSet':
        return this.setDailyLines(state, command)
      case 'syncDetailAction':
        return applySyncDetailAction(state, command, this.categoryContext())
      case 'preferences':
        return this.patchPreferences(state, command)
      case 'restoreRecovery':
        return this.restoreRecoveryCopy(state, command)
    }
  }

  /** Applies the commands that manage one category itself, or the file it is linked to.
   * @example this.applyToCategory(state, command)
   */
  private applyToCategory(
    state: OfflineWorkspace,
    command: CategoryCommand,
  ): void {
    switch (command.type) {
      case 'categoryCreate':
        return this.categoryCreate(state, command)
      case 'categoryRename':
        return this.categoryEdit(state, command.categoryId, 'name', command)
      case 'categoryRecolor':
        return this.categoryEdit(state, command.categoryId, 'color', command)
      case 'categoryReparent':
        return this.categoryEdit(
          state,
          command.categoryId,
          'parentLocalId',
          command,
        )
      case 'categorySetNotesOnly':
        return this.categorySetNotesOnly(state, command)
      case 'categoryDelete':
        return this.categoryDelete(state, command)
      case 'fileOpened':
        return this.openFile(state, command)
      case 'fileLoaded':
        return this.loadFile(state, command)
      case 'fileSaved':
        return this.linkSavedFile(state, command)
    }
  }

  /** Records completed work directly in history while preserving the current unfinished draft.
   * A caller that lost the answer can send the same completion again; it stays one completion, also
   * after it was archived, undone or moved.
   * @param archived - What {@link findArchived} found.
   * @example this.recordCompletedTask(state, command, archived)
   */
  private recordCompletedTask(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'recordCompletedTask' }>,
    archived: OfflineCompletion | RetiredCompletion | null,
  ): void {
    const recorded =
      state.completions[command.completionId] ??
      state.retiredCompletions[command.completionId] ??
      archived
    if (recorded) {
      if (
        // Without a named category the first request took the one that was selected then.
        (command.isDefaultCategory ||
          recorded.originalCategoryId === command.categoryId) &&
        recorded.rawText === command.title
      )
        return
      throw new WorkspaceCommandError('command-conflict')
    }
    this.requireActiveCategory(state, command.categoryId)
    const rows = state.drafts[command.categoryId]?.rows
    if (!rows) throw new WorkspaceCommandError('category-unavailable')
    // A directly recorded completion has no visible draft row; Undo can restore its captured text.
    const completion: OfflineCompletion = {
      id: command.completionId,
      categoryId: command.categoryId,
      originalCategoryId: command.categoryId,
      title: command.title,
      rawText: command.title,
      lineId: this.nextId(),
      lineIndex: rows.length,
      previousRowId: rows.at(-1)?.id,
      completedAt: command.completedAt,
      originalCompletedAt: command.completedAt,
      timezone: command.timezone,
      revision: 1,
      undoUntil:
        this.now() + state.preferences.settings.liveEditorToastDurationMs,
      cancelled: false,
      restored: false,
      remote: null,
      clearAfter: null,
      cleared: true,
    }
    state.completions[completion.id] = completion
    this.supersedeUnsent(state, completion)
  }

  /** Applies the save command inside the account's durable transaction.
   * @example this.saveDraft(state, command)
   */
  private saveDraft(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'save' }>,
  ): void {
    const draft = this.draft(state, command.categoryId)

    if (draft.revision !== command.baseRevision)
      throw new WorkspaceCommandError('revision-conflict')

    this.requireValidRows(state, command)

    const previous = new Map(draft.rows.map((row) => [row.id, row]))
    // Where finished lines are cleared, new words in one are a new line, which can be finished too.
    // In a category for notes, "- [x] " is only text, and nothing of a note may leave the Mac.
    const kept =
      state.preferences.settings.liveEditorClearOnComplete ||
      isForNotes(state, command.categoryId)
        ? new Map<string, string>()
        : keptRecords(state, draft.rows, command.rows)
    this.followReplacedRows(state, draft, command)

    draft.rows = command.rows.map((row) => {
      const old = previous.get(row.id)
      return {
        id: row.id,
        text: row.text,
        ...(old?.text === row.text && old.completionId
          ? { completionId: old.completionId }
          : kept.has(row.id)
            ? { completionId: kept.get(row.id)! }
            : {}),
      }
    })
    for (const [lineId, id] of kept) {
      const completion = state.completions[id]
      // An archived one is found by the row, which names it.
      if (completion) state.completions[id] = { ...completion, lineId }
    }

    draft.revision++

    return
  }

  /** Refuses rows that the editor cannot mean: twice the same one, one of another note, or more than fits.
   * @example this.requireValidRows(state, command)
   */
  private requireValidRows(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'save' }>,
  ): void {
    const draft = this.draft(state, command.categoryId)
    const unique = new Set(command.rows.map((row) => row.id))

    const length = command.rows.reduce(
      (sum, row) => sum + row.text.length,
      Math.max(0, command.rows.length - 1),
    )

    if (
      unique.size !== command.rows.length ||
      length > getDraftInputLimit(draft) ||
      command.rows.some((row) => row.text.includes('\n'))
    )
      throw new WorkspaceCommandError('invalid-row')

    for (const [key, other] of Object.entries(state.drafts)) {
      if (
        key !== command.categoryId &&
        other.rows.some((row) => unique.has(row.id))
      )
        throw new WorkspaceCommandError('invalid-row')
    }
  }

  /** Lets records whose neighbors got new words follow them, so that Undo still finds the place of a line that cleared away.
   * @example this.followReplacedRows(state, draft, command)
   */
  private followReplacedRows(
    state: OfflineWorkspace,
    draft: OfflineDraft,
    command: Extract<WorkspaceCommand, { type: 'save' }>,
  ): void {
    const replacements = new Map(
      diffDraftRows(draft.rows, command.rows, draft.revision).flatMap((edit) =>
        edit.removedIds.length === 1 && edit.inserted.length === 1
          ? [[edit.removedIds[0]!, edit.inserted[0]!.id] as const]
          : [],
      ),
    )
    for (const [id, completion] of Object.entries(state.completions)) {
      if (completion.categoryId !== command.categoryId || completion.restored)
        continue
      // A single rewritten occurrence remains a placement anchor, never the captured completion itself.
      const replacement = replacements.get(completion.lineId)
      const nextRowId = replacement
        ? replacement
        : completion.nextRowId
          ? (replacements.get(completion.nextRowId) ?? completion.nextRowId)
          : completion.nextRowId
      const previousRowId = completion.previousRowId
        ? (replacements.get(completion.previousRowId) ??
          completion.previousRowId)
        : completion.previousRowId
      // Replace the entry rather than mutate it: forked states share unchanged records.
      if (
        nextRowId !== completion.nextRowId ||
        previousRowId !== completion.previousRowId
      )
        state.completions[id] = { ...completion, nextRowId, previousRowId }
    }
  }

  /** Applies the complete command inside the account's durable transaction.
   * @example this.completeLine(state, command)
   */
  private completeLine(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'complete' }>,
  ): void {
    const draft = this.draft(state, command.categoryId)

    if (draft.revision !== command.baseRevision)
      throw new WorkspaceCommandError('revision-conflict')

    const index = draft.rows.findIndex((row) => row.id === command.rowId)

    const row = draft.rows[index]

    if (
      !row ||
      row.completionId ||
      state.completions[command.completionId] ||
      state.retiredCompletions[command.completionId]
    )
      throw new WorkspaceCommandError('invalid-row')

    const checkbox = parseCheckboxLine(row.text, index)

    if (!checkbox && !markPlainLineCompleted(row.text, 0))
      throw new WorkspaceCommandError('invalid-row')

    // Keep mode leaves finished rows struck in place; completing one again is a refused no-op.
    if (
      checkbox?.checked &&
      !state.preferences.settings.liveEditorClearOnComplete
    )
      throw new WorkspaceCommandError('finished-line')

    const title = normalizeCompletedTitle(checkbox?.title ?? row.text)

    if (!title) throw new WorkspaceCommandError('invalid-row')

    const settings = state.preferences.settings

    const now = this.now()

    const completion: OfflineCompletion = {
      id: command.completionId,
      categoryId: command.categoryId,
      originalCategoryId: command.categoryId,
      title,
      rawText: row.text,
      lineId: row.id,
      lineIndex: index,
      previousRowId: draft.rows[index - 1]?.id,
      nextRowId: draft.rows[index + 1]?.id,
      completedAt: command.completedAt,
      originalCompletedAt: command.completedAt,
      timezone: command.timezone,
      revision: 1,
      undoUntil: now + settings.liveEditorToastDurationMs,
      cancelled: false,
      restored: false,
      remote: null,
      clearAfter: settings.liveEditorClearOnComplete
        ? now +
          Math.min(
            settings.liveEditorClearDelayMs,
            settings.liveEditorToastDurationMs,
          )
        : null,
      cleared: false,
    }

    state.completions[completion.id] = completion

    row.text = checkedText(completion.rawText)

    row.completionId = completion.id

    if (completion.clearAfter !== null && completion.clearAfter <= now) {
      this.removeCompletedRow(state, draft, index)
      completion.cleared = true
    }

    draft.revision++

    this.supersedeUnsent(state, completion)

    return
  }

  /** Preserves other Undo positions when immediate or delayed clearing removes a known occurrence.
   * Called by {@link completeLine} and {@link clearCompletedLine} inside their transaction.
   * User-deleted anchors are not guessed; only this exact automatic removal has known neighbors.
   * @example this.removeCompletedRow(state, draft, index)
   */
  private removeCompletedRow(
    state: OfflineWorkspace,
    draft: OfflineDraft,
    index: number,
  ): void {
    const removed = draft.rows[index]!
    const previous = draft.rows[index - 1]?.id
    const next = draft.rows[index + 1]?.id
    for (const [id, completion] of Object.entries(state.completions)) {
      // Retarget references before deleting the row so a later completion cannot erase an earlier Undo anchor.
      const retargetPrevious = completion.previousRowId === removed.id
      const retargetNext = completion.nextRowId === removed.id
      // Replace the entry rather than mutate it: forked states share unchanged records.
      if (retargetPrevious || retargetNext)
        state.completions[id] = {
          ...completion,
          ...(retargetPrevious ? { previousRowId: previous } : {}),
          ...(retargetNext ? { nextRowId: next } : {}),
        }
    }
    draft.rows.splice(index, 1)
  }

  /**
   * Makes a restored line the anchor of the cleared lines that stood beside it.
   *
   * {@link removeCompletedRow} gave all cleared lines in a row the same line above and below. Without this,
   * several Undos would put each line on the wrong side of the one before it.
   * Of two lines with the same number the one that was finished first stood above.
   * @param restoredRowId - The new row of the restored line.
   * @example this.anchorNeighbors(state, completion, restored.id)
   */
  private anchorNeighbors(
    state: OfflineWorkspace,
    completion: OfflineCompletion,
    restoredRowId: string,
  ): void {
    for (const [id, other] of Object.entries(state.completions)) {
      if (
        id === completion.id ||
        !other.cleared ||
        other.restored ||
        other.categoryId !== completion.categoryId
      )
        continue
      const stoodAbove =
        other.lineIndex < completion.lineIndex ||
        (other.lineIndex === completion.lineIndex &&
          other.completedAt <= completion.completedAt)
      // Replace the entry rather than mutate it: forked states share unchanged records.
      if (stoodAbove && other.nextRowId === completion.nextRowId)
        state.completions[id] = { ...other, nextRowId: restoredRowId }
      if (!stoodAbove && other.previousRowId === completion.previousRowId)
        state.completions[id] = { ...other, previousRowId: restoredRowId }
    }
  }

  /** Restores one captured occurrence without replacing an edited or identical neighboring line.
   * Undo and an explicit cancelled-conflict repair share this preservation boundary.
   * Uses surviving occurrence identities after edits, category merges and restart;
   * an old numeric position cannot identify the same writing context.
   * @example this.restoreCapturedRow(state, draft, completion)
   */
  private restoreCapturedRow(
    state: OfflineWorkspace,
    draft: OfflineDraft,
    completion: OfflineCompletion,
  ): void {
    // The row names its completion, also after its words were corrected.
    const named = draft.rows.findIndex(
      (item) => item.completionId === completion.id,
    )
    const occurrence =
      named >= 0
        ? named
        : draft.rows.findIndex((item) => item.id === completion.lineId)
    const row = draft.rows[occurrence]

    if (row?.completionId === completion.id) {
      row.text = openedText(row.text, completion.rawText)
      completion.lineId = row.id
      delete row.completionId
    } else if (
      // The writer opened it again already, so nothing is missing.
      row === undefined ||
      row.completionId !== undefined ||
      row.text !== completion.rawText
    ) {
      const next = draft.rows.findIndex(
        (item) => item.id === completion.nextRowId,
      )
      const previous = draft.rows.findIndex(
        (item) => item.id === completion.previousRowId,
      )
      // Moves retain row IDs, so neighbors still resolve in the effective destination.
      const index =
        occurrence >= 0
          ? occurrence
          : next >= 0
            ? next
            : previous >= 0
              ? previous + 1
              : draft.rows.length
      const restored = { id: this.nextId(), text: completion.rawText }
      // An empty note is one empty row, which would stay above the line as a gap.
      const isEmptyNote = draft.rows.length === 1 && draft.rows[0]?.text === ''
      if (isEmptyNote) draft.rows = [restored]
      else draft.rows.splice(index, 0, restored)
      // The old line can still be in another note with new text; the worker names the note with this one.
      completion.lineId = restored.id
      this.anchorNeighbors(state, completion, restored.id)
    }
  }

  /** Applies the undo command inside the account's durable transaction.
   * @example this.undoCompletion(state, command)
   */
  private undoCompletion(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'undo' }>,
  ): void {
    const completion = this.completion(state, command.completionId)

    if (completion.restored) return

    // The dashboard canceled it, so its text was given up there; see {@link reviveSettled}.
    if (completion.cancelled)
      throw new WorkspaceCommandError('record-unavailable')

    // Both versions are given up here, so the text that only the other one has stays under Recovery copies.
    if (
      completion.remote &&
      completion.remote.title !== completion.title &&
      this.hasOpenConflict(state, completion)
    )
      this.keepAlternative(state, completion, completion.remote.title)

    const draft = this.noteOf(state, completion)

    this.restoreCapturedRow(state, draft, completion)

    // A category that the old format lost has no place on the dashboard, and the cancellation would wait forever.
    completion.categoryId = openCategory(
      state,
      settledCategory(state, completion),
    )

    completion.cancelled = true

    completion.restored = true

    completion.revision =
      Math.max(completion.revision, completion.remote?.revision ?? 0) + 1

    draft.revision++

    this.supersedeUnsent(state, completion)

    return
  }

  /** Applies the clear command inside the account's durable transaction.
   * @example this.clearCompletedLine(state, command)
   */
  private clearCompletedLine(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'clear' }>,
  ): void {
    const completion = this.completion(state, command.completionId)

    // An explicit clear always removes the line; {@link clearDue} is the only caller that paces by clearAfter.
    if (completion.cleared || completion.cancelled) return

    const draft = this.noteOf(state, completion)

    const index = draft.rows.findIndex(
      (row) =>
        row.id === completion.lineId &&
        row.completionId === completion.id &&
        row.text === checkedText(completion.rawText),
    )

    if (index !== -1) {
      this.removeCompletedRow(state, draft, index)
      draft.revision++
    }

    completion.cleared = true

    return
  }

  /** Applies the select command inside the account's durable transaction.
   * @example this.selectCategory(state, command)
   */
  private selectCategory(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'select' }>,
  ): void {
    this.draft(state, command.categoryId)

    state.selectedCategoryId = command.categoryId

    return
  }

  /** Applies the moveCategory command inside the account's durable transaction.
   * @example this.moveCategory(state, command)
   */
  private moveCategory(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'moveCategory' }>,
  ): void {
    const source = command.sourceId

    const destination = effectiveCategory(state, command.destinationId)

    // Done already, for example by a request whose answer was lost.
    if (effectiveCategory(state, source) === destination) return

    // One that is in use, also one that took over the source, would go with all of its writing.
    const isGone = state.categories.some(
      (category) =>
        category.id === source && (category.removed || category.historical),
    )

    if (!isGone) throw new WorkspaceCommandError('category-unavailable')

    // A migration placeholder is hidden from the editor, so writing moved there would vanish.
    const targetCategory = state.categories.find(
      (category) =>
        category.id === destination &&
        !category.removed &&
        !category.historical,
    )

    if (!targetCategory) throw new WorkspaceCommandError('category-unavailable')

    this.retireCategory(state, source, destination)
  }

  /**
   * Moves a category's writing and records into its destination and removes it from the list.
   * Shared by the confirmed move of a removed category and the local delete (D4).
   * @example this.retireCategory(state, sourceId, destinationId)
   */
  private retireCategory(
    state: OfflineWorkspace,
    source: string,
    destination: string,
  ): void {
    const from = this.draft(state, source)

    const to = this.draft(state, destination)

    // Retiring a shortened source also transfers its retained absolute editing allowance.
    to.inputLimit = Math.max(getDraftInputLimit(to), getDraftInputLimit(from))

    // A blank separator retains both complete documents and every occurrence identity.
    if (from.rows.some((row) => row.text.length > 0)) {
      if (to.rows.some((row) => row.text.length > 0))
        to.rows.push({ id: this.nextId(), text: '' })
      else to.rows = []
      to.rows.push(...from.rows)
      to.revision++
    }

    state.categoryMoves[source] = destination

    delete state.drafts[source]

    state.categories = state.categories.filter(
      (category) => category.id !== source,
    )

    if (state.selectedCategoryId === source)
      state.selectedCategoryId = destination

    for (const completion of Object.values(state.completions)) {
      if (completion.categoryId !== source) continue
      completion.categoryId = destination
      // The versions are still to be compared; a new revision would send this one unseen.
      if (this.hasOpenConflict(state, completion)) continue
      completion.revision =
        Math.max(completion.revision, completion.remote?.revision ?? 0) + 1
      this.supersedeUnsent(state, completion)
    }

    return
  }

  /** Judges a local category edit with the shared validator; refusals are definite, never storage errors (C5).
   * @returns The normalized name for create/rename.
   * @example const name = this.judgeCategory(state, { type: 'create', name, parentId })
   */
  private judgeCategory(
    state: OfflineWorkspace,
    action: CategoryAction<string>,
  ): string | undefined {
    const verdict = validateCategoryAction(state.categories, action)
    if (!verdict.ok)
      throw new WorkspaceCommandError(verdict.reason, verdict.childName)
    return verdict.name
  }

  /** Creates a local category offline and selects it (D4, DA8; restores the step 3 auto-select).
   * @example this.categoryCreate(state, command)
   */
  private categoryCreate(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'categoryCreate' }>,
  ): void {
    if (state.categories.some((category) => category.id === command.categoryId))
      throw new WorkspaceCommandError('command-conflict')
    const name = this.judgeCategory(state, {
      type: 'create',
      name: command.name,
      parentId: command.parentId,
    })
    state.categories.push({
      id: command.categoryId,
      name: name ?? command.name,
      color: command.color,
      isDefault: false,
      parentId: command.parentId,
      removed: false,
      historical: false,
      notesOnly: command.notesOnly ?? false,
      file: null,
      fieldRevisions: { name: 1, color: 1, parentLocalId: 1 },
    })
    state.drafts[command.categoryId] = { revision: 0, rows: this.rows('') }
    state.selectedCategoryId = command.categoryId
  }

  /** Renames, recolors or reparents a local category; a new edit clears that field's declined marker (C18).
   * @example this.categoryEdit(state, id, 'name', command)
   */
  private categoryEdit(
    state: OfflineWorkspace,
    categoryId: string,
    field: 'name' | 'color' | 'parentLocalId',
    command: Extract<
      WorkspaceCommand,
      { type: 'categoryRename' | 'categoryRecolor' | 'categoryReparent' }
    >,
  ): void {
    const category = state.categories.find(
      (entry) => entry.id === categoryId && !entry.removed,
    )
    if (!category) throw new WorkspaceCommandError('category-unavailable')
    if (command.type === 'categoryRename') {
      const name = this.judgeCategory(state, {
        type: 'rename',
        id: categoryId,
        name: command.name,
      })
      if (name === category.name) return
      category.name = name ?? command.name
    } else if (command.type === 'categoryRecolor') {
      this.judgeCategory(state, { type: 'recolor', id: categoryId })
      if (command.color === category.color) return
      category.color = command.color
    } else {
      this.judgeCategory(state, {
        type: 'reparent',
        id: categoryId,
        parentId: command.parentId,
      })
      if (command.parentId === category.parentId) return
      category.parentId = command.parentId
    }
    category.fieldRevisions[field]++
    if (state.binding) {
      clearMarker(state.binding, categoryId, field)
      clearMarker(state.binding, categoryId, 'create')
    }
  }

  /** Marks a category as one for notes, or back. This Mac only, so no synced field changes.
   * @example this.categorySetNotesOnly(state, command)
   */
  private categorySetNotesOnly(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'categorySetNotesOnly' }>,
  ): void {
    this.liveCategory(state, command.categoryId).notesOnly = command.notesOnly
  }

  /** Deletes a local category offline: children become roots, writing and records move to the destination (D4, EA8).
   * @example this.categoryDelete(state, command)
   */
  private categoryDelete(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'categoryDelete' }>,
  ): void {
    const destination = effectiveCategory(state, command.destinationId)
    this.judgeCategory(state, {
      type: 'delete',
      id: command.categoryId,
      destinationId: destination,
    })
    for (const child of state.categories)
      if (child.parentId === command.categoryId) child.parentId = null
    if (state.binding) delete state.binding.declined[command.categoryId]
    this.retireCategory(state, command.categoryId, destination)
  }

  /**
   * Finds the note a completion belongs to: the one that still shows its finished line, or else
   * the one of its category. They differ after {@link moveCompletion}, which moves only the record.
   * @example const draft = this.noteOf(state, completion)
   */
  private noteOf(
    state: OfflineWorkspace,
    completion: OfflineCompletion,
  ): OfflineDraft {
    const shownIn = Object.entries(state.drafts).find(
      ([categoryId, draft]) =>
        openCategory(state, categoryId) === categoryId &&
        draft.rows.some((row) => row.completionId === completion.id),
    )?.[0]
    return this.draft(
      state,
      shownIn ??
        openCategory(state, effectiveCategory(state, completion.categoryId)),
    )
  }

  /** Gives one completion another category. A finished line that is still visible stays where it is.
   * @example this.moveCompletion(state, command)
   */
  private moveCompletion(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'moveCompletion' }>,
  ): void {
    this.requireActiveCategory(state, command.categoryId)
    const completion = this.completion(state, command.completionId)
    // An undone completion counts nowhere, so it has no category to correct.
    if (completion.cancelled)
      throw new WorkspaceCommandError('record-unavailable')
    const isRefused = Object.values(state.outbox).some(
      ({ operation, failure }) =>
        operation.completionId === completion.id &&
        failure === 'category-removed',
    )
    // Choosing the category it is in now sends a refused task again.
    if (
      effectiveCategory(state, completion.categoryId) === command.categoryId &&
      !isRefused
    )
      return
    this.requireNoConflict(state, completion)
    completion.categoryId = command.categoryId
    completion.revision =
      Math.max(completion.revision, completion.remote?.revision ?? 0) + 1
    this.supersedeUnsent(state, completion)
  }

  /** Refuses to change a task whose two versions still have to be compared.
   * The change would drop the conflict, and the next upload would replace the dashboard's version unseen.
   * @example this.requireNoConflict(state, completion)
   */
  private requireNoConflict(
    state: OfflineWorkspace,
    completion: OfflineCompletion,
  ): void {
    if (this.hasOpenConflict(state, completion))
      throw new WorkspaceCommandError('conflict-open')
  }

  /** Whether the writer still has to choose between two versions of a task.
   * Without the dashboard's version there is nothing to compare, so the task can be changed.
   * @example if (this.hasOpenConflict(state, completion)) return
   */
  private hasOpenConflict(
    state: OfflineWorkspace,
    completion: OfflineCompletion,
  ): boolean {
    return (
      completion.remote !== null &&
      Object.values(state.outbox).some(
        ({ operation, failure }) =>
          operation.completionId === completion.id && failure === 'conflict',
      )
    )
  }

  /** Applies the correctTime command inside the account's durable transaction.
   * @example this.correctCompletionTime(state, command)
   */
  private correctCompletionTime(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'correctTime' }>,
  ): void {
    const completion = this.completion(state, command.completionId)

    this.requireNoConflict(state, completion)

    completion.completedAt = command.completedAt

    completion.revision =
      Math.max(completion.revision, completion.remote?.revision ?? 0) + 1

    this.supersedeUnsent(state, completion)

    return
  }

  /** Gives a record the words that its line has in the note now; its time and its day stay.
   * LiveEditor asks for it when the caret leaves a corrected line, so no half-typed word gets here.
   * @example this.correctCompletionWords(state, command)
   */
  private correctCompletionWords(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'correctWords' }>,
  ): void {
    const completion = this.completion(state, command.completionId)
    const [noteId, row] =
      Object.entries(state.drafts)
        .flatMap(([id, { rows }]) => rows.map((each) => [id, each] as const))
        .find(([, { completionId }]) => completionId === completion.id) ?? []
    const words = row && parseCheckboxLine(row.text, 0)
    if (
      !row ||
      !words?.checked ||
      completion.cancelled ||
      isForNotes(state, noteId!)
    )
      throw new WorkspaceCommandError('record-unavailable')
    this.requireNoConflict(state, completion)
    const title = normalizeCompletedTitle(words.title)
    completion.rawText = openedText(row.text, completion.rawText)
    // It waited to be cleared before the writer chose to keep finished lines, and now it has new words.
    completion.clearAfter = null
    if (title === completion.title) return
    completion.title = title
    completion.revision =
      Math.max(completion.revision, completion.remote?.revision ?? 0) + 1
    this.supersedeUnsent(state, completion)
  }

  /** Applies the resolveConflict command inside the account's durable transaction.
   * @example this.resolveConflict(state, command)
   */
  private resolveConflict(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'resolveConflict' }>,
  ): void {
    const completion = this.completion(state, command.completionId)

    const remote = completion.remote
    if (
      completion.revision !== command.expectedLocalRevision ||
      remote?.revision !== command.expectedRemoteRevision ||
      // The name of a category can arrive after the revision that moved the task there.
      (command.expectedRemoteCategoryId !== undefined &&
        remote.categoryId !== command.expectedRemoteCategoryId)
    )
      throw new WorkspaceCommandError('revision-conflict')

    if (
      !remote ||
      !Object.values(state.outbox).some(
        (entry) =>
          entry.operation.completionId === completion.id &&
          entry.failure === 'conflict',
      )
    )
      throw new WorkspaceCommandError('conflict-unavailable')

    this.keepAlternative(
      state,
      completion,
      command.choice === 'server' ? completion.rawText : remote.title,
    )

    if (remote.cancelled && command.choice === 'local') {
      // Restore writing for a deliberate new Keep; never resurrect the cancelled identity.
      const draft = this.noteOf(state, completion)
      if (!completion.restored)
        this.restoreCapturedRow(state, draft, completion)
      draft.revision++
      completion.restored = true
    }

    if (command.choice === 'server' || remote.cancelled) {
      completion.categoryId = remote.categoryId
      completion.title = remote.title
      completion.completedAt = remote.completedAt
      completion.cancelled = remote.cancelled
      if (completion.restored && !remote.cancelled)
        this.takeBackUndo(state, completion)
      completion.revision = remote.revision
      for (const [id, entry] of Object.entries(state.outbox))
        if (
          entry.operation.completionId === completion.id &&
          entry.state !== 'sent'
        )
          delete state.outbox[id]
    } else {
      completion.revision = Math.max(completion.revision, remote.revision) + 1
      this.supersedeUnsent(state, completion)
    }

    return
  }

  /** Makes the line of an undone task a finished one again, because the task counts again.
   * A line that was edited since is the writer's; the next Undo then adds the captured one.
   * @example this.takeBackUndo(state, completion)
   */
  private takeBackUndo(
    state: OfflineWorkspace,
    completion: OfflineCompletion,
  ): void {
    completion.restored = false
    // A move leaves the line in the note it was written in.
    for (const draft of Object.values(state.drafts)) {
      const row = draft.rows.find((item) => item.id === completion.lineId)
      if (!row || row.completionId || row.text !== completion.rawText) continue
      row.text = checkedText(completion.rawText)
      row.completionId = completion.id
      completion.cleared = false
      draft.revision++
    }
  }

  /** Keeps the text of the version that was not chosen under Recovery copies.
   * @example this.keepAlternative(state, completion, remote.title)
   */
  private keepAlternative(
    state: OfflineWorkspace,
    completion: OfflineCompletion,
    text: string,
  ): void {
    state.recoveryCopies.push({
      id: this.nextId(),
      categoryId: completion.categoryId,
      text,
      reason: 'Conflict alternative',
      createdAt: this.now(),
    })
  }

  /** Requeues only a definitely rejected dependency after an explicit retry; uncertain deliveries stay immutable.
   * @example this.retrySync(state, command)
   */
  private retrySync(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'retrySync' }>,
  ): void {
    const completion = this.completion(state, command.completionId)
    const entries = Object.values(state.outbox).filter(
      (entry) => entry.operation.completionId === completion.id,
    )
    const rejected = entries.find(
      (entry) =>
        entry.state === 'blocked' &&
        entry.failure === 'dependency' &&
        entry.receipt?.status === 'rejected',
    )
    if (
      !rejected ||
      entries.some((entry) => entry.state === 'sent') ||
      completion.remote?.cancelled
    )
      throw new WorkspaceCommandError('conflict-unavailable')
    completion.remote = rejected.receipt!.projection
    completion.revision =
      Math.max(completion.revision, completion.remote?.revision ?? 0) + 1
    this.supersedeUnsent(state, completion)
  }

  /** Appends an explicitly selected recovery copy once, preserving newer destination writing.
   * @example this.restoreRecoveryCopy(state, command)
   */
  private restoreRecoveryCopy(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'restoreRecovery' }>,
  ): void {
    const copy = state.recoveryCopies.find(
      (entry) => entry.id === command.copyId,
    )
    if (!copy) throw new WorkspaceCommandError('record-unavailable')
    if (copy.restoredTo !== undefined) return
    const destination = effectiveCategory(state, command.destinationId)
    // Restoring into a hidden migration placeholder would lose the writing from view again.
    if (
      !state.categories.some(
        (category) =>
          category.id === destination &&
          !category.removed &&
          !category.historical,
      )
    )
      throw new WorkspaceCommandError('category-unavailable')
    const draft = this.draft(state, destination)
    if (draft.rows.some((row) => row.text.length > 0))
      draft.rows.push({ id: this.nextId(), text: '' })
    else draft.rows = []
    draft.rows.push(...this.rows(copy.text))
    draft.revision++
    copy.restoredTo = destination
  }

  /** Applies the preferences command inside the account's durable transaction.
   * @example this.patchPreferences(state, command)
   */
  private patchPreferences(
    state: OfflineWorkspace,
    command: Extract<WorkspaceCommand, { type: 'preferences' }>,
  ): void {
    if (state.preferences.revision !== command.expectedRevision)
      throw new WorkspaceCommandError('revision-conflict')

    Object.assign(state.preferences.settings, command.patch)

    if (command.theme !== undefined) state.preferences.theme = command.theme

    state.preferences.revision++

    return
  }

  /**
   * Drops proven-unsent or rejected entries that a newer revision of the completion supersedes.
   *
   * It no longer creates an operation: upload work is derived from completion state and frozen
   * only when first marked in flight ({@link markSentBatch}), so keeping or editing while
   * detached leaves the outbox untouched (#216 D1 local-only gate). Sent bytes stay for
   * receipt lookup and are never changed (EA3).
   * @example this.supersedeUnsent(state, completion)
   */
  private supersedeUnsent(
    state: OfflineWorkspace,
    completion: OfflineCompletion,
  ): void {
    const entries = Object.entries(state.outbox).filter(
      ([, entry]) => entry.operation.completionId === completion.id,
    )
    if (
      entries.some(
        ([, entry]) => entry.operation.revision === completion.revision,
      ) ||
      (entries.some(([, entry]) => entry.state === 'sent') &&
        !completion.cancelled) ||
      (completion.remote?.revision ?? 0) >= completion.revision
    )
      return
    for (const [id, entry] of entries) {
      if (entry.state !== 'sent') delete state.outbox[id]
    }
  }

  /** Resolves an accessible draft; retired sources require the caller's explicit rebase.
   * @example const draft = this.draft(state, categoryId)
   */
  private draft(state: OfflineWorkspace, categoryId: string): OfflineDraft {
    const draft = state.drafts[categoryId]
    if (
      !draft ||
      !state.categories.some((category) => category.id === categoryId)
    )
      throw new WorkspaceCommandError('category-unavailable')
    // Capture an older document's allowance before a reducer can shorten its rows.
    draft.inputLimit = getDraftInputLimit(draft)
    return draft
  }

  /** Rejects unknown identities instead of creating orphan Undo operations.
   * @example const item = this.completion(state, completionId)
   */
  private completion(
    state: OfflineWorkspace,
    completionId: string,
  ): OfflineCompletion {
    const completion = state.completions[completionId]
    if (!completion) throw new WorkspaceCommandError('record-unavailable')
    return completion
  }

  /** Allocates a distinct identity for each raw line, including equal titles and empty rows.
   * @example const rows = this.rows('one\ntwo')
   */
  private rows(text: string): DraftRow[] {
    return text.split('\n').map((line) => ({ id: this.nextId(), text: line }))
  }
}

/**
 * Brings the dashboard's copy of a task up to date at the end of a sync.
 *
 * A receipt can name a category that arrives only with the next category sync. Until then the last
 * known one stands in for it, and "Compare versions" would go on showing that name.
 * @param completion - The task on this Mac; changed in place.
 * @param latest - The dashboard's copy, in a category this Mac knows.
 * @param edit - Whether an edit of this task waits, and whether the writer has to decide about it.
 * @example refreshRemote(completion, latest, { isWaiting: true, isConflict: false })
 */
function refreshRemote(
  completion: OfflineCompletion,
  latest: LocalCompletionProjection,
  edit: { isWaiting: boolean; isConflict: boolean },
): void {
  const known = completion.remote
  if (!known || latest.revision < known.revision) return
  // The writer compares with this copy, so it is the newest one there is.
  if (edit.isConflict) {
    completion.remote = latest
    return
  }
  // Within one revision the dashboard never changes the category, so a difference is a guess.
  if (
    latest.revision !== known.revision ||
    latest.categoryId === known.categoryId
  )
    return
  // While an edit waits, the task's own category is the writer's choice.
  if (!edit.isWaiting && completion.categoryId === known.categoryId)
    completion.categoryId = latest.categoryId
  completion.remote = latest
}

/** Whether this Mac has a local category for one of the dashboard's.
 * @example hasServerCategory(state, projection.categoryId)
 */
function hasServerCategory(state: OfflineWorkspace, serverId: number): boolean {
  return Object.values(state.binding?.serverCategoryIds ?? {}).includes(
    serverId,
  )
}

/**
 * Builds the server -> local projection mapper from the binding's reverse id map.
 * An id the binding does not know keeps `fallbackCategoryId`, or the first local id, so a
 * receipt never fails to apply just because a category was unbound meanwhile.
 * @example const toLocal = localProjectionMapper(state, completion.categoryId)
 */
function localProjectionMapper(
  state: OfflineWorkspace,
  fallbackCategoryId: string | null,
): (projection: CompletionProjection) => LocalCompletionProjection {
  const reverse = new Map(
    Object.entries(state.binding?.serverCategoryIds ?? {}).map(
      ([localId, serverId]) => [serverId, localId] as const,
    ),
  )
  const fallback = fallbackCategoryId ?? state.selectedCategoryId
  return (projection) => ({
    ...projection,
    categoryId: reverse.get(projection.categoryId) ?? fallback,
  })
}

/** Reuses the editor's established checkbox grammar for durable completion/Undo.
 * @example checkedText('Write release notes')
 */
function checkedText(raw: string): string {
  const parsed = parseCheckboxLine(raw, 0)
  if (parsed) return setCheckboxStateAtLine(raw, 0, true)
  return markPlainLineCompleted(raw, 0)?.text ?? raw
}

/** Whether nothing is finished in a category; its text then stays on this Mac, also what looks like a finished line.
 * @example isForNotes(state, command.categoryId) // => true for a file or a diary
 */
const isForNotes = (state: OfflineWorkspace, categoryId: string): boolean =>
  state.categories.some(({ id, notesOnly }) => id === categoryId && notesOnly)

/** Gives the text that a finished row had before it was finished, with the words it has now.
 * Finishing a line takes the spaces around its words away. They are only in the raw text, so they come back from
 * there, except where the writer has typed new ones. Asking again with the result changes nothing.
 * @param raw - What was written when the line was finished.
 * @example openedText('- [x] Pay the rent', '  Pay teh rent') // => '  Pay the rent'
 * @example openedText('- [x] Pay the rent', '- [ ] Pay teh rent') // => '- [ ] Pay the rent'
 */
function openedText(row: string, raw: string): string {
  if (row === checkedText(raw)) return raw
  const markStart = row.indexOf('- [x] ')
  const indent = row.slice(0, markStart)
  const written = outerSpaces(row.slice(markStart + '- [x] '.length))
  const checkbox = parseCheckboxLine(raw, 0)
  // The words of a plain line can look like a checkbox themselves, after a correction.
  if (!checkbox || written.words === raw.trim()) {
    const old = outerSpaces(raw)
    return (
      (indent + written.before || old.before) +
      written.words +
      (written.after || old.after)
    )
  }
  // A line that was typed with its mark opens without it, as any other one. Its indentation stays when it is finished.
  const old = outerSpaces(
    raw.slice(checkbox.leadingWhitespace.length + '- [ ] '.length),
  )
  return `${indent}- [ ] ${written.before || old.before}${written.words}${written.after || old.after}`
}

/** Splits a text from the spaces around it.
 * @example outerSpaces('  Tea ') // => { before: '  ', words: 'Tea', after: ' ' }
 */
function outerSpaces(text: string): {
  before: string
  words: string
  after: string
} {
  const words = text.trim()
  const start = text.indexOf(words)
  return {
    before: text.slice(0, start),
    words,
    after: text.slice(start + words.length),
  }
}

/**
 * Finds the new rows of a save that are finished lines with a record, also after their words changed.
 *
 * The editor names the completion of such a row. The name counts for a finished row that goes away in the same
 * save, and for a line that was away for a while and returns with its words, as after Command+Z. A record that
 * another row has, that was undone or that says something else stays as it is.
 * @returns The completions by the new id of their row.
 * @example keptRecords(state, draft.rows, command.rows).get(row.id)
 */
function keptRecords(
  state: OfflineWorkspace,
  before: OfflineDraft['rows'],
  after: OfflineDraft['rows'],
): Map<string, string> {
  const named = after.filter(({ completionId }) => completionId)
  const records = new Map<string, string>()
  if (named.length === 0) return records
  const stays = new Map(after.map(({ id, text }) => [id, text]))
  const gone = new Set<string>()
  const taken = new Set<string>()
  for (const { rows } of Object.values(state.drafts))
    for (const { id, text, completionId } of rows) {
      if (!completionId) continue
      const isGone = rows === before && stays.get(id) !== text
      if (isGone) gone.add(completionId)
      else taken.add(completionId)
    }
  for (const { id, text, completionId } of named) {
    if (!completionId || taken.has(completionId)) continue
    if (!readLineMark(text)?.isFinished) continue
    if (!gone.has(completionId)) {
      const record =
        state.completions[completionId] ??
        state.retiredCompletions[completionId]
      // One that is only in the archive cannot be compared here, and the editor had it on a row before.
      if (record && (record.cancelled || !hasWordsOf(text, record.rawText)))
        continue
    }
    records.set(id, completionId)
    // One record belongs to one row.
    taken.add(completionId)
  }
  return records
}

/** Tells whether a finished row still has the words that its record was made of or corrected to.
 * @example hasWordsOf('- [x] Pay the rent', 'Pay teh rent') // => false
 */
function hasWordsOf(row: string, raw: string | undefined): boolean {
  return (
    raw !== undefined &&
    parseCheckboxLine(row, 0)?.title ===
      (parseCheckboxLine(raw, 0)?.title ?? raw.trim())
  )
}

/** Hashes command bytes and preserved migration inputs without storing credentials.
 * @example digest(JSON.stringify(command))
 */
function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

/** Matches the on-disk intent written by {@link WorkspaceService.appendTask}, including earlier app versions.
 * @example taskAdditionDigest({title: 'Send the invoice'}, accountId)
 */
function taskAdditionDigest(
  input: Pick<
    WorkspaceWorkerCalls['appendTask']['input'],
    'categoryId' | 'title'
  >,
  accountId: string | null,
): string {
  return digest(
    JSON.stringify([
      'appendTask',
      accountId,
      input.categoryId ?? null,
      input.title,
    ]),
  )
}
