import type { OfflineEditorAPI } from '@corelive/desktop-contract/offline-editor-api'
import type {
  DraftRow,
  OfflineDraft,
} from '@corelive/desktop-contract/offline-workspace'
import type {
  OfflineCompletion,
  OfflineDraftRecord,
  OfflineEditorSnapshot,
  OfflineWorkspaceView,
  UnsavedDraft,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import {
  lineStartOffset,
  normalizeCompletedTitle,
} from '@corelive/live-editor/checkbox-lines'
import { getKeepLineIntent } from '@corelive/live-editor/keep-line'

import { forgetCaretPlace, keepCaretPlace, takeCaretPlace } from './caretPlace'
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

type Buffer = {
  ownerId: string
  generation: number
  categoryId: string
  base: OfflineDraft
  rows: DraftRow[]
  version: number
  /** The version that the last finish was made of; letters typed since then make a higher one. */
  finishedVersion: number
  acknowledged: number
  edits: DraftEdit[]
  selection: EditorSelection
  selectionInputVersion: number
  composing: boolean
  error: string | null
  saveFailed: boolean
}
type SaveCommand = Extract<WorkspaceCommand, { type: 'save' }>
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
}
type CompletionNotice = { id: string; title: string }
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
/** Command types whose definite refusals are form state, not storage failures. */
const CATEGORY_COMMAND_TYPES: ReadonlySet<WorkspaceCommand['type']> = new Set([
  'categoryCreate',
  'categoryRename',
  'categoryRecolor',
  'categorySetNotesOnly',
  'categoryReparent',
  'categoryDelete',
  'syncDetailAction',
])
/** Reasons after which nobody knows whether the command was saved, or after which a new try can save it. */
const STORAGE_FAILURES: ReadonlySet<string> = new Set([
  'storage-failed',
  'worker-unavailable',
  'invalid-reply',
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
}

/** A finished line that Details, Your year or the note can open again. Its record tells everything else. */
export interface UndoneLine {
  id: string
  title: string | null
}

/** A line that was finished in this window, for Command+Z. */
interface FinishedHere extends UndoneLine {
  noteId: string
}

/** Finds the open row that Undo gave its words back. Another row can have the same words, and an agent can
 * have given this one others, so nothing else will do.
 * @example findOpenedRow(rows, undone)?.id
 */
function findOpenedRow(
  rows: DraftRow[],
  undone: OfflineCompletion,
): DraftRow | undefined {
  return rows.find(
    ({ id, text, completionId }) =>
      id === undone.lineId &&
      text === undone.rawText &&
      completionId === undefined,
  )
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
  /** The note that was chosen here, until main has saved the choice. It is open already, and takes the letters. */
  private opened: Buffer | null = null
  /** Writing that main could not save for the page before this one, and that this page has not taken in yet. */
  private untaken: UnsavedDraft[] = []
  /** Whether main holds writing that the disk has not taken. It lets go of it only when this page says so. */
  private isKeptByMain = false
  /** How many notes were chosen here. Only the last choice counts, also when an earlier one is answered later. */
  private choices = 0
  private pending: PendingCommand | null = null
  private categoryRefusal: {
    commandId: string
    reason: string
    detail?: string
  } | null = null
  private deferred: Extract<OfflineEditorSnapshot, { phase: 'ready' }> | null =
    null
  private readonly uncertain = new Map<string, PendingCommand>()
  /** The rows whose finish has no answer yet, each with the version of its note when it was asked for. */
  private readonly completing = new Map<string, number>()
  private tail: Promise<unknown> = Promise.resolve()
  private queued = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private cleanups: (() => void)[] = []
  private connection = 0
  private initializing = false
  private selectionRevision = 0
  private notice: CompletionNotice | null = null
  /** The last finish with the place of the caret right after it, for {@link finishedAndGone}. */
  private atFinish:
    | (Pick<Buffer, 'version' | 'selectionInputVersion'> & {
        id: string
        buffer: Buffer
      })
    | null = null
  /** The lines that were finished since the writer last typed, the newest at the end; Command+Z takes them back one by one. */
  private finishedSinceTyping: FinishedHere[] = []
  /** The lines that were opened again since then, for Shift+Command+Z. */
  private reopened: FinishedHere[] = []
  private exitRequestId: string | null = null
  /** The note that the last accepted command wrote; {@link undo} reads it. */
  private written: OfflineDraftRecord | null = null
  /** The records that Undo opened in this window as its answers had them, for {@link finishAgain}. */
  private readonly undone = new Map<string, OfflineCompletion>()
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
    this.opened = null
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
        // Without an exit the writer goes on typing, and what is typed meanwhile is saved as usual.
        if (!request.keepsWriting) {
          this.exitRequestId = request.requestId
          this.rememberCaret()
          this.publish()
        }
        const openNoteId = this.current?.categoryId ?? null
        const release = (): void => this.releaseFlush(request.requestId)
        const saving = request.keepsWriting
          ? this.saveTyped(request.generation, request.waitsForWord === true)
          : this.flush(request.generation)
        void saving
          .then(async (saved) => {
            const accepted = await this.host.replyFlush(
              request,
              saved,
              openNoteId,
            )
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
        const newest: OfflineEditorSnapshot =
          queued && !this.isOlderSnapshot(queued, snapshot) ? queued : snapshot
        // What this very page has sent is not missing here.
        if (newest.phase === 'ready') {
          this.isKeptByMain = newest.unsavedDrafts !== undefined
          this.untaken = (newest.unsavedDrafts ?? []).filter(
            ({ categoryId }) =>
              !this.findBuffer(newest.workspace.ownerId, categoryId)?.version,
          )
        }
        this.receive(newest)
        // In the queue, so that no exit before its end can take all writing for saved.
        if (this.untaken.length > 0)
          await this.enqueue(async () => this.takeInUnsaved())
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
    if (
      !buffer ||
      this.main.phase !== 'ready' ||
      rowsText(buffer.rows) === text
    )
      return
    this.finishedSinceTyping = []
    this.reopened = []
    const change = editDraftRows(buffer.rows, text, range, ++buffer.version)
    buffer.rows = change.rows
    buffer.edits.push(change.edit)
    this.coalesce(buffer)
    this.publish()
    this.scheduleAutosave()
  }

  /** Records the live DOM selection without rerendering on each arrow key or pointer movement.
   * @example store.setSelection(selection)
   */
  setSelection(selection: EditorSelection): void {
    if (!this.current) return
    if (!this.sameSelection(this.current.selection, selection))
      this.current.selectionInputVersion++
    this.current.selection = { ...selection }
  }

  /** Tells whether the writer has moved the caret since the store knew its place. The store moves it too, after a finish.
   * @example if (store.hasCaretMoved(selection)) putAnswerAway()
   */
  hasCaretMoved(selection: EditorSelection): boolean {
    return !this.sameSelection(this.getSelection(), selection)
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
      // A line that was finished meanwhile gets its mark now; see {@link send}.
      this.reconcileCurrent()
      this.publish()
      this.scheduleAutosave()
    }
  }

  /** Saves what is typed up to now for a file, an agent or a hide, and leaves later typing to the next save.
   * @param waitsForWord - A word that is being composed belongs to it, so the save waits until it is in the text.
   * @returns Whether that text and the choice of the note are on disk. With such a word and nobody who waits, no.
   * @example const saved = await this.saveTyped(request.generation, true)
   */
  private async saveTyped(
    generation: number,
    waitsForWord: boolean,
  ): Promise<boolean> {
    if (this.initializing) return false
    if (this.current?.composing && !waitsForWord) return false
    if (this.current?.composing)
      await new Promise<void>((resolve) =>
        this.compositionWaiters.push(resolve),
      )
    const captures = [...this.buffers]
      .filter((buffer) => buffer.generation === generation)
      .map((buffer) => ({ buffer, version: buffer.version }))
    return this.enqueue(async () => {
      if (!(await this.saveAll(captures, generation))) return false
      // Whoever asked means the note on the screen, and main has to know it.
      return this.saveChoice(generation)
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
      if (!(await this.saveAll(captures, generation))) return false
      // Resolving a previous-generation command can expose newer retained edits in that same account.
      const started = Date.now()
      for (let pass = 0; pass < 8 && Date.now() - started < 10000; pass++) {
        const remaining = [...this.buffers].filter(
          (buffer) =>
            buffer.generation === generation && buffer.edits.length > 0,
        )
        if (!remaining.length) {
          // Only a choice that could not be saved before is still there. All writing is safe without it.
          await this.saveChoice(generation)
          return true
        }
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

  /** Saves the writing of several notes, each up to its version, and what the page before this one could not save.
   * @returns Whether all of it is on the disk. After a refusal, main has the letters of every note, for a page that
   * starts anew.
   * @example if (!(await this.saveAll(captures, generation))) return false
   */
  private async saveAll(
    captures: { buffer: Buffer; version: number }[],
    generation: number,
  ): Promise<boolean> {
    const isTaken = await this.takeInUnsaved()
    let isSaved = true
    for (const { buffer, version } of captures)
      isSaved &&= await this.saveThrough(buffer, generation, version)
    // What was just taken in is no part of the versions.
    for (const buffer of [...this.buffers])
      if (buffer.generation === generation && buffer.saveFailed)
        isSaved &&= await this.saveThrough(buffer, generation, buffer.version)
    this.tellUnsaved(generation)
    return isSaved && isTaken
  }

  /** What a page that starts anew needs, to bring the letters of a note back.
   * @example const draft = this.unsavedOf(buffer)
   */
  private unsavedOf(buffer: Buffer): UnsavedDraft {
    const ids = new Set(buffer.rows.map(({ id }) => id))
    return {
      ...this.saveCommandOf(buffer, buffer.rows),
      removedIds: buffer.base.rows.flatMap(({ id }) =>
        ids.has(id) ? [] : [id],
      ),
    }
  }

  /** Lists for main what the disk has not taken, or that nothing is left. When this page dies, the next one shows it.
   * @example this.tellUnsaved(generation)
   */
  private tellUnsaved(generation: number): void {
    const own = [...this.buffers].filter(
      (buffer) => buffer.generation === generation && buffer.edits.length > 0,
    )
    // Letters that only wait for the next save are no news for main.
    const isRefused =
      this.untaken.length > 0 || own.some(({ saveFailed }) => saveFailed)
    if (!isRefused && !this.isKeptByMain) return
    const drafts = isRefused
      ? [...own.map((buffer) => this.unsavedOf(buffer)), ...this.untaken]
      : []
    this.isKeptByMain = drafts.length > 0
    void this.host.keepUnsaved(generation, drafts).catch(() => undefined)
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
   * @param buffer - The note with the line, when another one can be open by now.
   * @example await store.completeAt(textarea.selectionStart)
   */
  async completeAt(
    caret: number,
    time?: FinishTime,
    buffer: Buffer | null = this.current,
  ): Promise<boolean> {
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
    const { completionId, completedAt, timezone } = time ?? {
      completionId: crypto.randomUUID(),
      completedAt: Date.now(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }
    this.completing.set(row.id, version)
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
        // An agent can have taken the row away meanwhile, or given it other words.
        if (
          !buffer.base.rows.some(
            ({ id, text }) => id === row.id && text === row.text,
          )
        )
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
          // Somebody can have gone to another note since, and finds the caret here later.
          if (this.current === buffer) this.selectionRevision++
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
      if (index < 0) continue
      const caret = lineStartOffset(rowsText(buffer.rows), index)
      const completionId = crypto.randomUUID()
      const time = {
        completionId,
        completedAt: Date.now(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }
      if (await this.completeAt(caret, time, buffer))
        finished.push(completionId)
    }
    return { hasOpenLine: open.length > 0, finished }
  }

  /** Finds the completion of the finished line at the caret, to offer Undo for it.
   * @returns Its id, or null for a line that was typed with its mark.
   * @example store.completionAt(field.selectionStart)
   */
  completionAt(caret: number): string | null {
    const rows = this.current?.rows ?? []
    const index = rowsText(rows).slice(0, caret).split('\n').length - 1
    return rows[index]?.completionId ?? null
  }

  /** Finds the line that was just finished and has left the note, until somebody types or moves the caret.
   * With "Clear finished lines", no line in the note can say that it is finished, and Undo would have no place.
   * Without it, somebody else took the line out, and the caret stands at another one.
   * @returns The id of its completion, or null.
   * @example const id = store.finishedAndGone()
   */
  finishedAndGone(): string | null {
    const last = this.atFinish
    const isAtFinish =
      last !== null &&
      this.main.phase === 'ready' &&
      this.main.workspace.preferences.settings.liveEditorClearOnComplete &&
      last.buffer === this.current &&
      last.version === last.buffer.version &&
      last.selectionInputVersion === last.buffer.selectionInputVersion
    if (!isAtFinish) return null
    const isInNote = last.buffer.rows.some(
      ({ completionId }) => completionId === last.id,
    )
    return isInNote ? null : last.id
  }

  /** Whether nothing was typed since the last finish in the open note, or since it opened.
   * @example if (store.isAfterFinish()) startNewLine()
   */
  isAfterFinish(): boolean {
    return this.current?.version === this.current?.finishedVersion
  }

  /** Whether the caret is at the end of the line that is being finished, and nothing was typed since the key.
   * Its mark comes with the answer, so {@link isAfterFinish} cannot tell it yet.
   * @example if (store.isFinishingAt(field.selectionStart)) startNewLine()
   */
  isFinishingAt(caret: number): boolean {
    if (!this.current) return false
    const { rows, version } = this.current
    const above = rowsText(rows).slice(0, caret).split('\n')
    const row = rows[above.length - 1]
    return (
      row !== undefined &&
      row.text === above.at(-1) &&
      this.completing.get(row.id) === version
    )
  }

  /** Finds the line that Command+Z takes back, or null when the writer has typed since.
   * It works longer than the Undo button is shown, and only in the note that holds the line.
   * @example const line = store.lastFinish()
   */
  lastFinish(): FinishedHere | null {
    return (
      this.finishedSinceTyping
        .filter(({ noteId }) => noteId === this.current?.categoryId)
        .at(-1) ?? null
    )
  }

  /** Finishes the line again that was just opened, with its old time; Shift+Command+Z asks for it.
   * Before the answer to its Undo nobody knows its row, so the line waits for the next press.
   * @returns Whether there was such a line, so that the browser does not redo typing as well.
   * @example if (store.redoFinish()) event.preventDefault()
   */
  redoFinish(): boolean {
    const last = this.reopened.at(-1)
    if (!last || last.noteId !== this.current?.categoryId) return false
    if (!this.undone.has(last.id)) return true
    this.reopened.pop()
    void this.finishAgain(last, last.noteId)
    return true
  }

  /**
   * Finishes a line again after Undo, with the time and the category it had, so that it goes back to its day.
   *
   * "Finish again" beside the result of Undo calls it. The line can be in a note that is not open.
   * The answer to Undo names the row and has the time and the category, which an agent can have corrected.
   * @param line - The line that Undo opened.
   * @param noteId - The note that got its text, from {@link undo}.
   * @param completionId - The id of its new record, so that a list can follow the line.
   * @returns
   * - `finished`: as it was before Undo
   * - `in-note`: finished, but in the category of the note, because the other one refused it
   * - `refused`: the line is no longer there, has other words or could not be saved
   * @example await store.finishAgain(line, noteId)
   */
  async finishAgain(
    { id }: Pick<UndoneLine, 'id'>,
    noteId: string,
    completionId: string = crypto.randomUUID(),
  ): Promise<'finished' | 'in-note' | 'refused'> {
    const undone = this.undone.get(id)
    if (!undone) return 'refused'
    const time = {
      completionId,
      completedAt: undone.completedAt,
      timezone:
        undone.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    }
    const isFinished =
      this.current?.categoryId === noteId
        ? await this.finishRow(undone, time)
        : await this.finishRowElsewhere(undone, time, noteId)
    if (!isFinished) return 'refused'
    // The text can stand in another note than the line belongs to, after "Change category".
    const isMoved =
      undone.categoryId === noteId ||
      (await this.command({
        type: 'moveCompletion',
        commandId: crypto.randomUUID(),
        completionId: time.completionId,
        categoryId: undone.categoryId,
      }))
    return isMoved ? 'finished' : 'in-note'
  }

  /** Finishes a row of the open note, for {@link finishAgain}.
   * @example await this.finishRow(undone, time)
   */
  private async finishRow(
    undone: OfflineCompletion,
    time: FinishTime,
  ): Promise<boolean> {
    const rows = this.current?.rows ?? []
    const row = findOpenedRow(rows, undone)
    return (
      row !== undefined &&
      this.completeAt(lineStartOffset(rowsText(rows), rows.indexOf(row)), time)
    )
  }

  /** Finishes a row of a note that is not open, for {@link finishAgain}. Only the answer to Undo shows its rows.
   * @example await this.finishRowElsewhere(undone, time, noteId)
   */
  private async finishRowElsewhere(
    undone: OfflineCompletion,
    time: FinishTime,
    noteId: string,
  ): Promise<boolean> {
    if (this.written?.categoryId !== noteId || this.isForNotes(noteId))
      return false
    const { rows, revision } = this.written.draft
    const row = findOpenedRow(rows, undone)
    if (!row) return false
    return this.command({
      type: 'complete',
      commandId: crypto.randomUUID(),
      categoryId: noteId,
      baseRevision: revision,
      rowId: row.id,
      ...time,
    })
  }

  /** Flushes writing before Undo or a repair changes its durable rows/references. A chosen or new note opens at once.
   * @returns Whether main has done it. Nobody has to wait for that after a `select`.
   * @example await store.command({ type: 'undo', commandId, completionId })
   */
  async command(command: WorkspaceCommand): Promise<boolean> {
    const buffer = this.current
    if (!buffer || this.main.phase !== 'ready' || buffer.composing) return false
    const generation = buffer.generation
    if (command.type === 'categoryCreate') {
      const isCreated = this.createNow(command, buffer)
      if (isCreated !== null) return isCreated
    }
    const isOpen =
      command.type === 'select' && this.openNow(command.categoryId, buffer)
    const choice = command.type === 'select' ? ++this.choices : null
    const captures = [...this.buffers]
      .filter(
        (item) =>
          item.ownerId === buffer.ownerId && item.generation === generation,
      )
      .map((item) => ({ buffer: item, version: item.version }))
    this.cancelAutosave()
    return this.enqueue(async () => {
      for (const capture of captures)
        if (
          !(await this.saveThrough(capture.buffer, generation, capture.version))
        )
          return false
      if (!this.authorized(buffer, generation)) return false
      if (isOpen) return this.saveChoice(generation, command.commandId)
      // Somebody has chosen another note since.
      if (choice !== null && choice !== this.choices) return true
      const { opened } = this
      const isDone = await this.send({
        buffer,
        generation,
        version: buffer.acknowledged,
        submittedRows: buffer.base.rows,
        command,
      })
      if (choice !== null && isDone && opened && this.opened === opened) {
        // This choice had no rows at its press. It is later than the one that is open here.
        this.opened = null
        this.reconcileCurrent()
      }
      return isDone
    })
  }

  /**
   * Opens a note at the moment of the press, so that the next letter goes into it. {@link saveChoice} tells main.
   *
   * The page stands still until main has read the rows, and the keys wait. Without an answer the note before stays
   * open, where the writer sees the letters, and the chosen one opens when main has saved the choice.
   * @param before - The note that is open now.
   * @returns Whether the chosen note is open.
   * @example const isOpen = this.openNow(categoryId, buffer)
   */
  private openNow(categoryId: string, before: Buffer): boolean {
    if (categoryId === before.categoryId) return this.opened === before
    const { ownerId, generation } = before
    const known = this.findBuffer(ownerId, categoryId)
    /** Main can still tell the rows from before a save that is on its way. */
    const isOnItsWay = (note: Buffer | undefined): boolean =>
      note !== undefined && this.uncertain.get(ownerId)?.buffer === note
    const record = isOnItsWay(known)
      ? null
      : this.host.draftNow(generation, categoryId)
    if (record) this.followInto(record, true)
    // The category can have gone into another one, and then this is the note of that one.
    const buffer = record
      ? (this.findBuffer(ownerId, record.categoryId) ??
        this.addBuffer(ownerId, generation, record))
      : known
    if (!buffer) {
      // The next letters are meant for the other note, and may not replace what is selected here.
      const { end } = before.selection
      before.selection = { start: end, end, direction: 'none' }
      this.selectionRevision++
      this.publish()
      return false
    }
    if (
      record &&
      !isOnItsWay(buffer) &&
      record.draft.revision >= buffer.base.revision
    )
      this.acceptDraft(buffer, record, buffer.acknowledged)
    this.opened = buffer
    this.reconcileCurrent()
    this.publish()
    return true
  }

  /** Saves which note is open. An earlier choice is not sent any more when a later one has taken its place.
   * @returns Whether main knows which note is open.
   * @example await this.saveChoice(generation)
   */
  private async saveChoice(
    generation: number,
    commandId: string = crypto.randomUUID(),
  ): Promise<boolean> {
    const buffer = this.opened
    if (!buffer) return true
    return this.send({
      buffer,
      generation,
      version: buffer.acknowledged,
      submittedRows: buffer.base.rows,
      command: { type: 'select', commandId, categoryId: buffer.categoryId },
    })
  }

  /**
   * Makes a category while the page stands still, and opens its note before the next letter.
   *
   * It has to wait for main, because main can refuse the name, and then there is no such note. It does not wait for
   * the commands before it: they change other notes. They are settled right after it, also one that has failed. A
   * choice among them would open its note after this one, so the new note is chosen again behind them.
   * @param before - The note that is open now.
   * @returns Whether the category was made, or null when the command has to go the usual way.
   * @example const isCreated = this.createNow(command, buffer)
   */
  private createNow(
    command: Extract<WorkspaceCommand, { type: 'categoryCreate' }>,
    { ownerId, generation }: Buffer,
  ): boolean | null {
    const result = this.host.commandNow(generation, command)
    // The same command again answers what became of the first try.
    if (!result || (!result.ok && this.isUnsettled(result.reason))) return null
    if (!result.ok) {
      this.refuseCategory(command, result.reason, result.detail)
      return false
    }
    if (!result.workspace) return null
    this.opened = null
    this.acceptView(ownerId, generation, result.workspace)
    this.reconcileCurrent()
    const isBehind = this.queued > 0 || this.uncertain.has(ownerId)
    if (isBehind) this.opened = this.current
    // The letters of the note before must not wait for a pause in this one.
    if (isBehind || [...this.buffers].some(({ edits }) => edits.length > 0))
      void this.flush(generation)
    this.publish()
    return true
  }

  /**
   * Puts the text of a finished task back into its note.
   * @returns
   * - The id of the note that received the text; it can differ from the task's category after a move
   * - Null when nothing was put back
   * @example const noteId = await store.undo(completion.id)
   */
  async undo(completionId: string): Promise<string | null> {
    // The line leaves the list now, so a second Command+Z before the answer takes the one before it.
    const finish = this.finishedSinceTyping.find(
      ({ id }) => id === completionId,
    )
    if (finish) {
      this.finishedSinceTyping = this.finishedSinceTyping.filter(
        (each) => each !== finish,
      )
      this.reopened.push(finish)
    }
    if (this.atFinish?.id === completionId) this.atFinish = null
    const accepted = await this.command({
      type: 'undo',
      commandId: crypto.randomUUID(),
      completionId,
    })
    if (!accepted && finish) {
      this.reopened = this.reopened.filter((each) => each !== finish)
      this.finishedSinceTyping.push(finish)
    }
    return accepted ? (this.written?.categoryId ?? null) : null
  }

  /** Tells whether the last Undo had to write a new line, because the note no longer had the finished one as it was.
   * @example const noteId = await store.undo(id); if (store.hasWrittenNewLine()) explain()
   */
  hasWrittenNewLine(): boolean {
    return this.written?.isNewLine === true
  }

  /**
   * Runs a category command and reports its definite outcome.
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
      command: this.saveCommandOf(buffer, rows),
    }
    const isSaved = await this.send(pending)
    if (isSaved && refusal) uncertain!.buffer.error = refusal
    return isSaved
  }

  /** Writes down the save of a note.
   * @example const command = this.saveCommandOf(buffer, rows)
   */
  private saveCommandOf(
    { categoryId, base }: Buffer,
    rows: DraftRow[],
  ): SaveCommand {
    return {
      type: 'save',
      commandId: crypto.randomUUID(),
      categoryId,
      baseRevision: base.revision,
      rows,
    }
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
      if (!result.ok) {
        // Main keeps a save that the disk has refused.
        this.isKeptByMain ||= command.type === 'save'
        return await this.rejectCommand(pending, result.reason, result.detail)
      }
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
      if (written?.undone) this.undone.set(written.undone.id, written.undone)
      // The mark above an open word of an input method would cut the word in two, so it waits for its end. So do the
      // rows of a chosen note that somebody else has changed. A command that comes next needs the new note now.
      const isWordOpen =
        (command.type === 'complete' || command.type === 'select') &&
        buffer.composing &&
        this.queued === 1
      if (written && !isWordOpen) this.acceptWrittenDraft(pending, written)
      if (
        command.type === 'select' &&
        this.opened?.categoryId === command.categoryId
      )
        this.opened = null
      if (result.workspace)
        this.acceptView(buffer.ownerId, generation, result.workspace)
      this.acceptNotice(pending)
      this.acceptFinish(pending)
      buffer.error = null
      buffer.saveFailed = false
      // Not every save belongs to a flush, and main must not show an older one beside it.
      if (this.isKeptByMain) this.tellUnsaved(generation)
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
    // A definite category refusal is the form's state, never the storage error.
    if (CATEGORY_COMMAND_TYPES.has(command.type) && !this.isUnsettled(reason)) {
      this.uncertain.delete(buffer.ownerId)
      this.refuseCategory(command, reason, detail)
      return false
    }
    // Main refused completing an already finished row in keep mode: an intentional no-op, not a save failure.
    if (reason === 'finished-line' && command.type === 'complete') {
      this.uncertain.delete(buffer.ownerId)
      // A fresh Cmd+Enter stays a no-op (false). A retried lost reply is now settled (true), so saveThrough
      // continues to the save whose ACK clears the failure that lost reply recorded.
      return pending.isRetryAfterLostReply === true
    }
    if (await this.catchUp(pending, reason))
      return command.type === 'select'
        ? this.saveChoice(generation)
        : this.saveThrough(
            buffer,
            generation,
            pending.version,
            (pending.rebaseAttempts ?? 0) + 1,
          )
    return this.explainRefusal(pending, reason)
  }

  /**
   * Reads a note again after a refusal that only says that somebody else was faster: its rows have changed, or its
   * category has gone into another one, where the letters follow. An unknown result must keep its command instead.
   * @returns Whether the save or the choice can be sent anew, with the note as it is now.
   * @example if (await this.catchUp(pending, reason)) return this.saveChoice(generation)
   */
  private async catchUp(
    { buffer, generation, command, rebaseAttempts = 0 }: PendingCommand,
    reason: string,
  ): Promise<boolean> {
    if (command.type !== 'save' && command.type !== 'select') return false
    // A choice whose rows came too late was sent from the note before. That one goes nowhere.
    if (command.type === 'select' && command.categoryId !== buffer.categoryId)
      return false
    const isGone = reason === 'category-unavailable'
    if ((!isGone && reason !== 'revision-conflict') || rebaseAttempts >= 3)
      return false
    const record = await this.host
      .draft(generation, command.categoryId)
      .catch(() => null)
    // Nobody has taken over a category that is gone without a trace.
    if (!record || (isGone && record.categoryId === command.categoryId))
      return false
    this.uncertain.delete(buffer.ownerId)
    this.pending = null
    this.moveBuffer(buffer, record)
    return true
  }

  /** Says at the note why a command was refused, and keeps the command when its storage may still have done it.
   * @example return this.explainRefusal(pending, reason)
   */
  private explainRefusal(pending: PendingCommand, reason: string): false {
    const { buffer, command } = pending
    const isStorageFailure = STORAGE_FAILURES.has(reason)
    if (!isStorageFailure) {
      this.uncertain.delete(buffer.ownerId)
      pending.isRefused = true
    }
    const isAtRisk = isStorageFailure || command.type === 'save'
    if (isAtRisk && reason !== 'account-changed')
      return this.fail(
        buffer,
        'Could not save writing on this Mac. Retry or copy your writing.',
      )
    if (command.type === 'select' && this.opened === buffer) {
      // There is no such note. The one before is open again.
      this.opened = null
      this.reconcileCurrent()
    }
    return this.fail(
      command.type === 'select' ? (this.current ?? buffer) : buffer,
      // Command+Enter has no dialog.
      (reason === 'revision-conflict' && command.type === 'complete'
        ? 'The line changed before it could be completed. Try again.'
        : REFUSALS[reason]) ??
        'That change could not be applied. Your writing is still saved.',
      isAtRisk,
    )
  }

  /** Whether a refusal does not settle a command: it can be saved all the same, or the same one can be saved later.
   * @example if (this.isUnsettled(result.reason)) return null
   */
  private isUnsettled(reason: string): boolean {
    return STORAGE_FAILURES.has(reason) || reason === 'account-changed'
  }

  /** Keeps why main refused a category command, for {@link categoryCommand}.
   * @example this.refuseCategory(command, 'name-taken-local')
   */
  private refuseCategory(
    { commandId }: WorkspaceCommand,
    reason: string,
    detail?: string,
  ): void {
    this.categoryRefusal = { commandId, reason, ...(detail ? { detail } : {}) }
  }

  /** Accepts only the latest same-account workspace projection while preserving fresher sync status.
   * @example this.acceptView(buffer.ownerId, generation, workspace)
   */
  private acceptView(
    ownerId: string,
    generation: number,
    workspaceResult: OfflineWorkspaceView,
  ): void {
    const deferred =
      this.deferred?.generation === generation ? this.deferred : null
    // Command settlement preserves buffers, but only this connection's snapshot can authorize display.
    if (
      !this.initializing &&
      this.main.phase === 'ready' &&
      this.main.generation === generation &&
      workspaceResult.ownerId === ownerId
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
    )
      this.notice = { id: command.completionId, title: pending.noticeTitle }
    if (command.type === 'undo' && this.notice?.id === command.completionId)
      this.notice = null
  }

  /** Remembers a saved finish for Command+Z, also when only a Retry got the answer.
   * Letters typed while the answer was on its way are what Command+Z has to take back first.
   * @example this.acceptFinish(pending)
   */
  private acceptFinish({ buffer, command, noticeTitle }: PendingCommand): void {
    if (
      command.type !== 'complete' ||
      command.categoryId !== buffer.categoryId ||
      buffer.acknowledged !== buffer.version
    )
      return
    buffer.finishedVersion = buffer.version
    this.atFinish = {
      id: command.completionId,
      buffer,
      version: buffer.version,
      selectionInputVersion: buffer.selectionInputVersion,
    }
    this.finishedSinceTyping.push({
      id: command.completionId,
      title: noticeTitle ?? null,
      noteId: command.categoryId,
    })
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
      // The caret goes on from here, so a page that dies later must not come back to this place.
      if (this.current) forgetCaretPlace()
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
      this.opened = null
    }
    this.main = snapshot
    if (snapshot.phase !== 'ready') {
      this.current = null
      this.opened = null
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
    const selected = {
      categoryId: workspace.selectedCategoryId,
      draft: workspace.draft,
    }
    this.followInto(selected, false)
    const buffer =
      this.opened ??
      this.findBuffer(workspace.ownerId, selected.categoryId) ??
      this.addBuffer(workspace.ownerId, generation, selected)
    if (this.current !== buffer) this.selectionRevision++
    buffer.generation = generation
    this.current = buffer
    if (
      this.pending?.buffer === buffer ||
      this.uncertain.has(buffer.ownerId) ||
      buffer.composing
    )
      return
    if (
      buffer.categoryId === selected.categoryId &&
      selected.draft.revision >= buffer.base.revision
    )
      this.acceptDraft(buffer, selected, buffer.acknowledged)
  }

  /** Brings back writing that main could not save for the page before this one.
   * @example this.restoreUnsaved(buffer, unsaved)
   */
  private restoreUnsaved(buffer: Buffer, unsaved: UnsavedDraft): void {
    this.untaken = this.untaken.filter((each) => each !== unsaved)
    // A line that stands on the disk and not here any more was changed or deleted in letters that are not saved yet.
    const known = new Set(
      [...buffer.base.rows, ...buffer.rows].map(({ id }) => id),
    )
    const isAsItWas =
      unsaved.categoryId === buffer.categoryId &&
      unsaved.baseRevision === buffer.base.revision &&
      buffer.version === 0
    const rows = isAsItWas
      ? unsaved.rows
      : // Somebody has changed the note since, or another one has taken over. Lines that are not there come back, and
        // those that were changed or deleted then go.
        [
          ...buffer.rows.filter(({ id }) => !unsaved.removedIds?.includes(id)),
          ...unsaved.rows.filter(({ id }) => !known.has(id)),
        ]
    const before = buffer.rows
    buffer.edits = diffDraftRows(buffer.base.rows, rows, ++buffer.version)
    buffer.rows = applyDraftEdits(buffer.base.rows, buffer.edits)
    // A caret at the end stays behind the last letter. Anywhere else, it stays in its line.
    const end = rowsText(buffer.rows).length
    buffer.selection =
      buffer.selection.end === rowsText(before).length
        ? { start: end, end, direction: 'none' }
        : remapEditorSelection(before, buffer.rows, buffer.selection)
    buffer.error = 'Writing is not saved on this Mac.'
    buffer.saveFailed = true
  }

  /** Does the same for the notes that are not open. Nobody would see otherwise that they have unsaved writing.
   * @returns Whether this page knows of all unsaved writing. When a note cannot be read, Retry and each exit try again.
   * @example if (!(await this.takeInUnsaved())) return false
   */
  private async takeInUnsaved(): Promise<boolean> {
    for (const unsaved of this.untaken) {
      if (this.main.phase !== 'ready') return false
      const { generation, workspace } = this.main
      const { ownerId, categories, selectedCategoryId, draft } = workspace
      const isListed = categories.some(({ id }) => id === unsaved.categoryId)
      const record = await this.host
        .draft(generation, unsaved.categoryId)
        // A category that is gone without a trace has no note any more, so its writing comes into the open one.
        .catch(() =>
          isListed ? null : { categoryId: selectedCategoryId, draft },
        )
      if (!record) continue
      const buffer =
        this.findBuffer(ownerId, record.categoryId) ??
        this.addBuffer(ownerId, generation, record)
      if (this.untaken.includes(unsaved)) this.restoreUnsaved(buffer, unsaved)
    }
    return this.untaken.length === 0
  }

  /**
   * Lets the notes go on in the one that took over their categories, before somebody writes in the same line of both.
   *
   * An agent, Settings or the sync can merge a category into another one at any moment. Whoever writes in it then
   * goes on in the same line, with the letters that are not saved yet.
   * @param record - A note as main has it now. A row stands in one note only, so it tells what has come into it.
   * @param isAhead - Main was asked for it just now, so it can be newer than the list of the categories here. One that
   * came with the list is not, and a category that stands in the list has gone nowhere.
   * @example this.followInto(record, true)
   */
  private followInto(record: OfflineDraftRecord, isAhead: boolean): void {
    if (this.main.phase !== 'ready') return
    const { ownerId, categories } = this.main.workspace
    const ids = new Set(record.draft.rows.map(({ id }) => id))
    for (const buffer of this.buffers) {
      const { categoryId, base } = buffer
      const isElsewhere =
        buffer.ownerId === ownerId && categoryId !== record.categoryId
      // The answer to a command on its way still names the old category, and an open word must not move.
      if (!isElsewhere || this.pending?.buffer === buffer || buffer.composing)
        continue
      const isGone = categories.every(({ id }) => id !== categoryId)
      if (!isGone && !isAhead) continue
      // Without that news, all lines have to be there: Undo can bring a single one back in another note. A note whose
      // only line was finished and cleared has no rows at all, and says nothing.
      const hasCome = isGone
        ? base.rows.some(({ id }) => ids.has(id)) ||
          this.hasGoneEmpty(buffer, record)
        : base.rows.length > 0 && base.rows.every(({ id }) => ids.has(id))
      if (hasCome) this.moveBuffer(buffer, record)
    }
  }

  /** Tells whether a note without any line on the disk has gone into another one. No line can tell, so main has to.
   * Only letters that are not saved yet make that worth a question.
   * @example if (this.hasGoneEmpty(buffer, record)) this.moveBuffer(buffer, record)
   */
  private hasGoneEmpty(
    { generation, categoryId, base, edits }: Buffer,
    record: OfflineDraftRecord,
  ): boolean {
    return (
      edits.length > 0 &&
      base.rows.every(({ text }) => text === '') &&
      this.host.draftNow(generation, categoryId)?.categoryId ===
        record.categoryId
    )
  }

  /** Finds the note of a category in this window. After a merge, two can stand for one category: then it is the open
   * one, or the one with letters that are not saved yet.
   * @example const buffer = this.findBuffer(ownerId, categoryId)
   */
  private findBuffer(ownerId: string, categoryId: string): Buffer | undefined {
    const found = [...this.buffers].filter(
      (buffer) =>
        buffer.ownerId === ownerId && buffer.categoryId === categoryId,
    )
    return (
      found.find((buffer) => buffer === this.current) ??
      found.find((buffer) => buffer.edits.length > 0) ??
      found[0]
    )
  }

  /** Opens a note that this window did not have before.
   * @example const buffer = this.addBuffer(ownerId, generation, record)
   */
  private addBuffer(
    ownerId: string,
    generation: number,
    { categoryId, draft }: OfflineDraftRecord,
  ): Buffer {
    const { length } = rowsText(draft.rows)
    // Writing goes on at the end of a list of lines. A text in a category for notes opens at its start, as files do.
    const usual = this.isForNotes(categoryId) ? 0 : length
    const { start, end } = takeCaretPlace(categoryId, length) ?? {
      start: usual,
      end: usual,
    }
    const buffer: Buffer = {
      ownerId,
      generation,
      categoryId,
      base: draft,
      rows: draft.rows,
      version: 0,
      finishedVersion: 0,
      acknowledged: 0,
      edits: [],
      selection: { start, end, direction: 'none' },
      selectionInputVersion: 0,
      composing: false,
      error: null,
      saveFailed: false,
    }
    this.buffers.add(buffer)
    const unsaved = this.untaken.find((each) => each.categoryId === categoryId)
    if (unsaved) this.restoreUnsaved(buffer, unsaved)
    return buffer
  }

  /** Lets a note go on as the one that took over its writing. Letters without an answer stay in their lines.
   * The open note never goes away here: what is written on there has to be saved too, each of the two by itself.
   * @example this.moveBuffer(buffer, record)
   */
  private moveBuffer(buffer: Buffer, record: OfflineDraftRecord): void {
    this.acceptDraft(buffer, record, buffer.acknowledged)
    const same = [...this.buffers].filter(
      ({ ownerId, categoryId }) =>
        ownerId === buffer.ownerId && categoryId === record.categoryId,
    )
    // Of two without letters to save, one is enough.
    for (const other of same)
      if (
        other !== this.findBuffer(buffer.ownerId, record.categoryId) &&
        other !== this.current &&
        !other.edits.length
      )
        this.buffers.delete(other)
  }

  /** Applies a durable row generation while replaying only unacknowledged local edits.
   * @example this.acceptDraft(buffer, record, acknowledgedVersion)
   */
  private acceptDraft(
    buffer: Buffer,
    record: OfflineDraftRecord,
    acknowledged: number,
  ): void {
    const previous = buffer.rows
    buffer.categoryId = record.categoryId
    buffer.base = record.draft
    buffer.edits = buffer.edits.filter((edit) => edit.version > acknowledged)
    buffer.rows = applyDraftEdits(record.draft.rows, buffer.edits)
    if (rowsText(previous) !== rowsText(buffer.rows)) {
      buffer.selection = remapEditorSelection(
        previous,
        buffer.rows,
        buffer.selection,
      )
      if (this.current === buffer) this.selectionRevision++
    }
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
      (command.type === 'moveCategory' &&
        command.sourceId === buffer.categoryId) ||
      (command.type === 'categoryDelete' &&
        command.categoryId === buffer.categoryId)
    if (
      command.type === 'save' ||
      movingCurrent ||
      record.categoryId === buffer.categoryId
    ) {
      this.moveBuffer(buffer, record)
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

  /** What main says, with the note that is open here. Main names the one before until it has saved a choice, and
   * whoever draws the page needs the name, the rows and the letters of one note.
   * @example const { selectedCategoryId } = this.shownMain().workspace
   */
  private shownMain(): OfflineEditorSnapshot {
    const { main, current } = this
    if (
      main.phase !== 'ready' ||
      !current ||
      current.categoryId === main.workspace.selectedCategoryId
    )
      return main
    return {
      ...main,
      workspace: {
        ...main.workspace,
        selectedCategoryId: current.categoryId,
        draft: current.base,
      },
    }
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
      (buffer && this.untaken.length > 0) ||
      (this.main.phase === 'ready' && this.main.storageError),
    )
    this.snapshot = {
      main: this.shownMain(),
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
