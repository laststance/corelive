import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'

import { DOCUMENTATION_URL } from '@corelive/desktop-contract/constants'
import type {
  AccountStatus,
  SignOutResult,
} from '@corelive/desktop-contract/offline-account'
import type {
  OfflineFlushRequest,
  OfflineSettingsResult,
  SettingsSnapshot,
} from '@corelive/desktop-contract/offline-editor-api'
import {
  NOTE_FILE_COMMAND_TYPES,
  type OfflineCommandResult,
  type OfflineEditorSnapshot,
  type WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import {
  clipboard,
  dialog,
  type BrowserWindow,
  type IpcMainInvokeEvent,
  shell,
} from 'electron'

import { typedHandle } from '../ipc/typedHandle'
import { typedHandleNow } from '../ipc/typedHandleNow'
import { typedSend } from '../ipc/typedSend'
import { log } from '../logger'
import { isTrustedDashboardNavigation } from '../utils/isTrustedDashboardNavigation'
import { openDashboardInBrowser } from '../utils/openDashboardInBrowser'
import type { WindowManager } from '../WindowManager'

import {
  isLocalEditorDocument,
  isLocalSettingsDocument,
  LOCAL_EDITOR_ORIGIN,
} from './localEditorOrigin'
import type { OfflineEditorController } from './OfflineEditorController'
import { SignInCoordinator } from './SignInCoordinator'

/** How long the editor has to answer before a hide, reload or quit is called off, or an agent gets a no. */
const FLUSH_TIMEOUT_MS = 15_000
/** A file save also waits for the end of a composition, and nothing else waits for the file save. */
const FILE_FLUSH_TIMEOUT_MS = 120_000
/** Who asks the page to save, and what the writer may do meanwhile. Only an exit stops the typing: after a quit, an
 * update, a sign-out or a reload, this page saves nothing any more. Behind a hidden window it goes on.
 */
const FLUSHES = {
  exit: { timeout: FLUSH_TIMEOUT_MS, request: {} },
  hide: { timeout: FLUSH_TIMEOUT_MS, request: { keepsWriting: true } },
  agent: { timeout: FLUSH_TIMEOUT_MS, request: { keepsWriting: true } },
  file: {
    timeout: FILE_FLUSH_TIMEOUT_MS,
    request: { keepsWriting: true, waitsForWord: true },
  },
} as const

/** What the page says to a flush. */
export interface FlushAnswer {
  saved: boolean
  /** The note that was open when the request came to the page, or null when no page could tell. */
  openNoteId: string | null
}

type PendingFlush = {
  request: OfflineFlushRequest
  sender: Electron.WebContents
  shared: boolean
  promise: Promise<FlushAnswer>
  resolve: (answer: FlushAnswer) => void
  timer: ReturnType<typeof setTimeout>
}
/** The two things in an event that tell who sent it. */
type Sent = Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>

/** Verifies the exact current window and main frame before any account-bearing IPC access.
 * @example isCurrentWindowFrame(event, editor, isLocalEditorDocument)
 */
function isCurrentWindowFrame(
  event: Sent,
  window: BrowserWindow | null,
  document: (url: string) => boolean,
): boolean {
  return Boolean(
    window &&
    !window.isDestroyed() &&
    event.sender === window.webContents &&
    event.senderFrame &&
    event.senderFrame === window.webContents.mainFrame &&
    document(event.senderFrame.url),
  )
}

/** Verifies that an authentication notification comes from the login window's main frame.
 * No other window may send one: the bundled Settings window hosts no Clerk.
 * Main uses this predicate for the existing login and expiry IPC handlers.
 * @example if (!isTrustedAuthSender(event, windows)) throw new Error('Unauthorized sender')
 */
export function isTrustedAuthSender(
  event: IpcMainInvokeEvent,
  windows: WindowManager,
): boolean {
  const origin = windows.getDashboardOrigin()
  return (
    isCurrentWindowFrame(event, windows.getLoginWindow(), (url) =>
      isTrustedDashboardNavigation(url, origin),
    ) &&
    event.senderFrame !== null &&
    isTrustedDashboardNavigation(event.senderFrame.origin, origin)
  )
}

/**
 * Binds the bundled editor and bundled Settings window to their narrow main-process capabilities.
 * Main constructs this once, before loading either renderer. Reads recheck generation
 * after worker/dialog awaits so an account switch cannot disclose an earlier result.
 * @example const ipc = new OfflineEditorIPC(windowManager, controller)
 */
export class OfflineEditorIPC {
  private pending: PendingFlush | null = null
  /** The saves during which the writer goes on, by the id of their request. Each means the note of its own moment. */
  private readonly pendingSaves = new Map<string, PendingFlush>()
  private snapshotReaders = 0
  readonly signIn: SignInCoordinator

  /** The view that the View menu asked for last. */
  private wantedView:
    'offline-editor-open-year' | 'offline-editor-open-details' =
    'offline-editor-open-year'

  /** The file that was exported last, for "Show in Finder" beside the result. */
  private exportedPath: string | null = null

  constructor(
    private readonly windows: WindowManager,
    private readonly controller: OfflineEditorController,
    private readonly deps: {
      /** Every sign-out runs through it: `account.signOut`, `account.notNow`, `auth-logout` and the tools for AI agents. */
      signOutDevice: (
        run: () => Promise<SignOutResult>,
      ) => Promise<SignOutResult>
      /** `net.isOnline()`; without it no sign-in begins. */
      isOnline: () => boolean
    },
  ) {
    this.signIn = new SignInCoordinator({
      windows,
      isOnline: deps.isOnline,
      onChange: () => this.settingsChanged(),
      log: (line) => log.info(line),
    })
  }

  /** Registers every capability; runtime argument validation is supplied by {@link typedHandle}.
   * @example ipc.register()
   */
  register(): void {
    typedHandle(
      'offline-editor-draft',
      async (event, generation, categoryId) => {
        this.assertEditor(event, generation)
        const draft = await this.controller.draft(generation, categoryId)
        this.assertEditor(event, generation)
        return draft
      },
    )
    typedHandleNow(
      'offline-editor-draft-now',
      async (event, generation, categoryId) => {
        this.assertEditor(event, generation)
        const draft = await this.controller.draftNow(generation, categoryId)
        this.assertEditor(event, generation)
        return draft
      },
    )
    typedHandle('offline-editor-snapshot', async (event) =>
      this.readSnapshot(event),
    )
    typedHandle('offline-editor-command', async (event, generation, command) =>
      this.runCommand(event, generation, command),
    )
    typedHandleNow(
      'offline-editor-command-now',
      async (event, generation, command) =>
        this.runCommand(event, generation, command),
    )
    typedHandle(
      'offline-editor-keep-unsaved',
      (event, generation, drafts): void => {
        this.assertEditor(event, generation)
        this.controller.keepUnsaved(generation, drafts)
      },
    )
    typedHandle('offline-editor-retry', (event) => {
      this.assertEditor(event)
      this.controller.retrySync()
    })
    typedHandle(
      'offline-editor-details',
      async (event, generation, offset, limit) => {
        this.assertEditor(event, generation)
        const page = await this.controller.details(generation, offset, limit)
        this.assertEditor(event, generation)
        return page
      },
    )
    typedHandle(
      'offline-editor-undo-history',
      async (event, generation, offset, limit, search) => {
        this.assertEditor(event, generation)
        const page = await this.controller.undoHistory(
          generation,
          offset,
          limit,
          search,
        )
        this.assertEditor(event, generation)
        return page
      },
    )
    typedHandle(
      'offline-editor-finished-line',
      async (event, generation, completionId) => {
        this.assertEditor(event, generation)
        const line = await this.controller.finishedLine(
          generation,
          completionId,
        )
        this.assertEditor(event, generation)
        return line
      },
    )
    typedHandle(
      'offline-editor-recovery-copies',
      async (event, generation, offset, limit) => {
        this.assertEditor(event, generation)
        const page = await this.controller.recoveryCopies(
          generation,
          offset,
          limit,
        )
        this.assertEditor(event, generation)
        return page
      },
    )
    typedHandle('offline-editor-year', async (event, generation, query) => {
      this.assertEditor(event, generation)
      const year = await this.controller.year(generation, query)
      this.assertEditor(event, generation)
      return year
    })
    typedHandle('offline-editor-year-day', async (event, generation, query) => {
      this.assertEditor(event, generation)
      const day = await this.controller.yearDay(generation, query)
      this.assertEditor(event, generation)
      return day
    })
    typedHandle('offline-editor-sign-in', (event) => {
      this.assertEditor(event)
      this.windows.showLoginWindow()
    })
    typedHandle('offline-editor-open-settings', (event) => {
      this.assertEditor(event)
      this.windows.openSettings()
    })
    typedHandle('offline-editor-open-documentation', async (event) => {
      this.assertEditor(event)
      await shell.openExternal(DOCUMENTATION_URL)
    })
    typedHandle('offline-editor-show-files', (event, which) => {
      this.assertEditor(event)
      shell.showItemInFolder(
        (which === 'export' ? this.exportedPath : null) ??
          this.controller.filesFolder,
      )
    })
    typedHandle('offline-editor-sync-details', async (event, generation) => {
      this.assertEditor(event, generation)
      const details = await this.controller.syncDetails(generation)
      this.assertEditor(event, generation)
      return details
    })
    typedHandle('offline-editor-copy', (event, generation, text) => {
      this.assertEditor(event, generation)
      clipboard.writeText(text)
      return true
    })
    typedHandle('offline-editor-export', async (event, generation) => {
      this.assertEditor(event, generation)
      const content = await this.controller.export(generation)
      this.assertEditor(event, generation)
      const result = await dialog.showSaveDialog({
        title: 'Export writing from this Mac',
        defaultPath: 'corelive-writing.json',
        filters: [{ name: 'JSON backup', extensions: ['json'] }],
      })
      if (result.canceled || !result.filePath) return false
      this.assertEditor(event, generation)
      try {
        await writeFile(result.filePath, content, {
          encoding: 'utf8',
          mode: 0o600,
        })
        this.exportedPath = result.filePath
        return true
      } catch {
        return false
      }
    })
    typedHandle(
      'offline-editor-preview-recovery',
      async (event, generation) => {
        this.assertEditor(event, generation)
        const preview = await this.controller.previewRecovery(generation)
        this.assertEditor(event, generation)
        return preview
      },
    )
    typedHandle('offline-editor-recover', async (event, generation) => {
      this.assertEditor(event, generation)
      return this.controller.recover(generation)
    })
    typedHandle(
      'offline-editor-flush-result',
      (event, request, saved, openNoteId) => {
        this.assertEditor(event)
        // By its id: the answer passes a schema that keeps only the known fields.
        const pending = this.pendingSaves.get(request.requestId) ?? this.pending
        if (
          !pending ||
          pending.sender !== event.sender ||
          pending.request.requestId !== request.requestId ||
          pending.request.generation !== request.generation
        )
          return false
        this.finishFlush(pending, { saved, openNoteId })
        return true
      },
    )
    this.registerSettings()
  }

  /** Runs a command of LiveEditor, whether its page waits for the answer or stands still for it.
   * @example return this.runCommand(event, generation, command)
   */
  private async runCommand(
    event: Sent,
    generation: number,
    command: WorkspaceCommand,
  ): Promise<OfflineCommandResult> {
    this.assertEditor(event)
    // Only the File menu may name a file; a page must never choose what main reads or writes.
    if (NOTE_FILE_COMMAND_TYPES.has(command.type))
      return { ok: false, reason: 'invalid-command' }
    return this.controller.command(generation, command)
  }

  /**
   * Keeps replacement-renderer startup behind pending main-process commands.
   * The snapshot handler calls this after reconnect; broadcasts cannot bypass the
   * same barrier, and sender/account authority is rechecked after the wait.
   * @example const snapshot = await this.readSnapshot(event)
   */
  private async readSnapshot(
    event: IpcMainInvokeEvent,
  ): Promise<OfflineEditorSnapshot> {
    this.assertEditor(event)
    // A page that starts anew cannot answer the file save of the one before.
    this.failSaves()
    this.snapshotReaders++
    let snapshot: OfflineEditorSnapshot
    try {
      snapshot = await this.controller.readSnapshot()
      this.assertEditor(event, snapshot.generation)
    } finally {
      this.snapshotReaders--
    }
    this.publish(snapshot)
    return snapshot
  }

  /** Notifies only the dedicated local document; the settled initial read covers held load-time events.
   * @example ipc.publish(snapshot)
   */
  publish(snapshot: OfflineEditorSnapshot): void {
    // Settings re-reads its own projection; the editor's startup barrier does not apply to it.
    this.settingsChanged()
    if (this.snapshotReaders > 0) return
    const editor = this.windows.getLiveEditorWindow()
    if (
      editor &&
      !editor.isDestroyed() &&
      isLocalEditorDocument(editor.webContents.getURL())
    ) {
      typedSend(editor.webContents, 'offline-editor-changed', snapshot)
    }
  }

  /** Releases a specific flush barrier, or restores input after an ordinary reveal.
   * A window that is shown again while CoreLive quits stays closed for typing, because its notes are closed too.
   * @example ipc.shown()
   */
  shown(requestId?: string): void {
    if (requestId === undefined && this.controller.isShuttingDown) return
    const editor = this.liveEditorContents()
    if (editor) typedSend(editor, 'offline-editor-shown', requestId)
  }

  /** Tells the editor that someone asked for its window, with its key, the Dock or the menu bar, so the note is open.
   * {@link shown} cannot say this: it also ends a sign-out, during which the window stays open.
   * @example ipc.revealed()
   */
  revealed(): void {
    const editor = this.liveEditorContents()
    if (editor) typedSend(editor, 'offline-editor-revealed')
  }

  /** Shows "Your year" for View ▸ Your Year, or puts it away when it is in front.
   * A window that is behind or away is shown first, which opens its note, and then its year. A page that has
   * just loaded gets the event also when nothing in it listens yet; see `subscribeWithEarlyEvent` in the preload.
   * @example ipc.openYear()
   */
  openYear(): void {
    this.openView('offline-editor-open-year')
  }

  /** Shows Details for View ▸ Details, or puts it away when it is in front.
   * @example ipc.openDetails()
   */
  openDetails(): void {
    this.openView('offline-editor-open-details')
  }

  /** Sends one of the two events above to the note, when it is there.
   * @example this.openView('offline-editor-open-year')
   */
  private openView(
    event: 'offline-editor-open-year' | 'offline-editor-open-details',
  ): void {
    const front = this.windows.getLiveEditorWindow()?.isFocused()
      ? this.liveEditorContents()
      : null
    if (front) {
      typedSend(front, event, true)
      return
    }
    // While the page loads, only the first of these calls is answered, and the last choice counts.
    this.wantedView = event
    // Only a window that is really shown gets it, not one whose start was called off.
    this.windows.showLiveEditor(() => {
      const page = this.windows.getLiveEditorWindow()?.webContents
      if (page) typedSend(page, this.wantedView, false)
    })
  }

  /** Finishes the line with the caret for Edit ▸ Finish the Line. Without LiveEditor in front, no caret is meant.
   * @example ipc.finishLine()
   */
  finishLine(): void {
    if (!this.windows.getLiveEditorWindow()?.isFocused()) return
    const page = this.liveEditorContents()
    if (page) typedSend(page, 'offline-editor-finish-line')
  }

  /** Tells the editor that a file was opened, so that Details does not stay over its note.
   * @example ipc.fileOpened()
   */
  fileOpened(): void {
    const editor = this.liveEditorContents()
    if (editor) typedSend(editor, 'offline-editor-file-opened')
  }

  /** The editor's page when it can receive an event now.
   * @returns
   * - The bundled editor is loaded: its `webContents`
   * - No window, still loading, crashed or another page: null
   * @example const editor = this.liveEditorContents()
   */
  private liveEditorContents(): Electron.WebContents | null {
    const editor = this.windows.getLiveEditorWindow()
    return editor &&
      !editor.isDestroyed() &&
      !editor.webContents.isDestroyed() &&
      !editor.webContents.isLoadingMainFrame() &&
      !editor.webContents.isCrashed() &&
      isLocalEditorDocument(editor.webContents.getURL())
      ? editor.webContents
      : null
  }

  /** Sends no data in the notification; Settings re-reads through its verified capability.
   * @example ipc.settingsChanged()
   */
  settingsChanged(): void {
    const settings = this.windows.getSettingsWindow()
    if (
      settings &&
      !settings.isDestroyed() &&
      isLocalSettingsDocument(settings.webContents.getURL())
    )
      typedSend(settings.webContents, 'settings-window-changed')
  }

  /** Challenges the renderer's current live buffer before hide, account transition or quit.
   * A missing response cancels that exit; main never treats a timeout as a saved draft.
   * @example const saved = await ipc.flush(generation)
   */
  async flush(generation: number): Promise<boolean> {
    const attempt = this.requestFlush(generation, 'exit')
    if (typeof attempt === 'boolean') return attempt
    attempt.shared = true
    return (await attempt.promise).saved
  }

  /** Gives a failed reload authority to release its own renderer challenge.
   * The successful save can also belong to an ordinary exit that still holds the barrier.
   * @example const { saved, release } = await ipc.flushForReload(generation)
   */
  async flushForReload(generation: number) {
    const attempt = this.requestFlush(generation, 'exit')
    if (typeof attempt === 'boolean')
      return { saved: attempt, release: (): void => {} }
    const { saved } = await attempt.promise
    return {
      saved,
      release: (): void => {
        if (!saved || !attempt.shared) this.shown(attempt.request.requestId)
      },
    }
  }

  /** Saves the live buffer for a file, an AI agent or a window that hides, without stopping the writer.
   * @param who - A file waits for the end of a word that is being composed. The others get a no at once.
   * @returns Whether everything typed before the request is on disk, and the note that was open then.
   * @example const { saved, openNoteId } = await ipc.saveTyped(generation, 'file')
   */
  async saveTyped(
    generation: number,
    who: Exclude<keyof typeof FLUSHES, 'exit'>,
  ): Promise<FlushAnswer> {
    const attempt = this.requestFlush(generation, who)
    return typeof attempt === 'boolean'
      ? { saved: attempt, openNoteId: null }
      : attempt.promise
  }

  /** Reuses the current renderer challenge or starts one for the requested generation.
   * @param who - An exit shares its request with the exit before it. Everybody else has a request of their own, so a quit
   * can stop input at once meanwhile.
   * @example const attempt = this.requestFlush(generation, 'exit')
   */
  private requestFlush(
    generation: number,
    who: keyof typeof FLUSHES,
  ): PendingFlush | boolean {
    // An opening replacement cannot acknowledge writing still owned by main.
    if (this.snapshotReaders > 0) return false
    const editor = this.windows.getLiveEditorWindow()
    if (
      !editor ||
      editor.isDestroyed() ||
      editor.webContents.isDestroyed() ||
      editor.webContents.isLoadingMainFrame() ||
      editor.webContents.isCrashed()
    ) {
      // A dead renderer cannot reply, but main may still hold recoverable writing.
      this.finishFlush(this.pending)
      this.failSaves()
      return this.controller.canLeaveWithoutRenderer(generation)
    }
    if (who === 'exit') {
      const running = this.pending
      if (
        running?.request.generation === generation &&
        running.sender === editor.webContents
      )
        return running
      this.finishFlush(running)
    }
    let resolve: PendingFlush['resolve'] = () => undefined
    const promise = new Promise<FlushAnswer>((done) => {
      resolve = done
    })
    const request: OfflineFlushRequest = {
      requestId: randomUUID(),
      generation,
      ...FLUSHES[who].request,
    }
    const timer = setTimeout(
      () => this.finishFlush(attempt),
      FLUSHES[who].timeout,
    )
    timer.unref?.()
    const attempt: PendingFlush = {
      request,
      sender: editor.webContents,
      shared: false,
      promise,
      resolve,
      timer,
    }
    if (who === 'exit') this.pending = attempt
    else this.pendingSaves.set(request.requestId, attempt)
    typedSend(editor.webContents, 'offline-editor-flush', request)
    return attempt
  }

  /** Registers the bundled Settings capabilities; each handler verifies the exact window and document first.
   * @example this.registerSettings()
   */
  private registerSettings(): void {
    typedHandle('settings-window-snapshot', (event) => {
      this.assertSettings(event)
      return this.settingsSnapshot()
    })
    typedHandle(
      'settings-window-preferences-patch',
      async (event, generation, command): Promise<OfflineSettingsResult> => {
        this.assertSettings(event, generation)
        const result = await this.controller.command(generation, command)
        this.assertSettings(event, generation)
        if (!result.ok) return result
        const current = this.controller.getSnapshot()
        if (current.phase !== 'ready' || current.generation !== generation)
          return { ok: false, reason: 'account-changed' }
        return {
          ok: true,
          generation,
          preferences: current.workspace.preferences,
        }
      },
    )
    typedHandle(
      'settings-window-category-command',
      async (event, generation, command) => {
        this.assertSettings(event, generation)
        const result = await this.controller.command(generation, command)
        // Settings never gets the text of a note; it reads the new categories from its snapshot.
        return result.ok
          ? { ...result, workspace: null, writtenDraft: undefined }
          : result
      },
    )
    typedHandle('settings-window-sync-details', async (event, generation) => {
      this.assertSettings(event, generation)
      const details = await this.controller.syncDetails(generation)
      this.assertSettings(event, generation)
      return details
    })
    typedHandle('settings-window-account-status', (event) => {
      this.assertSettings(event)
      return this.accountStatus()
    })
    typedHandle('settings-window-account-connect', async (event, promptId) => {
      this.assertSettings(event)
      return this.controller.connect(promptId)
    })
    typedHandle('settings-window-account-not-now', async (event, promptId) => {
      this.assertSettings(event)
      return this.deps.signOutDevice(async () =>
        this.controller.notNow(promptId),
      )
    })
    typedHandle('settings-window-account-sign-in', (event) => {
      this.assertSettings(event)
      // Offline answers without opening the login window.
      return this.signIn.start()
    })
    typedHandle('settings-window-account-cancel-sign-in', (event) => {
      this.assertSettings(event)
      this.signIn.cancel()
    })
    typedHandle('settings-window-account-clear-again', async (event) => {
      this.assertSettings(event)
      return this.controller.clearAgain()
    })
    typedHandle('settings-window-account-ack-first-upload', (event) => {
      this.assertSettings(event)
      this.controller.acknowledgeFirstUpload()
    })
    typedHandle('settings-window-account-sign-out', async (event) => {
      this.assertSettings(event)
      return this.deps.signOutDevice(async () => this.controller.signOut())
    })
    typedHandle('settings-window-account-open-dashboard', (event) => {
      this.assertSettings(event)
      // The address comes from the configured server URL only, never from the renderer.
      openDashboardInBrowser(this.windows.getDashboardOrigin(), '/home')
      return true
    })
  }

  /** The controller's account status plus the login window's progress.
   * @example const account = this.accountStatus()
   */
  accountStatus(): AccountStatus {
    return { ...this.controller.accountStatus(), signIn: this.signIn.state }
  }

  /** Projects the controller state to what Settings renders, without the draft text.
   * @example const snapshot = this.settingsSnapshot()
   */
  private settingsSnapshot(): SettingsSnapshot {
    const snapshot = this.controller.getSnapshot()
    const account = this.accountStatus()
    if (snapshot.phase !== 'ready')
      return { phase: snapshot.phase, generation: snapshot.generation, account }
    return {
      phase: 'ready',
      generation: snapshot.generation,
      preferences: snapshot.workspace.preferences,
      dailyLines: snapshot.workspace.dailyLines,
      // Where a file is on this Mac is not Settings' business.
      categories: snapshot.workspace.categories.map((category) => ({
        ...category,
        file: null,
      })),
      account,
    }
  }

  /** Rejects a former document, child frame, or generation before native data access.
   * @example this.assertEditor(event, generation)
   */
  private assertEditor(event: Sent, generation?: number): void {
    if (
      !isCurrentWindowFrame(
        event,
        this.windows.getLiveEditorWindow(),
        isLocalEditorDocument,
      ) ||
      event.senderFrame?.origin !== LOCAL_EDITOR_ORIGIN
    )
      throw new Error('Unauthorized editor')
    if (
      generation !== undefined &&
      generation !== this.controller.getSnapshot().generation
    )
      throw new Error('Account changed')
  }

  /** Accepts only the Settings window's own main frame at its exact bundled document.
   * @example this.assertSettings(event, generation)
   */
  private assertSettings(event: IpcMainInvokeEvent, generation?: number): void {
    if (
      !isCurrentWindowFrame(
        event,
        this.windows.getSettingsWindow(),
        isLocalSettingsDocument,
      ) ||
      event.senderFrame?.origin !== LOCAL_EDITOR_ORIGIN
    )
      throw new Error('Unauthorized settings')
    if (
      generation !== undefined &&
      generation !== this.controller.getSnapshot().generation
    )
      throw new Error('Account changed')
  }

  /** Completes a flush challenge and cancels its deadline. Without an answer, nothing counts as saved.
   * @example this.finishFlush(pending, { saved, openNoteId })
   */
  private finishFlush(
    pending: PendingFlush | null,
    answer: FlushAnswer = { saved: false, openNoteId: null },
  ): void {
    if (!pending) return
    if (this.pending === pending) this.pending = null
    this.pendingSaves.delete(pending.request.requestId)
    clearTimeout(pending.timer)
    pending.resolve(answer)
  }

  /** Ends all saves that the page cannot answer any more.
   * @example this.failSaves()
   */
  private failSaves(): void {
    for (const pending of this.pendingSaves.values()) this.finishFlush(pending)
  }
}
