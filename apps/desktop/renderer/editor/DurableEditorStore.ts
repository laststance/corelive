import {
  HISTORY_LIMIT,
  type OfflineEditorAPI,
} from '@corelive/desktop-contract/offline-editor-api'
import type {
  DraftRow,
  OfflineDraft,
} from '@corelive/desktop-contract/offline-workspace'
import type {
  OfflineCommandResult,
  OfflineDraftRecord,
  OfflineEditorSnapshot,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import {
  lineStartOffset,
  normalizeCompletedTitle,
} from '@corelive/live-editor/checkbox-lines'
import { openedText } from '@corelive/live-editor/finished-text'
import { getKeepLineIntent } from '@corelive/live-editor/keep-line'

import { keepCaretPlace, readCaretPlace } from './caretPlace'
import type { CategoryCommandOutcome } from './categoryCopy'
import {
  applyDraftEdits,
  diffDraftRows,
  editDraftRows,
  remapEditorSelection,
  type DraftEdit,
} from './draftEdits'
import type { EditorSelection } from './editorInput'
import { isRefusedBySchema } from './isRefusedBySchema'
import type { TextEditRange } from './rowIdentity'
import {
  applyChange,
  findChange,
  followChange,
  joinStep,
  MOST_STEPS,
  reverseChange,
  runOf,
  type HistoryStep,
  type TextChange,
  type TextStep,
} from './textHistory'

type Buffer = {
  ownerId: string
  generation: number
  categoryId: string
  base: OfflineDraft
  rows: DraftRow[]
  version: number
  /** The version that the last finish was made of; letters typed since then make a higher one. */
  finishedVersion: number
  /** The row where the caret stood after that finish, or when the note opened. */
  restingRowId: string | null
  /** The row that the last edit changed, until the caret leaves it. */
  editedRowId: string | null
  /** The completions of finished lines whose words were corrected and whose records have the old words. */
  corrected: Set<string>
  /** The text of finished lines that went away from the note, by their completion; see {@link editDraftRows}. */
  gone: Map<string, string>
  acknowledged: number
  edits: DraftEdit[]
  selection: EditorSelection
  selectionInputVersion: number
  composing: boolean
  error: string | null
  saveFailed: boolean
}
type PendingCommand = {
  buffer: Buffer
  generation: number
  command: WorkspaceCommand
  version: number
  submittedRows: DraftRow[]
  noticeTitle?: string
  rebaseAttempts?: number
  /** Set when saveThrough resends this retained command after its reply was lost. */
  isRetryAfterLostReply?: boolean
  /** Set when main refused the command for good, so it changed nothing. */
  isRefused?: boolean
  /** See {@link FinishTime}. */
  replacesId?: string
  /** The line whose check mark was pressed. Opening it is a step of its own. */
  pressed?: UndoneLine
  /** The step that stood above the one that is taken back, when somebody takes an older one back. */
  above?: Step | undefined
  /** What the answer changed in the open note. */
  textChange?: TextChange
}
type CompletionNotice = { id: string; title: string; undoUntil: number }
export interface DurableEditorSnapshot {
  main: OfflineEditorSnapshot
  text: string
  save: 'saved' | 'saving' | 'failed'
  error: string | null
  busy: boolean
  exitPending: boolean
  unsavedCategoryCount: number
  selection: EditorSelection
  selectionRevision: number
  notice: CompletionNotice | null
}
/** Command types whose definite refusals are form state, not storage failures (C5). */
const CATEGORY_COMMAND_TYPES: ReadonlySet<WorkspaceCommand['type']> = new Set([
  'categoryCreate',
  'categoryRename',
  'categoryRecolor',
  'categorySetNotesOnly',
  'categoryReparent',
  'categoryDelete',
  'syncDetailAction',
])
/** What LiveEditor says about a refusal that the writer can act on; see {@link DurableEditorStore} `rejectCommand`. */
const REFUSALS: Readonly<Record<string, string>> = {
  'record-unavailable':
    'This completion is not on this Mac any more. Your writing is still saved.',
  'category-unavailable':
    'This category is not on this Mac any more. Choose another one.',
  'account-changed': 'The active account changed.',
  'conflict-open':
    'This record changed on the server. Compare both versions first.',
  'revision-conflict':
    'This record changed. Close the dialog and review its latest details.',
}
const EMPTY_SELECTION: EditorSelection = { start: 0, end: 0, direction: 'none' }
const rowsText = (rows: DraftRow[]): string =>
  rows.map((row) => row.text).join('\n')

/** The time that a line gets when it is finished again, and the id of its new completion. */
interface FinishTime {
  completionId: string
  completedAt: number
  timezone: string
  /** The completion that this one stands for, when Command+Z or its opposite finishes a line again. */
  replacesId?: string
}

/** A finished line as Details, Your year and the note list it, for a second finish after Undo. */
export interface UndoneLine {
  id: string
  title: string | null
  /** The words as they were typed. The title can have another name from CoreLive Dashboard. */
  rawText?: string
  /** The row that had the words; it is a new one after the line had cleared away. */
  lineId?: string
  completedAt: number
  timezone?: string | null
  /** Where the line was listed, which can differ from the note with its text. */
  categoryId?: string | null
}

/** A line that was finished in this window, for Command+Z. */
interface FinishedHere extends UndoneLine {
  noteId: string
}

/** A line that was finished, or one that was opened with its check mark. Its record needs main, and not only its text. */
interface LineStep extends HistoryStep {
  kind: 'finish' | 'open'
  line: FinishedHere
  version: number
}

/** What Command+Z takes back. */
type Step = LineStep | TextStep

/**
 * Finds the open row that Undo gave its words back, for {@link DurableEditorStore.finishAgain}.
 * Its own row comes first, then the exact words, then the title: two rows can have the same title.
 * @example findRow(rows, line)?.id
 */
function findRow(rows: DraftRow[], line: UndoneLine): DraftRow | undefined {
  const open = rows.filter(({ completionId }) => completionId === undefined)
  return (
    open.find(({ id }) => id === line.lineId) ??
    open.find(({ text }) => text === line.rawText) ??
    open.find(
      ({ text }) =>
        normalizeCompletedTitle(getKeepLineIntent(text, 0)?.title ?? '') ===
        line.title,
    )
  )
}

/** Takes the mark from a line that somebody goes on writing in while main opens it again.
 * Its letters are not saved yet. Replayed as they are, they would bring a check mark back that has no record. The
 * box and the spaces that it had before the finish come from the answer.
 * @example openPendingRow(buffer, command.completionId, record)
 */
function openPendingRow(
  buffer: Buffer,
  completionId: string,
  { draft }: OfflineDraftRecord,
): void {
  const before = buffer.base.rows.find(
    (row) => row.completionId === completionId,
  )
  const opened = draft.rows.find(({ id }) => id === before?.id)
  buffer.edits = buffer.edits.map((edit) => ({
    ...edit,
    inserted: edit.inserted.map((row) =>
      row.completionId === completionId
        ? { id: row.id, text: openedText(row.text, opened?.text ?? '') }
        : row,
    ),
  }))
}

/**
 * Owns the bundled editor's live buffer, ordered durable commands and acknowledgement-aware rebase.
 * React subscribes with useSyncExternalStore; the supplied host exposes named operations only.
 * Network state never chooses another editor. Private departing-account buffers stay outside
 * published snapshots, and a late ACK cannot mark newer typing saved or clear its occurrence.
 * @example const store = new DurableEditorStore(workspaceBridge); await store.connect()
 */
export class DurableEditorStore {
  private main: OfflineEditorSnapshot = { phase: 'opening', generation: 0 }
  private snapshot: DurableEditorSnapshot = {
    main: this.main,
    text: '',
    save: 'saved',
    error: null,
    busy: false,
    exitPending: false,
    unsavedCategoryCount: 0,
    selection: EMPTY_SELECTION,
    selectionRevision: 0,
    notice: null,
  }
  private readonly listeners = new Set<() => void>()
  private readonly buffers = new Set<Buffer>()
  private current: Buffer | null = null
  private pending: PendingCommand | null = null
  private categoryRefusal: {
    commandId: string
    reason: string
    detail?: string
  } | null = null
  private deferred: Extract<OfflineEditorSnapshot, { phase: 'ready' }> | null =
    null
  private readonly uncertain = new Map<string, PendingCommand>()
  private readonly completing = new Set<string>()
  /** Why main refused the last command for good, or null when it accepted it or did not answer. */
  private refusal: string | null = null
  /** The steps of Command+Z that are under way; each one starts with what the one before it left. */
  private replaying: Promise<unknown> = Promise.resolve()
  private tail: Promise<unknown> = Promise.resolve()
  private queued = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private cleanups: (() => void)[] = []
  private connection = 0
  private initializing = false
  private selectionRevision = 0
  private notice: CompletionNotice | null = null
  /** What was typed, finished and opened in this window, the newest at the end; Command+Z takes it back one by one. */
  private past: Step[] = []
  /** What Command+Z took back since the last change, for Shift+Command+Z. */
  private future: Step[] = []
  /** The text of each note that was open before, as it was left. */
  private readonly leftTexts = new Map<string, string>()
  /** The step that Command+Z replays now; the answer says where its change stands. */
  private replayed: LineStep | null = null
  /** The corrections that are on their way to their records. */
  private settling: Promise<unknown> = Promise.resolve()
  /** The presses of Command+Z that wait for the ones before them. */
  private turns: Promise<unknown> = Promise.resolve()
  private exitRequestId: string | null = null
  /** The note that the last accepted command wrote; {@link undo} reads it. */
  private written: OfflineDraftRecord | null = null
  /** File saves that wait for the end of a composition. */
  private readonly compositionWaiters: (() => void)[] = []

  constructor(readonly host: OfflineEditorAPI) {}

  /** Returns the cached immutable render snapshot until an observable update is published.
   * @example useSyncExternalStore(store.subscribe, store.getSnapshot)
   */
  getSnapshot = (): DurableEditorSnapshot => this.snapshot

  /** Adds a React listener with a stable subscription identity.
   * @example const unsubscribe = store.subscribe(render)
   */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Subscribes before reading so startup cannot miss a prepared snapshot or flush challenge.
   * @example await store.connect()
   */
  async connect(): Promise<void> {
    this.disconnect()
    const connection = ++this.connection
    this.initializing = true
    this.main = { phase: 'opening', generation: this.main.generation }
    this.current = null
    this.deferred = null
    this.publish()
    let queued: OfflineEditorSnapshot | null = null
    this.cleanups = [
      this.host.subscribe((snapshot) => {
        if (connection !== this.connection) return
        // Already-sent events cannot enable edits before main settles accepted saves.
        if (this.initializing) {
          if (!queued || !this.isOlderSnapshot(snapshot, queued))
            queued = snapshot
          return
        }
        this.receive(snapshot)
      }),
      this.host.onFlush((request) => {
        // A file save lets the writer go on typing, and what is typed meanwhile is saved as usual.
        if (!request.keepsWriting) {
          this.exitRequestId = request.requestId
          this.rememberCaret()
          this.publish()
        }
        const release = (): void => this.releaseFlush(request.requestId)
        const saving = request.keepsWriting
          ? this.saveForFile(request.generation)
          : this.settleCorrections().then(async () =>
              this.flush(request.generation),
            )
        void saving
          .then(async (saved) => {
            const accepted = await this.host.replyFlush(request, saved)
            if (!saved || !accepted) release()
          })
          .catch(release)
      }),
      this.host.onShown((requestId) => this.releaseFlush(requestId)),
    ]
    try {
      const snapshot = await this.host.snapshot()
      if (connection === this.connection) {
        this.initializing = false
        // Delivery order across notifications and invoke replies is not authoritative.
        this.receive(
          queued && !this.isOlderSnapshot(queued, snapshot) ? queued : snapshot,
        )
      }
    } catch {
      if (connection === this.connection) {
        this.initializing = false
        this.receive({
          phase: 'recovery',
          generation: this.main.generation,
          reason: 'bridge-unavailable',
          canRecover: false,
        })
      }
    }
  }

  /** Keeps the place of the caret for the next start, because the window may be about to go.
   * @example this.rememberCaret()
   */
  private rememberCaret(): void {
    if (!this.current) return
    const { categoryId, rows, selection } = this.current
    keepCaretPlace({
      noteId: categoryId,
      textLength: rowsText(rows).length,
      start: selection.start,
      end: selection.end,
    })
  }

  /** Detaches UI subscriptions; native hide keeps this store mounted and uses the flush challenge.
   * @example store.disconnect()
   */
  disconnect(): void {
    this.connection++
    for (const cleanup of this.cleanups.splice(0)) cleanup()
    this.cancelAutosave()
  }

  /** Applies a browser edit immediately and schedules the existing 400ms autosave delay.
   * @example store.edit(nextText, capturedSelection)
   */
  edit(text: string, range?: TextEditRange): void {
    const buffer = this.current
    if (!buffer || this.main.phase !== 'ready') return
    const change = findChange(rowsText(buffer.rows), text, range)
    if (!change) return
    const lines = this.write(buffer, text, range)
    this.future = []
    const last = this.past.at(-1)
    const isSameNote = last?.noteId === buffer.categoryId
    if (
      isSameNote &&
      last?.kind === 'text' &&
      joinStep(last, change, buffer.composing)
    ) {
      // A line that the step has changed before keeps the text from its beginning.
      for (const [id, line] of lines)
        if (!last.lines.has(id)) last.lines.set(id, line)
    } else {
      this.past.push({
        kind: 'text',
        noteId: buffer.categoryId,
        change,
        run: runOf(change, buffer.composing),
        version: buffer.version,
        lines,
      })
      if (this.past.length > MOST_STEPS) this.past.shift()
    }
    this.publish()
    this.scheduleAutosave()
  }

  /** Gives the open note another text and keeps the records of its finished lines with their rows.
   * @param returning - The finished lines that the text brings back.
   * @returns The finished lines that it changes, as they were.
   * @example const lines = this.write(buffer, text, range)
   */
  private write(
    buffer: Buffer,
    text: string,
    range?: TextEditRange,
    returning: ReadonlyMap<string, string> = new Map(),
  ): Map<string, string> {
    const before = buffer.rows
    const here = new Set(before.map(({ completionId }) => completionId))
    const added = [...returning].filter(([id]) => !here.has(id))
    for (const [id, line] of added) {
      // The newest is asked first.
      buffer.gone.delete(id)
      buffer.gone.set(id, line)
    }
    const change = editDraftRows(
      buffer.rows,
      text,
      range,
      ++buffer.version,
      undefined,
      // In a category for notes, a checked line is only text.
      this.isKeepMode() && !this.isForNotes(buffer.categoryId)
        ? buffer.gone
        : undefined,
    )
    buffer.rows = change.rows
    buffer.edits.push(change.edit)
    buffer.editedRowId = change.edit.inserted.at(-1)?.id ?? null
    for (const { completionId } of change.edit.inserted)
      if (completionId) buffer.corrected.add(completionId)
    this.coalesce(buffer)
    const removed = new Set(change.edit.removedIds)
    return new Map(
      before.flatMap(({ id, text, completionId }) =>
        completionId && removed.has(id) ? [[completionId, text]] : [],
      ),
    )
  }

  /** Records the live DOM selection without rerendering on each arrow key or pointer movement.
   * @example store.setSelection(selection)
   */
  setSelection(selection: EditorSelection): void {
    if (!this.current) return
    if (!this.sameSelection(this.current.selection, selection))
      this.current.selectionInputVersion++
    this.current.selection = { ...selection }
    const rowId = this.caretRowId(this.current)
    if (rowId !== this.current.editedRowId) this.current.editedRowId = null
    // Whoever has been elsewhere comes back to correct the line and not to go on.
    if (rowId !== this.current.restingRowId) this.current.restingRowId = null
    if (this.current.corrected.size > 0)
      void this.settleCorrections(this.caretRowId(this.current))
  }

  /**
   * Gives the records of corrected lines the words that stand in the note now.
   *
   * It waits until the caret has left a line, because its letters are deleted one by one before the
   * new ones come. {@link NativeEditor} asks for all of them when a view opens over the note or another
   * category does, and main when the window hides. A line that was deleted meanwhile keeps its record as it was.
   * @param openRowId - The row that somebody is still writing in.
   * @example await store.settleCorrections()
   */
  async settleCorrections(openRowId: string | null = null): Promise<void> {
    // Whoever reads the records next must find the words that another call is still sending.
    const settled = this.settling.then(async () =>
      this.correctRecords(openRowId),
    )
    this.settling = settled.catch(() => undefined)
    return settled
  }

  /** Sends the words of the corrected lines, one after another, for {@link settleCorrections}.
   * @example await this.correctRecords(null)
   */
  private async correctRecords(openRowId: string | null): Promise<void> {
    const ownerId = this.current?.ownerId
    for (const buffer of this.buffers) {
      if (buffer.ownerId !== ownerId || buffer.composing) continue
      for (const { id, text, completionId } of [...buffer.rows]) {
        if (!completionId || id === openRowId) continue
        if (!buffer.corrected.has(completionId)) continue
        if (getKeepLineIntent(text, 0)?.kind !== 'checked') continue
        // Asked once. A failed one is asked again when the next line is left.
        buffer.corrected.delete(completionId)
        const isDone = await this.command({
          type: 'correctWords',
          commandId: crypto.randomUUID(),
          completionId,
        })
        if (!isDone && !this.isRecordGone()) buffer.corrected.add(completionId)
      }
      // What is left has no row any more, or is the line with the caret.
      const kept = new Set(buffer.rows.map(({ completionId }) => completionId))
      for (const id of buffer.corrected)
        if (!kept.has(id)) buffer.corrected.delete(id)
    }
  }

  /** Returns current selection for Details close/focus restoration, including unrendered caret movement.
   * @example const selection = store.getSelection()
   */
  getSelection(): EditorSelection {
    return this.current?.selection ?? EMPTY_SELECTION
  }

  /** Prevents autosave/exit from committing an unfinished IME composition as a completed line.
   * @example store.setComposing(event.type === 'compositionstart')
   */
  setComposing(composing: boolean): void {
    if (!this.current) return
    this.current.composing = composing
    if (composing) this.cancelAutosave()
    else {
      for (const resolve of this.compositionWaiters.splice(0)) resolve()
      if (
        this.deferred &&
        !this.pending &&
        !this.uncertain.has(this.current.ownerId)
      ) {
        const deferred = this.deferred
        this.deferred = null
        this.receive(deferred)
      }
      this.reconcileCurrent()
      this.scheduleAutosave()
    }
  }

  /** Saves what is typed up to now for a file, and leaves later typing to the next save.
   * A word that is being composed belongs to it, so the save waits until that word is in the text.
   * @returns Whether that text is on disk.
   * @example const saved = await this.saveForFile(request.generation)
   */
  private async saveForFile(generation: number): Promise<boolean> {
    if (this.initializing) return false
    if (this.current?.composing)
      await new Promise<void>((resolve) =>
        this.compositionWaiters.push(resolve),
      )
    const captures = [...this.buffers]
      .filter((buffer) => buffer.generation === generation)
      .map((buffer) => ({ buffer, version: buffer.version }))
    return this.enqueue(async () => {
      for (const { buffer, version } of captures)
        if (!(await this.saveThrough(buffer, generation, version))) return false
      return true
    })
  }

  /** Flushes every live draft in the challenged account generation before a native exit.
   * @example const saved = await store.flush(request.generation)
   */
  async flush(generation = this.main.generation): Promise<boolean> {
    if (this.initializing) return false
    this.cancelAutosave()
    const captures = [...this.buffers]
      .filter((buffer) => buffer.generation === generation)
      .map((buffer) => ({ buffer, version: buffer.version }))
    if (captures.some(({ buffer }) => buffer.composing)) return false
    return this.enqueue(async () => {
      for (const { buffer, version } of captures)
        if (!(await this.saveThrough(buffer, generation, version))) return false
      // Resolving a previous-generation command can expose newer retained edits in that same account.
      const started = Date.now()
      for (let pass = 0; pass < 8 && Date.now() - started < 10000; pass++) {
        const remaining = [...this.buffers].filter(
          (buffer) =>
            buffer.generation === generation && buffer.edits.length > 0,
        )
        if (!remaining.length) return true
        for (const buffer of remaining)
          if (
            buffer.composing ||
            !(await this.saveThrough(buffer, generation, buffer.version))
          )
            return false
      }
      if (
        [...this.buffers].some(
          (buffer) =>
            buffer.generation === generation && buffer.edits.length > 0,
        )
      )
        return false
      return true
    })
  }

  /**
   * Reports keep mode ("Clear finished lines" off) from the latest main snapshot.
   * {@link DurableEditorStore.completeAt} reads it before queuing and again before sending.
   * @returns
   * - true: finished rows stay in place, so completing one again is refused
   * - false: clear mode, or no prepared workspace yet
   * @example if (intent.kind === 'checked' && this.isKeepMode()) return false
   */
  private isKeepMode(): boolean {
    return (
      this.main.phase === 'ready' &&
      !this.main.workspace.preferences.settings.liveEditorClearOnComplete
    )
  }

  /** Whether nothing is finished in this category; the text field knows it too, but only until the press.
   * @example if (this.isForNotes(buffer.categoryId)) return false
   */
  private isForNotes(categoryId: string): boolean {
    return (
      this.main.phase === 'ready' &&
      this.main.workspace.categories.some(
        (category) => category.id === categoryId && category.notesOnly,
      )
    )
  }

  /** Captures a keep intent now; mark/clear/count/Undo feedback follows only a durable ACK.
   * @example await store.completeAt(textarea.selectionStart)
   */
  async completeAt(caret: number, time?: FinishTime): Promise<boolean> {
    const buffer = this.current
    if (!buffer || buffer.composing || this.main.phase !== 'ready') return false
    const intent = getKeepLineIntent(rowsText(buffer.rows), caret)
    if (!intent) return false
    // Keep mode leaves finished rows struck in place; Cmd+Enter on one is a silent no-op.
    if (intent.kind === 'checked' && this.isKeepMode()) return false
    const row = buffer.rows[intent.lineIndex]
    if (!row || row.completionId || this.completing.has(row.id)) return false
    const generation = buffer.generation
    const version = buffer.version
    const capturedSelectionVersion = buffer.selectionInputVersion
    const { completionId, completedAt, timezone, replacesId } = time ?? {
      completionId: crypto.randomUUID(),
      completedAt: Date.now(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }
    this.completing.add(row.id)
    this.cancelAutosave()
    try {
      return await this.enqueue(async () => {
        const earlier = this.uncertain.get(buffer.ownerId)
        const recoveringSameKeep =
          earlier?.command.type === 'complete' &&
          earlier.command.rowId === row.id
        if (
          !(await this.saveThrough(buffer, generation, version)) ||
          !this.authorized(buffer, generation)
        )
          return false
        if (
          (recoveringSameKeep && !earlier.isRefused) ||
          buffer.base.rows.some(
            (candidate) => candidate.id === row.id && candidate.completionId,
          )
        )
          return true
        if (!buffer.base.rows.some((candidate) => candidate.id === row.id))
          return this.fail(
            buffer,
            'The line changed before it could be completed. Try again.',
          )
        // Settings can switch to keep mode while the save above is in flight; recheck before sending.
        if (intent.kind === 'checked' && this.isKeepMode()) return false
        // So can the category become one for notes, where nothing is finished.
        if (this.isForNotes(buffer.categoryId)) return false
        const result = await this.send({
          buffer,
          generation,
          version: buffer.acknowledged,
          submittedRows: buffer.base.rows,
          noticeTitle: normalizeCompletedTitle(intent.title),
          ...(replacesId ? { replacesId } : {}),
          command: {
            type: 'complete',
            commandId: crypto.randomUUID(),
            completionId,
            categoryId: buffer.categoryId,
            baseRevision: buffer.base.revision,
            rowId: row.id,
            completedAt,
            timezone,
          },
        })
        if (
          result &&
          this.current === buffer &&
          version === buffer.version &&
          capturedSelectionVersion === buffer.selectionInputVersion &&
          this.main.phase === 'ready' &&
          this.main.workspace.preferences.settings.liveEditorClearOnComplete
        ) {
          const stillVisible = buffer.rows.findIndex(
            (candidate) => candidate.id === row.id,
          )
          const position = lineStartOffset(
            rowsText(buffer.rows),
            stillVisible < 0 ? intent.lineIndex : stillVisible + 1,
          )
          buffer.selection = {
            start: position,
            end: position,
            direction: 'none',
          }
          this.selectionRevision++
          this.publish()
        }
        return result
      })
    } finally {
      this.completing.delete(row.id)
      this.publish()
    }
  }

  /** Finishes every open line that a selection touches, from the top.
   * Each line is saved by itself, so a failure in between keeps the ones before it.
   * @returns Whether there was an open line, and the ids of the completions that were saved.
   * @example const { finished } = await store.completeLines(field.selectionStart, field.selectionEnd)
   */
  async completeLines(
    start: number,
    end: number,
  ): Promise<{ hasOpenLine: boolean; finished: string[] }> {
    const buffer = this.current
    const finished: string[] = []
    if (!buffer) return { hasOpenLine: false, finished }
    let offset = 0
    const open = buffer.rows.filter(({ text }) => {
      const rowStart = offset
      offset += text.length + 1
      const isTouched = rowStart < end && rowStart + text.length > start
      const kind = getKeepLineIntent(text, 0)?.kind
      return isTouched && kind !== undefined && kind !== 'checked'
    })
    for (const { id } of open) {
      // An earlier line can clear itself away meanwhile, which moves the ones below it.
      const index = buffer.rows.findIndex((row) => row.id === id)
      if (this.current !== buffer || index < 0) continue
      const caret = lineStartOffset(rowsText(buffer.rows), index)
      const completionId = crypto.randomUUID()
      const time = {
        completionId,
        completedAt: Date.now(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }
      if (await this.completeAt(caret, time)) finished.push(completionId)
    }
    return { hasOpenLine: open.length > 0, finished }
  }

  /** Finds the completion of the finished line at the caret, to offer Undo for it.
   * @returns Its id, or null for a line that was typed with its mark.
   * @example store.completionAt(field.selectionStart)
   */
  completionAt(caret: number): string | null {
    return this.rowAt(caret)?.completionId ?? null
  }

  /** Whether main has just said that it has no record of a finished line, so that its mark is only text.
   * @example if (!isOpen && store.isRecordGone()) deleteMark()
   */
  isRecordGone(): boolean {
    return this.refusal === 'record-unavailable'
  }

  /** Finds the row of the open note at a place.
   * @example this.rowAt(field.selectionStart)?.text
   */
  private rowAt(caret: number): DraftRow | undefined {
    const rows = this.current?.rows ?? []
    return rows[rowsText(rows).slice(0, caret).split('\n').length - 1]
  }

  /** Finds the finished line at a place in the note with the time it has, so that it can be finished again after Undo.
   * @returns The line, or null when this Mac has no record of it.
   * @example const line = await store.finishedLineAt(0)
   */
  async finishedLineAt(caret: number): Promise<FinishedHere | null> {
    const row = this.rowAt(caret)
    const buffer = this.current
    if (!row?.completionId || !buffer) return null
    // The record is searched by its words, so it has to have the ones of the note.
    await this.settleCorrections()
    if (this.main.phase !== 'ready') return null
    const id = row.completionId
    const title = getKeepLineIntent(row.text, 0)?.title ?? ''
    const found =
      this.main.workspace.recentUndo.find((line) => line.id === id) ??
      (await this.findInHistory(id, normalizeCompletedTitle(title))) ??
      // CoreLive Dashboard can have given it another name.
      (await this.findInHistory(id, ''))
    // A record from the archive does not know the row that shows it.
    return found
      ? { ...found, lineId: row.id, noteId: buffer.categoryId }
      : null
  }

  /** Searches the history of this Mac for one finished line; a daily line can stand there many times.
   * @example await this.findInHistory(id, 'Take the vitamins')
   */
  private async findInHistory(
    id: string,
    search: string,
  ): Promise<UndoneLine | null> {
    for (let offset = 0; ; offset += HISTORY_LIMIT) {
      const page = await this.host
        .undoHistory(this.main.generation, offset, HISTORY_LIMIT, search)
        .catch(() => null)
      const found = page?.completions.find((line) => line.id === id)
      if (found) return found
      if (!page || offset + HISTORY_LIMIT >= page.total) return null
    }
  }

  /** Whether the caret stands behind a line that main is finishing now, so that the next letter begins a new one.
   * Without it, whoever writes on within a few hundredths of a second would take the finish back.
   * @example if (store.isFinishing(field.selectionStart)) startNewLine()
   */
  isFinishing(caret: number): boolean {
    const next = rowsText(this.current?.rows ?? [])[caret]
    const isRowEnd = next === undefined || next === '\n'
    return isRowEnd && this.completing.has(this.rowAt(caret)?.id ?? '')
  }

  /** Whether somebody is changing the words of the line at the caret, so that the next letter belongs to them.
   * @example if (!store.isCorrecting(field.selectionStart)) startNewLine()
   */
  isCorrecting(caret: number): boolean {
    const editedRowId = this.current?.editedRowId ?? null
    return editedRowId !== null && this.rowAt(caret)?.id === editedRowId
  }

  /** Whether the caret still stands where it was after the last finish, or when the note opened, and nothing was typed since.
   * @example if (store.isAfterFinish()) startNewLine()
   */
  isAfterFinish(): boolean {
    const buffer = this.current
    return (
      buffer !== null &&
      buffer.version === buffer.finishedVersion &&
      this.caretRowId(buffer) === buffer.restingRowId
    )
  }

  /** Names the row with the caret, which stays the same when main changes other rows.
   * @example buffer.restingRowId = this.caretRowId(buffer)
   */
  private caretRowId(buffer: Buffer): string | null {
    let offset = 0
    for (const { id, text } of buffer.rows) {
      offset += text.length + 1
      if (buffer.selection.end < offset) return id
    }
    return null
  }

  /** Finds what Command+Z takes back next in the open note.
   * It works longer than the Undo button is shown.
   * @example const step = store.lastStep()
   */
  lastStep(): Step | null {
    return this.newestOf(this.past)
  }

  /** Finds the newest step of the open note on one side of the history.
   * @example this.newestOf(this.future)
   */
  private newestOf(steps: readonly Step[]): Step | null {
    return (
      steps
        .filter(({ noteId }) => noteId === this.current?.categoryId)
        .at(-1) ?? null
    )
  }

  /** Lets presses of Command+Z work one after another, and after a finish that is still being saved.
   * @param work - Reads the newest step only when it runs, because the press before it can change it.
   * @example void store.inTurn(async () => takeBack(store.lastStep()))
   */
  async inTurn(work: () => Promise<unknown>): Promise<void> {
    const turn = this.turns.then(async () => {
      if (this.completing.size > 0) await this.tail
      await work()
    })
    this.turns = turn.catch(() => undefined)
    await turn
  }

  /** Takes a step back that is no finish: typed words, or a line that its check mark opened.
   * @returns Whether it was possible.
   * @example await store.takeBack(step)
   */
  async takeBack(step: Step): Promise<boolean> {
    return step.kind === 'text'
      ? this.replayText(
          step,
          this.past,
          this.future,
          reverseChange(step.change),
        )
      : this.replay(
          step,
          this.past,
          this.future,
          step.kind === 'open' ? 'finish' : 'open',
        )
  }

  /** Does the step again that Command+Z took back last; Shift+Command+Z asks for it.
   * @returns Whether there was such a step.
   * @example if (await store.redoStep()) clearMessage()
   */
  async redoStep(): Promise<boolean> {
    const step = this.newestOf(this.future)
    if (!step) return false
    if (step.kind === 'text')
      this.replayText(step, this.future, this.past, step.change)
    else await this.replay(step, this.future, this.past, step.kind)
    return true
  }

  /** Writes the text of a step into the note and moves the step to the other side of the history.
   * @returns False when other words stand at its place; then the typing is forgotten and the note stays as it is.
   * @example this.replayText(step, this.past, this.future, reverseChange(step.change))
   */
  private replayText(
    step: TextStep,
    from: Step[],
    to: Step[],
    change: TextChange,
  ): boolean {
    const buffer = this.current
    const text = buffer && applyChange(rowsText(buffer.rows), change)
    if (!buffer || text === null) {
      this.forgetTyping()
      return false
    }
    from.splice(from.indexOf(step), 1)
    const { start, removed, inserted } = change
    const range = { start, end: start + removed.length }
    const lines = this.write(buffer, text, range, step.lines)
    // The next letter begins a step of its own.
    to.push({ ...step, run: null, lines })
    const caret = start + inserted.length
    buffer.selection = { start: caret, end: caret, direction: 'none' }
    buffer.editedRowId = null
    buffer.finishedVersion = buffer.version
    buffer.restingRowId = this.caretRowId(buffer)
    this.selectionRevision++
    this.publish()
    this.scheduleAutosave()
    return true
  }

  /** Drops the steps of typing in the open note, whose places are not known any more.
   * @example this.forgetTyping()
   */
  private forgetTyping(): void {
    const noteId = this.current?.categoryId
    const isKept = (step: Step): boolean =>
      step.kind !== 'text' || step.noteId !== noteId
    this.past = this.past.filter(isKept)
    this.future = this.future.filter(isKept)
  }

  /** Lets the steps of a note follow what happened to it while another one was open.
   * @example this.openHistory(buffer)
   */
  private openHistory(buffer: Buffer): void {
    if (this.current)
      this.leftTexts.set(this.current.categoryId, rowsText(this.current.rows))
    const left = this.leftTexts.get(buffer.categoryId)
    const change =
      left === undefined ? null : findChange(left, rowsText(buffer.rows))
    if (change) this.followFromOutside(null, buffer.categoryId, change)
  }

  /** Moves a step to the other side of the history and changes its line, or moves it back when that failed.
   * It moves before the answer, so that a second press takes the step before it.
   * @example await this.replay(step, this.past, this.future, 'open')
   */
  private async replay(
    step: LineStep,
    from: Step[],
    to: Step[],
    change: LineStep['kind'],
  ): Promise<boolean> {
    const index = from.indexOf(step)
    const above = from
      .slice(index + 1)
      .find(({ noteId }) => noteId === step.noteId)
    from.splice(index, 1)
    to.push(step)
    let wanted: string | null = null
    let version: number | undefined
    let known: TextChange | null = null
    const makeChange = async (): Promise<boolean> => {
      this.refusal = null
      this.replayed = step
      if (step.change && this.current && !above) {
        known = step.change
        version = this.current.version
        wanted = applyChange(
          rowsText(this.current.rows),
          change === step.kind ? step.change : reverseChange(step.change),
        )
      }
      // Read only now: the step before this one can have given the line another record.
      const { line } = step
      return change === 'finish'
        ? (await this.finishAgain(line, line.noteId, {
            id: line.id,
            place: step.change?.start,
          })) !== 'refused'
        : this.command(
            {
              type: 'undo',
              commandId: crypto.randomUUID(),
              completionId: line.id,
            },
            { above },
          )
    }
    const replayed = this.replaying.then(makeChange)
    this.replaying = replayed.catch(() => false)
    const isDone = await replayed
    this.replayed = null
    if (isDone) {
      // Main takes the spaces around the words away, and the place of the step stays only with the same text.
      if (this.restoreSpaces(wanted, version)) step.change = known
      return true
    }
    // Someone who typed meanwhile has emptied the other side.
    if (!to.includes(step)) return false
    to.splice(to.indexOf(step), 1)
    // Without an answer nobody knows on which side it belongs, and Retry can still finish it.
    if (this.uncertain.has(this.current?.ownerId ?? '')) return false
    if (this.refusal !== null && !this.isRecordGone()) from.push(step)
    // Nothing can change this line any more. The next press goes on with the step before it.
    else if (step.change)
      this.followFromOutside(
        from,
        step.noteId,
        from === this.past ? step.change : reverseChange(step.change),
      )
    return false
  }

  /**
   * Finishes a line again after Undo, with the time and the category it had, so that it goes back to its day.
   *
   * "Finish again" beside the result of Undo calls it. The line can be in a note that is not open.
   * Lines with the same words are equal, so any open one of them will do.
   * @param line - The line as it was listed before Undo.
   * @param noteId - The note that got its text, from {@link undo}.
   * @param replaced - The completion whose steps in the history of Command+Z go on with the new one, and where its
   * line starts in the open note, when that is known.
   * @returns
   * - `finished`: as it was before Undo
   * - `in-note`: finished, but in the category of the note, because the other one refused it
   * - `refused`: the line is no longer there or could not be saved
   * @example await store.finishAgain(line, noteId)
   */
  async finishAgain(
    line: UndoneLine,
    noteId: string,
    replaced?: { id: string; place: number | undefined },
  ): Promise<'finished' | 'in-note' | 'refused'> {
    const time: FinishTime = {
      completionId: crypto.randomUUID(),
      completedAt: line.completedAt,
      timezone:
        line.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      ...(replaced ? { replacesId: replaced.id } : {}),
    }
    const isFinished =
      this.current?.categoryId === noteId
        ? await this.finishRow(line, time, replaced?.place)
        : await this.finishRowElsewhere(line, time, noteId)
    if (!isFinished) return 'refused'
    // The text can stand in another note than the line belongs to, after "Change category".
    const isMoved =
      !line.categoryId ||
      line.categoryId === noteId ||
      (await this.command({
        type: 'moveCompletion',
        commandId: crypto.randomUUID(),
        completionId: time.completionId,
        categoryId: line.categoryId,
      }))
    return isMoved ? 'finished' : 'in-note'
  }

  /** Finishes a row of the open note, for {@link finishAgain}.
   * @example await this.finishRow(line, time)
   */
  private async finishRow(
    line: UndoneLine,
    time: FinishTime,
    place?: number,
  ): Promise<boolean> {
    if (place !== undefined) return this.completeAt(place, time)
    const rows = this.current?.rows ?? []
    const index = rows.findIndex(({ id }) => id === findRow(rows, line)?.id)
    return (
      index >= 0 &&
      this.completeAt(lineStartOffset(rowsText(rows), index), time)
    )
  }

  /** Finishes a row of a note that is not open, for {@link finishAgain}. Only the answer to Undo shows its rows.
   * @example await this.finishRowElsewhere(line, time, noteId)
   */
  private async finishRowElsewhere(
    line: UndoneLine,
    time: FinishTime,
    noteId: string,
  ): Promise<boolean> {
    if (this.written?.categoryId !== noteId || this.isForNotes(noteId))
      return false
    const { rows, revision } = this.written.draft
    const row = findRow(rows, line)
    if (!row) return false
    return this.command({
      type: 'complete',
      commandId: crypto.randomUUID(),
      categoryId: noteId,
      baseRevision: revision,
      rowId: row.id,
      completionId: time.completionId,
      completedAt: time.completedAt,
      timezone: time.timezone,
    })
  }

  /** Flushes writing before selection, Undo or a repair changes its durable rows/references.
   * @param step - What the history of Command+Z needs to know about the command.
   * @example await store.command({ type: 'undo', commandId, completionId })
   */
  async command(
    command: WorkspaceCommand,
    step: Pick<PendingCommand, 'pressed' | 'above'> = {},
  ): Promise<boolean> {
    const buffer = this.current
    if (!buffer || this.main.phase !== 'ready' || buffer.composing) return false
    const generation = buffer.generation
    const captures = [...this.buffers]
      .filter(
        (item) =>
          item.ownerId === buffer.ownerId && item.generation === generation,
      )
      .map((item) => ({ buffer: item, version: item.version }))
    this.cancelAutosave()
    return this.enqueue(async () => {
      this.refusal = null
      for (const capture of captures)
        if (
          !(await this.saveThrough(capture.buffer, generation, capture.version))
        )
          return false
      if (!this.authorized(buffer, generation)) return false
      return this.send({
        buffer,
        generation,
        version: buffer.acknowledged,
        submittedRows: buffer.base.rows,
        command,
        ...step,
      })
    })
  }

  /**
   * Puts the text of a finished task back into its note.
   * @param pressed - The line, when its check mark was pressed. That is a step of its own, which Command+Z takes back.
   * @returns
   * - The id of the note that received the text; it can differ from the task's category after a move
   * - Null when nothing was put back
   * @example const noteId = await store.undo(completion.id)
   */
  async undo(
    completionId: string,
    pressed?: UndoneLine,
  ): Promise<string | null> {
    const finish = this.past.find(
      (step): step is LineStep =>
        step.kind === 'finish' && step.line.id === completionId,
    )
    if (finish && !pressed)
      return (await this.replay(finish, this.past, this.future, 'open'))
        ? (this.written?.categoryId ?? null)
        : null
    const accepted = await this.command(
      { type: 'undo', commandId: crypto.randomUUID(), completionId },
      pressed ? { pressed } : {},
    )
    if (!accepted) return null
    const noteId = this.written?.categoryId ?? null
    return noteId
  }

  /**
   * Runs a category command and reports its definite outcome (C5).
   * A refusal (`name-taken-local`, `default-locked`, ...) is returned for inline copy and never
   * raises the storage error banner.
   * @example const outcome = await store.categoryCommand({ type: 'categoryRename', commandId, categoryId, name })
   */
  async categoryCommand(
    command: WorkspaceCommand,
  ): Promise<CategoryCommandOutcome> {
    const accepted = await this.command(command)
    if (accepted) return { ok: true }
    // Another command can have been refused before this one, or saved behind it.
    if (this.categoryRefusal?.commandId !== command.commandId)
      return { ok: false, reason: 'storage-failed' }
    const { reason, detail } = this.categoryRefusal
    return { ok: false, reason, ...(detail ? { detail } : {}) }
  }

  /** Retries an uncertain command with the original identity, then saves the newest text.
   * @example await store.retry()
   */
  async retry(): Promise<boolean> {
    const saved = await this.flush()
    await this.host.retry().catch(() => undefined)
    return saved
  }

  /** Copies the exact live buffer, including edits that failed to reach disk.
   * @example await store.copyWriting()
   */
  async copyWriting(): Promise<boolean> {
    if (!this.current) return false
    return this.host
      .copyWriting(this.current.generation, rowsText(this.current.rows))
      .catch(() => false)
  }

  /** Copies all retained unsaved categories with explicit headings, separately from the exact-text action.
   * @example await store.copyUnsavedWriting()
   */
  async copyUnsavedWriting(): Promise<boolean> {
    if (!this.current) return false
    const current = this.current
    const other = [...this.buffers].filter(
      (buffer) =>
        buffer !== current &&
        buffer.ownerId === current.ownerId &&
        buffer.generation === current.generation &&
        (buffer.edits.length > 0 || buffer.saveFailed),
    )
    const text = other.length
      ? [current, ...other]
          .map((buffer) => {
            const name =
              this.main.phase === 'ready'
                ? this.main.workspace.categories.find(
                    (category) => category.id === buffer.categoryId,
                  )?.name
                : undefined
            return `${name ?? `Category ${buffer.categoryId}`}\n${rowsText(buffer.rows)}`
          })
          .join('\n\n')
      : rowsText(current.rows)
    return this.host.copyWriting(current.generation, text).catch(() => false)
  }

  /** Forgets a refusal that its dialog has shown; an error about unsaved writing stays.
   * @example store.dismissRefusal()
   */
  dismissRefusal(): void {
    if (!this.current?.error || this.current.saveFailed) return
    this.current.error = null
    this.publish()
  }

  /** Dismisses only presentation; Details can still undo the completion at any time.
   * @example store.dismissNotice()
   */
  dismissNotice(): void {
    this.notice = null
    this.publish()
  }

  /** Serializes renderer intents while allowing typing to continue in the live buffer.
   * @example return this.enqueue(async () => this.saveThrough(buffer, generation, version))
   */
  private async enqueue(work: () => Promise<boolean>): Promise<boolean> {
    this.queued++
    this.publish()
    const result = this.tail.then(work, work)
    this.tail = result.catch(() => false)
    try {
      return await result
    } catch {
      return this.current
        ? this.fail(this.current, 'Could not save writing on this Mac.')
        : false
    } finally {
      this.queued--
      if (this.current) this.coalesce(this.current)
      this.publish()
    }
  }

  /** Saves only the captured edit version, preserving later typing for the next ordered transaction.
   * @example await this.saveThrough(buffer, generation, capturedVersion)
   */
  private async saveThrough(
    buffer: Buffer,
    generation: number,
    version: number,
    rebaseAttempts = 0,
  ): Promise<boolean> {
    const uncertain = this.uncertain.get(buffer.ownerId)
    /** Why the kept command changed nothing. Saving the writing behind it does not answer that. */
    let refusal: string | null = null
    if (uncertain) {
      if (uncertain.generation !== generation) {
        if (!this.authorized(buffer, generation)) return false
        // The same verified account can resolve its retained command after reauthentication.
        uncertain.generation = generation
        uncertain.buffer.generation = generation
      }
      uncertain.isRetryAfterLostReply = true
      // Refused for good, it is settled too, and the writing behind it still has to be saved.
      if (!(await this.send(uncertain))) {
        if (this.uncertain.get(buffer.ownerId) === uncertain) return false
        refusal = uncertain.buffer.error
      }
    }
    if (
      !buffer.saveFailed &&
      (version <= buffer.acknowledged ||
        !buffer.edits.some((edit) => edit.version <= version))
    )
      return true
    // Even a reverted failed edit needs an ACK to clear main's retained rescue copy.
    const edits = buffer.edits.filter((edit) => edit.version <= version)
    const rows = applyDraftEdits(buffer.base.rows, edits)
    const pending: PendingCommand = {
      buffer,
      generation,
      version,
      rebaseAttempts,
      submittedRows: rows,
      command: {
        type: 'save',
        commandId: crypto.randomUUID(),
        categoryId: buffer.categoryId,
        baseRevision: buffer.base.revision,
        rows,
      },
    }
    const isSaved = await this.send(pending)
    if (isSaved && refusal) uncertain!.buffer.error = refusal
    return isSaved
  }

  /** Retains the exact wire command across a lost response and publishes only generation-matched results.
   * @example await this.send(pending)
   */
  private async send(pending: PendingCommand): Promise<boolean> {
    const { buffer, generation, command } = pending
    this.pending = pending
    this.uncertain.set(buffer.ownerId, pending)
    buffer.error = null
    this.publish()
    try {
      const result = await this.withDeadline(
        this.host.command(generation, command),
      )
      if (!result.ok)
        return await this.rejectCommand(pending, result.reason, result.detail)
      this.uncertain.delete(buffer.ownerId)
      if (command.type === 'save')
        buffer.acknowledged = Math.max(buffer.acknowledged, pending.version)
      buffer.edits = buffer.edits.filter(
        (edit) => edit.version > buffer.acknowledged,
      )
      const written =
        result.writtenDraft ??
        (command.type === 'save'
          ? {
              categoryId: buffer.categoryId,
              draft: {
                ...buffer.base,
                revision: command.baseRevision + 1,
                rows: pending.submittedRows,
              },
            }
          : null)
      this.written = written
      if (written) this.acceptWrittenDraft(pending, written)
      if (result.workspace) this.acceptView(pending, result.workspace)
      this.acceptNotice(pending)
      this.acceptStep(pending)
      buffer.error = null
      buffer.saveFailed = false
      return true
    } catch (error) {
      // Main read the command and refused its form, so nothing was saved and sending it again cannot help.
      if (isRefusedBySchema(error))
        return await this.rejectCommand(pending, 'invalid-command')
      return this.fail(
        buffer,
        'Could not confirm saving on this Mac. Retry or copy your writing.',
      )
    } finally {
      if (this.pending === pending) this.pending = null
      this.releaseDeferredSnapshot()
      this.reconcileCurrent()
      this.publish()
    }
  }

  /**
   * Hands a main snapshot held back during a command to {@link DurableEditorStore.receive} once the command settles.
   * Only a successful reply consumed it before, so a definite refusal (e.g. `finished-line` right after a
   * keep-mode switch) left the renderer on the older settings until the next notification.
   * Called from {@link DurableEditorStore.send}'s settlement; `receive` defers it again while the owner is still
   * uncertain or composing.
   * @returns Nothing; may replace `this.main` and reconcile the current buffer.
   * @example this.releaseDeferredSnapshot()
   */
  private releaseDeferredSnapshot(): void {
    if (!this.deferred || this.pending) return
    const deferred = this.deferred
    this.deferred = null
    this.receive(deferred)
  }

  /** Rebases a definite save rejection but retains the exact command after an uncertain storage outcome.
   * @example await this.rejectCommand(pending, reason)
   */
  private async rejectCommand(
    pending: PendingCommand,
    reason: string,
    detail?: string,
  ): Promise<boolean> {
    const { buffer, generation, command } = pending
    this.refusal = reason
    // C5: a definite category refusal is the form's state, never the storage error.
    if (
      CATEGORY_COMMAND_TYPES.has(command.type) &&
      ![
        'storage-failed',
        'worker-unavailable',
        'invalid-reply',
        'account-changed',
      ].includes(reason)
    ) {
      this.uncertain.delete(buffer.ownerId)
      this.categoryRefusal = {
        commandId: command.commandId,
        reason,
        ...(detail ? { detail } : {}),
      }
      return false
    }
    // Main refused completing an already finished row in keep mode: an intentional no-op, not a save failure.
    if (reason === 'finished-line' && command.type === 'complete') {
      this.uncertain.delete(buffer.ownerId)
      // A fresh Cmd+Enter stays a no-op (false). A retried lost reply is now settled (true), so saveThrough
      // continues to the save whose ACK clears the failure that lost reply recorded.
      return pending.isRetryAfterLostReply === true
    }
    // The words are safe in the note. Their record is gone, or waits for a decision in Details.
    if (
      command.type === 'correctWords' &&
      !['storage-failed', 'worker-unavailable', 'invalid-reply'].includes(
        reason,
      )
    ) {
      this.uncertain.delete(buffer.ownerId)
      return false
    }
    // A definite revision conflict can rebase a save; an unknown result must keep its command identity.
    if (
      reason === 'revision-conflict' &&
      command.type === 'save' &&
      (pending.rebaseAttempts ?? 0) < 3
    ) {
      this.uncertain.delete(buffer.ownerId)
      this.pending = null
      const fresh = await this.host.draft(generation, buffer.categoryId)
      this.acceptDraft(buffer, fresh, buffer.acknowledged)
      return this.saveThrough(
        buffer,
        generation,
        pending.version,
        (pending.rebaseAttempts ?? 0) + 1,
      )
    }
    const storageFailure = [
      'storage-failed',
      'worker-unavailable',
      'invalid-reply',
    ].includes(reason)
    if (!storageFailure) {
      this.uncertain.delete(buffer.ownerId)
      pending.isRefused = true
    }
    const isAtRisk = storageFailure || command.type === 'save'
    if (isAtRisk && reason !== 'account-changed')
      return this.fail(
        buffer,
        'Could not save writing on this Mac. Retry or copy your writing.',
      )
    return this.fail(
      buffer,
      // Command+Enter has no dialog.
      (reason === 'revision-conflict' && command.type === 'complete'
        ? 'The line changed before it could be completed. Try again.'
        : REFUSALS[reason]) ??
        'That change could not be applied. Your writing is still saved.',
      isAtRisk,
    )
  }

  /** Accepts only the latest same-account workspace projection while preserving fresher sync status.
   * @example this.acceptView(pending, workspace)
   */
  private acceptView(
    pending: PendingCommand,
    workspaceResult: NonNullable<
      Extract<OfflineCommandResult, { ok: true }>['workspace']
    >,
  ): void {
    const { buffer, generation } = pending
    const deferred =
      this.deferred?.generation === generation ? this.deferred : null
    // Command settlement preserves buffers, but only this connection's snapshot can authorize display.
    if (
      workspaceResult &&
      !this.initializing &&
      this.main.phase === 'ready' &&
      this.main.generation === generation &&
      workspaceResult.ownerId === buffer.ownerId
    ) {
      const sync = deferred?.sync ?? this.main.sync
      const workspace =
        deferred && deferred.workspace.revision >= workspaceResult.revision
          ? deferred.workspace
          : this.main.workspace.revision > workspaceResult.revision
            ? this.main.workspace
            : workspaceResult
      this.main = {
        phase: 'ready',
        generation,
        workspace,
        sync,
        sequence: deferred?.sequence ?? this.main.sequence,
      }
      this.deferred = null
    }
  }

  /** Creates completion feedback only after an acknowledged local intent in the active generation.
   * @example this.acceptNotice(pending)
   */
  private acceptNotice(pending: PendingCommand): void {
    const { command, generation } = pending
    if (
      command.type === 'complete' &&
      pending.noticeTitle &&
      this.main.generation === generation &&
      this.main.phase === 'ready'
    ) {
      const record = this.main.workspace.recentUndo.find(
        (record) => record.id === command.completionId,
      )
      this.notice = {
        id: command.completionId,
        title: pending.noticeTitle,
        undoUntil: record?.undoUntil ?? Date.now(),
      }
    }
    if (command.type === 'undo' && this.notice?.id === command.completionId)
      this.notice = null
  }

  /** Remembers a saved finish or a pressed check mark for Command+Z, also when only a Retry got the answer.
   * Letters typed while the answer was on its way are newer, so Command+Z takes them back first.
   * @example this.acceptStep(pending)
   */
  private acceptStep(pending: PendingCommand): void {
    const { buffer, command, textChange, above } = pending
    if (command.type === 'moveCompletion')
      for (const step of this.lineSteps(command.completionId))
        step.line = { ...step.line, categoryId: command.categoryId }
    if (command.type !== 'complete' && command.type !== 'undo') return
    if (command.type === 'complete' && pending.replacesId !== undefined)
      this.renameLine(pending.replacesId, command.completionId, command.rowId)
    // Its text can come back with Command+Z, but its record does not.
    if (command.type === 'undo')
      for (const each of this.buffers) each.gone.delete(command.completionId)
    const line = this.newLine(pending)
    const isKnown =
      line !== null || this.lineSteps(command.completionId).length > 0
    const { change, index } = this.placeChange(
      pending,
      isKnown ? textChange : undefined,
      above,
    )
    // Nothing in the history knows this line, so it is a change from outside.
    if (!isKnown && textChange)
      this.followFromOutside(null, buffer.categoryId, textChange)
    if (line) {
      this.past.splice(index, 0, {
        kind: command.type === 'complete' ? 'finish' : 'open',
        noteId: line.noteId,
        line,
        change,
        version: pending.version,
      })
      this.future = []
    } else if (change && this.replayed)
      this.replayed.change =
        (command.type === 'complete') === (this.replayed.kind === 'finish')
          ? change
          : reverseChange(change)
    if (command.type === 'complete' && buffer.acknowledged === buffer.version) {
      // The next letter behind it begins a new line.
      buffer.finishedVersion = buffer.version
      buffer.restingRowId = this.caretRowId(buffer)
    }
  }

  /** Names the line of a new step, or gives null for the answer to one that Command+Z or Details replays.
   * @example const line = this.newLine(pending)
   */
  private newLine(pending: PendingCommand): FinishedHere | null {
    const { buffer, command, replacesId, pressed } = pending
    if (command.type === 'complete' && replacesId === undefined)
      return {
        id: command.completionId,
        title: pending.noticeTitle ?? null,
        lineId: command.rowId,
        completedAt: command.completedAt,
        timezone: command.timezone,
        noteId: command.categoryId,
      }
    return pressed
      ? { ...pressed, noteId: this.written?.categoryId ?? buffer.categoryId }
      : null
  }

  /** Finds the steps that finished or opened a line, on both sides of the history.
   * @example this.lineSteps(command.completionId)
   */
  private lineSteps(completionId: string): LineStep[] {
    return [...this.past, ...this.future].filter(
      (step): step is LineStep =>
        step.kind !== 'text' && step.line.id === completionId,
    )
  }

  /** Lets the history know a line under its new completion, after it was finished again.
   * @example this.renameLine(replacesId, command.completionId, command.rowId)
   */
  private renameLine(before: string, after: string, lineId: string): void {
    for (const step of this.lineSteps(before))
      step.line = { ...step.line, id: after, lineId }
    for (const step of [...this.past, ...this.future])
      if (step.kind === 'text')
        step.lines = new Map(
          [...step.lines].map(([id, text]) => [
            id === before ? after : id,
            text,
          ]),
        )
  }

  /** Finds the place of an answer in the history: below what was typed since the command was sent.
   * @param above - A step that is newer than the one that was taken back, wherever it stands.
   * @returns Where the step belongs, and its change in the text of that moment.
   * @example const { index, change } = this.placeChange(pending, textChange, undefined)
   */
  private placeChange(
    { buffer, version }: PendingCommand,
    textChange: TextChange | undefined,
    above: Step | undefined,
  ): { index: number; change: TextChange | null } {
    const isNewer = (step: Step): boolean =>
      step === above ||
      (step.noteId === buffer.categoryId && step.version > version)
    const found = this.past.findIndex(isNewer)
    const index = found < 0 ? this.past.length : found
    if (!textChange) return { index, change: null }
    const change = followChange(
      this.past.slice(index),
      buffer.categoryId,
      textChange,
      false,
    )
    // Letters went into the line itself meanwhile, so no older place is sure any more.
    if (!change) this.forgetTyping()
    return { index: Math.min(index, this.past.length), change }
  }

  /** Gives a line the spaces back that main takes away when it finishes one, so that older steps find their places.
   * @param wanted - The text that the note had at the step.
   * @param version - The version of the note before the step; letters that came since stay.
   * @returns Whether the note has that text now.
   * @example this.restoreSpaces(wanted, version)
   */
  private restoreSpaces(
    wanted: string | null,
    version: number | undefined,
  ): boolean {
    const buffer = this.current
    if (!buffer || wanted === null || buffer.version !== version) return false
    const change = findChange(rowsText(buffer.rows), wanted)
    if (!change) return true
    if ((change.removed + change.inserted).trim() !== '') return false
    const { start, removed } = change
    const { selection } = buffer
    this.write(buffer, wanted, { start, end: start + removed.length })
    buffer.selection = selection
    buffer.finishedVersion = buffer.version
    this.selectionRevision++
    this.publish()
    this.scheduleAutosave()
    return true
  }

  /** Lets the history follow a change that no step has, such as a line of an agent or the daily lines.
   * @param steps - One side of the history, or both when it is left out.
   * @example this.followFromOutside(null, buffer.categoryId, change)
   */
  private followFromOutside(
    steps: Step[] | null,
    noteId: string,
    change: TextChange,
  ): void {
    if (steps !== this.future) followChange(this.past, noteId, change, false)
    if (steps !== this.past) followChange(this.future, noteId, change, true)
    const isPlaced = (step: HistoryStep & { kind: string }): boolean =>
      step.kind !== 'text' || step.change !== null
    this.past = this.past.filter(isPlaced)
    this.future = this.future.filter(isPlaced)
  }

  /** Uses a bounded acknowledgement wait; timing out never implies that the command was not committed.
   * @example const result = await this.withDeadline(host.command(generation, command))
   */
  private async withDeadline<T>(request: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        request,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('Acknowledgement timed out')),
            12000,
          )
        }),
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  /** Releases only the matching challenge when an old reply or failed reload arrives.
   * An ordinary native reveal clears the barrier without a request ID.
   * @example this.releaseFlush(request.requestId)
   */
  private releaseFlush(requestId?: string): void {
    if (requestId === undefined || requestId === this.exitRequestId) {
      this.exitRequestId = null
      this.publish()
    }
  }

  /** Keeps account transitions private and ignores obsolete startup reads/status messages.
   * @example this.receive(snapshot)
   */
  private receive(snapshot: OfflineEditorSnapshot): void {
    if (this.isOlderSnapshot(snapshot, this.main)) return
    // A guarded initial snapshot must expose retained writing even while its save remains uncertain.
    if (
      this.main.phase === 'ready' &&
      snapshot.phase === 'ready' &&
      snapshot.generation === this.main.generation &&
      ((this.pending && this.pending.generation === snapshot.generation) ||
        this.uncertain.get(snapshot.workspace.ownerId)?.generation ===
          snapshot.generation ||
        this.current?.composing)
    ) {
      if (!this.deferred || !this.isOlderSnapshot(snapshot, this.deferred))
        this.deferred = snapshot
      return
    }
    if (snapshot.generation !== this.main.generation) {
      this.cancelAutosave()
      this.notice = null
      this.deferred = null
      this.exitRequestId = null
      // Another account has other notes.
      this.past = []
      this.future = []
      this.leftTexts.clear()
    }
    this.main = snapshot
    if (snapshot.phase !== 'ready') {
      this.current = null
      this.publish()
      return
    }
    this.reconcileCurrent()
    this.publish()
  }

  /**
   * Orders main publications independently of IPC delivery and unchanged disk revisions.
   * Initial connection and later notifications use this before replacing visible state;
   * hosts without sequence metadata retain the generation/workspace revision guards.
   * @example if (this.isOlderSnapshot(incoming, current)) return
   */
  private isOlderSnapshot(
    incoming: OfflineEditorSnapshot,
    current: OfflineEditorSnapshot,
  ): boolean {
    return (
      incoming.generation < current.generation ||
      (incoming.sequence !== undefined &&
        current.sequence !== undefined &&
        incoming.sequence < current.sequence) ||
      (incoming.phase === 'ready' &&
        current.phase === 'ready' &&
        incoming.generation === current.generation &&
        incoming.workspace.revision < current.workspace.revision)
    )
  }

  /** Reconciles a current durable view around live edits; pending commands defer base replacement.
   * @example this.reconcileCurrent()
   */
  private reconcileCurrent(): void {
    if (this.main.phase !== 'ready') return
    const { workspace, generation } = this.main
    // Reauthentication restores all retained drafts of this owner, including a failed inactive-category save.
    for (const retained of this.buffers)
      if (retained.ownerId === workspace.ownerId)
        retained.generation = generation
    let buffer = [...this.buffers].find(
      (item) =>
        item.ownerId === workspace.ownerId &&
        item.categoryId === workspace.selectedCategoryId,
    )
    if (!buffer) {
      const { selectedCategoryId, draft } = workspace
      const { length } = rowsText(draft.rows)
      // Writing goes on at the end of a list of lines. A text in a category for notes opens at its start, as files do.
      const usual = this.isForNotes(selectedCategoryId) ? 0 : length
      const { start, end } = readCaretPlace(selectedCategoryId, length) ?? {
        start: usual,
        end: usual,
      }
      buffer = {
        ownerId: workspace.ownerId,
        generation,
        categoryId: workspace.selectedCategoryId,
        base: workspace.draft,
        rows: workspace.draft.rows,
        version: 0,
        finishedVersion: 0,
        restingRowId: null,
        editedRowId: null,
        corrected: new Set(),
        gone: new Map(),
        acknowledged: 0,
        edits: [],
        selection: { start, end, direction: 'none' },
        selectionInputVersion: 0,
        composing: false,
        error: null,
        saveFailed: false,
      }
      buffer.restingRowId = this.caretRowId(buffer)
      this.buffers.add(buffer)
    }
    if (this.current !== buffer) this.selectionRevision++
    buffer.generation = generation
    if (this.current !== buffer) this.openHistory(buffer)
    this.current = buffer
    if (
      this.pending?.buffer === buffer ||
      this.uncertain.has(buffer.ownerId) ||
      buffer.composing
    )
      return
    if (workspace.draft.revision >= buffer.base.revision)
      this.acceptDraft(
        buffer,
        { categoryId: workspace.selectedCategoryId, draft: workspace.draft },
        buffer.acknowledged,
      )
    if (this.main.unsavedDraft && buffer.version === 0) {
      const dirty = this.main.unsavedDraft
      if (dirty.categoryId === buffer.categoryId) {
        buffer.edits = diffDraftRows(
          buffer.base.rows,
          dirty.rows,
          ++buffer.version,
        )
        buffer.rows = applyDraftEdits(buffer.base.rows, buffer.edits)
        buffer.error = 'Writing is not saved on this Mac.'
        buffer.saveFailed = true
      }
    }
  }

  /** Applies a durable row generation while replaying only unacknowledged local edits.
   * @example this.acceptDraft(buffer, record, acknowledgedVersion)
   */
  private acceptDraft(
    buffer: Buffer,
    record: OfflineDraftRecord,
    acknowledged: number,
    pending?: PendingCommand,
  ): void {
    const previous = buffer.rows
    buffer.categoryId = record.categoryId
    buffer.base = record.draft
    buffer.edits = buffer.edits.filter((edit) => edit.version > acknowledged)
    buffer.rows = applyDraftEdits(record.draft.rows, buffer.edits)
    const change = findChange(rowsText(previous), rowsText(buffer.rows))
    if (!change) return
    buffer.selection = remapEditorSelection(
      previous,
      buffer.rows,
      buffer.selection,
    )
    if (this.current !== buffer) return
    this.selectionRevision++
    const { type } = pending?.command ?? {}
    if (pending && (type === 'complete' || type === 'undo'))
      pending.textChange = change
    else this.followFromOutside(null, buffer.categoryId, change)
  }

  /** Applies replies to their affected category; selection or cross-category Undo cannot transplant text.
   * @example this.acceptWrittenDraft(pending, written)
   */
  private acceptWrittenDraft(
    pending: PendingCommand,
    record: OfflineDraftRecord,
  ): void {
    const { buffer, command } = pending
    const movingCurrent =
      command.type === 'moveCategory' && command.sourceId === buffer.categoryId
    if (
      command.type === 'save' ||
      movingCurrent ||
      record.categoryId === buffer.categoryId
    ) {
      if (record.categoryId !== buffer.categoryId) {
        for (const other of this.buffers)
          if (
            other !== buffer &&
            other.ownerId === buffer.ownerId &&
            other.categoryId === record.categoryId &&
            !other.edits.length
          )
            this.buffers.delete(other)
      }
      if (command.type === 'undo')
        openPendingRow(buffer, command.completionId, record)
      this.acceptDraft(buffer, record, buffer.acknowledged, pending)
      return
    }
    const target = [...this.buffers].find(
      (item) =>
        item.ownerId === buffer.ownerId &&
        item.categoryId === record.categoryId,
    )
    if (target) this.acceptDraft(target, record, target.acknowledged)
  }

  /** Bounds idle edit history while retaining captured versions that queued commands still need.
   * @example this.coalesce(buffer)
   */
  private coalesce(buffer: Buffer): void {
    if (this.queued > 0) return
    const pending = this.uncertain.get(buffer.ownerId)
    if (pending?.buffer === buffer) {
      const earlier = buffer.edits.filter(
        (edit) => edit.version <= pending.version,
      )
      buffer.edits = [
        ...earlier,
        ...diffDraftRows(pending.submittedRows, buffer.rows, buffer.version),
      ]
    } else
      buffer.edits = diffDraftRows(
        buffer.base.rows,
        buffer.rows,
        buffer.version,
      )
  }

  /** Keeps the original debounce; composition holds the timer until its final input settles.
   * @example this.scheduleAutosave()
   */
  private scheduleAutosave(): void {
    this.cancelAutosave()
    if (!this.current || this.current.composing) return
    const generation = this.current.generation
    this.timer = setTimeout(() => {
      this.timer = null
      void this.flush(generation)
    }, 400)
  }

  /** Clears only the renderer's pending autosave timer, never a durable command in flight.
   * @example this.cancelAutosave()
   */
  private cancelAutosave(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  /** Requires the captured account generation before a destructive editor command is dispatched.
   * @example if (!this.authorized(buffer, generation)) return false
   */
  private authorized(buffer: Buffer, generation: number): boolean {
    return (
      this.main.phase === 'ready' &&
      this.main.generation === generation &&
      this.main.workspace.ownerId === buffer.ownerId
    )
  }

  /** Records a recoverable failure only in its owning buffer; another account never sees its text or error.
   * @example return this.fail(buffer, 'Retry saving')
   */
  private fail(buffer: Buffer, message: string, saveFailed = true): false {
    buffer.error = message
    buffer.saveFailed = saveFailed
    this.publish()
    return false
  }

  /** Compares a captured caret without replacing later selection movement from keyboard/pointer input.
   * @example this.sameSelection(captured, current)
   */
  private sameSelection(
    left: EditorSelection,
    right: EditorSelection,
  ): boolean {
    return (
      left.start === right.start &&
      left.end === right.end &&
      left.direction === right.direction
    )
  }

  /** Publishes a fresh immutable snapshot only when state changes, omitting locked account data entirely.
   * @example this.publish()
   */
  private publish(): void {
    const buffer = this.main.phase === 'ready' ? this.current : null
    const owned = buffer
      ? [...this.buffers].filter(
          (item) =>
            item.ownerId === buffer.ownerId &&
            item.generation === buffer.generation,
        )
      : []
    const failed = Boolean(
      owned.some((item) => item.saveFailed) ||
      (this.main.phase === 'ready' && this.main.storageError),
    )
    this.snapshot = {
      main: this.main,
      text: buffer ? rowsText(buffer.rows) : '',
      save: failed
        ? 'failed'
        : buffer &&
            (owned.some((item) => item.edits.length > 0) ||
              this.pending?.buffer.ownerId === buffer.ownerId)
          ? 'saving'
          : 'saved',
      error: buffer?.error ?? null,
      busy: this.queued > 0,
      exitPending: this.exitRequestId !== null,
      unsavedCategoryCount: owned.filter(
        (item) => item.edits.length > 0 || item.saveFailed,
      ).length,
      selection: buffer ? { ...buffer.selection } : EMPTY_SELECTION,
      selectionRevision: this.selectionRevision,
      notice: buffer ? this.notice : null,
    }
    for (const listener of this.listeners) listener()
  }
}
