import { z } from 'zod'

import type { AgentChange, AgentList } from './agents'
import type { AppPlaceAPI } from './app-place'
import type { SyncDetailRow } from './category-sync'
import type {
  ElectronConfigAPI,
  ElectronPanelsAPI,
  ElectronSettingsAPI,
  ElectronUpdaterAPI,
  LiveEditorSettingsAPI,
} from './electron-api'
import type {
  AccountStatus,
  SignInStartResult,
  SignOutResult,
} from './offline-account'
import type { OfflinePreferences } from './offline-workspace'
import {
  UnsavedDraftSchema,
  WorkspaceCommandSchema,
  type OfflineCommandResult,
  type OfflineCompletion,
  type OfflineDraftRecord,
  type OfflineEditorSnapshot,
  type OfflineWorkspace,
  type LocalCategory,
  type OfflineWorkspaceView,
  type OutboxEntry,
  type SyncHistoryItem,
  type UnsavedDraft,
  type WorkspaceCommand,
} from './offline-workspace-v2'

export interface OfflineDetailsPage {
  total: number
  records: { entry: OutboxEntry; completion: OfflineCompletion }[]
}
/** The most rows in one answer. Details asks several times for a longer list. */
export const HISTORY_LIMIT = 1000
export interface OfflineUndoPage {
  total: number
  completions: OfflineCompletion[]
  /** Those of {@link completions} that CoreLive Dashboard does not have. Without an account it means nothing. */
  waitingIds: string[]
  /** Lines that were opened again and that CoreLive Dashboard still shows as finished. */
  openedCount: number
}
/** The length of the year in "Your year", today included. */
export const FINISHED_YEAR_DAYS = 365
/** Which year {@link OfflineEditorAPI.year} counts: the 365 days that end with `lastDay`. */
export interface FinishedYearQuery {
  /** The Mac's calendar day in `timezone`, as YYYY-MM-DD. */
  lastDay: string
  /** The IANA zone that decides on which day a line was finished. */
  timezone: string
}
/** Finished lines for each day of a year, from this Mac only. */
export interface FinishedYear {
  /** Only the days that have finished lines, oldest first. */
  days: { day: string; count: number }[]
  total: number
  /** The archive exists and cannot be read, so older lines are missing here. */
  isArchiveUnreadable: boolean
}
export interface FinishedDayQuery {
  day: string
  timezone: string
  offset: number
  limit: number
}
/** One page of the lines that were finished on a day, newest first. */
export interface FinishedDay {
  total: number
  lines: {
    id: string
    /** Null when an older version of CoreLive kept only the time of a line. */
    title: string | null
    completedAt: number
    /** The zone it was finished in; null when it is not known. */
    timezone: string | null
    /** Null when that older version did not keep the category. */
    categoryId: string | null
  }[]
  isArchiveUnreadable: boolean
}
export interface OfflineRecoveryPage {
  total: number
  copies: OfflineWorkspace['recoveryCopies']
}
export interface OfflineRecoveryPreview {
  workspace: OfflineWorkspaceView
  savedAt: number
  /** What the copy holds for each category that is still in use, so that it can be judged before it is used. */
  notes: {
    categoryId: string
    /** Lines with text. */
    lineCount: number
    /** The first few of them. */
    firstLines: string[]
  }[]
  /** How many notes of deleted categories and set-aside texts the copy has besides. */
  otherTextCount: number
  finishedLines: {
    count: number
    /** The words of the last one, or null without any. */
    newest: string | null
  }
}
/** Everything the Sync details page renders. */
export interface OfflineSyncDetails {
  rows: SyncDetailRow[]
  history: SyncHistoryItem[]
  migrationSummary: OfflineWorkspace['migration']['summary']
  preservedBackups: { fileName: string; accountId: string | null }[]
  dashboardOnlyCount: number
  /** Recovery copies not yet restored, whatever created them; drives "Open recovery copies". */
  recoveryCopyCount: number
}
export type OfflineSettingsResult =
  | { ok: true; generation: number; preferences: OfflinePreferences }
  | { ok: false; reason: string }
export interface OfflineFlushRequest {
  requestId: string
  generation: number
  /** For a file, an AI agent or a window that hides: the field stays on. Every other request stops input until the page
   * is gone. */
  keepsWriting?: boolean
  /** For a file: a word that is still being composed belongs to it, so the save waits for its end. */
  waitsForWord?: boolean
}

/** What LiveEditor asks about a finished line in the note. */
export interface FinishedLine {
  completedAt: number
}

/** Bundled editor capability; account identity and file locations are owned by main. */
export interface OfflineEditorAPI {
  version: 1
  snapshot: () => Promise<OfflineEditorSnapshot>
  draft: (generation: number, categoryId: string) => Promise<OfflineDraftRecord>
  /** Reads a note as main has it now, while the page stands still. Keys that are pressed meanwhile wait, and go
   * into the note that the page opens with it. Null when main does not know it in time.
   */
  draftNow: (
    generation: number,
    categoryId: string,
  ) => OfflineDraftRecord | null
  command: (
    generation: number,
    command: WorkspaceCommand,
  ) => Promise<OfflineCommandResult>
  /** Runs a command while the page stands still, as {@link draftNow} does. Null when the answer did not come in time:
   * main can still do it, so the same command, with its id, has to go through {@link command} then.
   */
  commandNow: (
    generation: number,
    command: WorkspaceCommand,
  ) => OfflineCommandResult | null
  /** Tells main all writing that the disk has not taken, and an empty list once it has. Nothing is written by this:
   * main only keeps it for a page that starts anew.
   */
  keepUnsaved: (generation: number, drafts: UnsavedDraft[]) => Promise<void>
  retry: () => Promise<void>
  details: (
    generation: number,
    offset: number,
    limit: number,
  ) => Promise<OfflineDetailsPage>
  /** `search` leaves only the lines that contain it, in any case; an empty text leaves all. */
  undoHistory: (
    generation: number,
    offset: number,
    limit: number,
    search: string,
  ) => Promise<OfflineUndoPage>
  /** Tells when a line was finished, also years ago, and where it is; null when Undo cannot open it any more. */
  finishedLine: (
    generation: number,
    completionId: string,
  ) => Promise<FinishedLine | null>
  recoveryCopies: (
    generation: number,
    offset: number,
    limit: number,
  ) => Promise<OfflineRecoveryPage>
  /** Counts the finished lines of a year from the workspace and the archive; "Your year" shows them. */
  year: (generation: number, query: FinishedYearQuery) => Promise<FinishedYear>
  /** Reads the finished lines of one day. */
  yearDay: (generation: number, query: FinishedDayQuery) => Promise<FinishedDay>
  signIn: () => Promise<void>
  /** Shows the Settings window, which keeps every setting that LiveEditor has no room for. */
  openSettings: () => Promise<void>
  /** Opens the help in the browser of the Mac. */
  openDocumentation: () => Promise<void>
  /** Shows files in Finder: the ones with the writing of this Mac, or the one that was exported last. */
  showFiles: (which?: 'export') => Promise<void>
  /** Sync details page data (rows, History, migration summary); read-only. */
  syncDetails: (generation: number) => Promise<OfflineSyncDetails>
  copyWriting: (generation: number, text: string) => Promise<boolean>
  export: (generation: number) => Promise<boolean>
  previewRecovery: (generation: number) => Promise<OfflineRecoveryPreview>
  recover: (generation: number) => Promise<boolean>
  subscribe: (listener: (snapshot: OfflineEditorSnapshot) => void) => () => void
  onFlush: (listener: (request: OfflineFlushRequest) => void) => () => void
  /** A request ID releases just that flush; an ordinary native reveal has no request ID. */
  onShown: (listener: (requestId?: string) => void) => () => void
  /** The writer opened a file, and its note is selected now. */
  onFileOpened: (listener: () => void) => () => void
  /** Someone asked for LiveEditor: its key, the Dock or the menu bar. {@link onShown} also fires after a sign-out. */
  onRevealed: (listener: () => void) => () => void
  /** The writer chose View ▸ Your Year. `canClose` is true when LiveEditor is in front, so the key also closes the year. */
  onOpenYear: (listener: (canClose: boolean) => void) => () => void
  /** The writer chose View ▸ Details; see {@link onOpenYear}. */
  onOpenDetails: (listener: (canClose: boolean) => void) => () => void
  /** The writer chose Edit ▸ Finish the Line. */
  onFinishLine: (listener: () => void) => () => void
  /** @param openNoteId - The note that was open when the request came, or null without one. Main knows it only
   * after the next save, and Command+S means the note on the screen.
   */
  replyFlush: (
    request: OfflineFlushRequest,
    saved: boolean,
    openNoteId: string | null,
  ) => Promise<boolean>
}

/** What the bundled Settings window renders; the draft text never crosses this boundary. */
export type SettingsSnapshot =
  | {
      phase: 'ready'
      generation: number
      preferences: OfflinePreferences
      dailyLines: OfflineWorkspaceView['dailyLines']
      categories: LocalCategory[]
      account: AccountStatus
    }
  | {
      phase: 'opening' | 'recovery'
      generation: number
      account: AccountStatus
    }

/**
 * Named capabilities of the bundled Settings window (#216), exposed as `window.settingsAPI`
 * by the sandboxed `preload-settings`. It carries no token, no filesystem path and no remote
 * URL; main owns every network call and the dashboard address.
 */
export interface SettingsWindowAPI {
  version: 1
  platform: string
  /** Current device-workspace projection plus account status. */
  snapshot: () => Promise<SettingsSnapshot>
  /** Fires after any workspace, preference or account change; re-read with {@link snapshot}. */
  onChanged: (listener: () => void) => () => void
  /** Fires when the native Settings window is hidden, so that the page can end what belongs to one visit. */
  onHidden: (listener: () => void) => () => void
  /** Main shows a section by its name, for example Updates from the menu. */
  onOpenSection: (listener: (section: string) => void) => () => void
  preferences: {
    /** Applies one revisioned preferences command to the device workspace. */
    patch: (
      generation: number,
      command: Extract<WorkspaceCommand, { type: 'preferences' }>,
    ) => Promise<OfflineSettingsResult>
  }
  categories: {
    /** Sends one category command; works offline. */
    command: (
      generation: number,
      command: WorkspaceCommand,
    ) => Promise<OfflineCommandResult>
  }
  account: {
    status: () => Promise<AccountStatus>
    connect: (promptId: string) => Promise<boolean>
    notNow: (promptId: string) => Promise<SignOutResult>
    /** Opens the login window unless the Mac is offline. */
    signIn: () => Promise<SignInStartResult>
    /** Closes the login window opened by {@link signIn}. */
    cancelSignIn: () => Promise<void>
    signOut: () => Promise<SignOutResult>
    /** Reruns only the local session end and its read-back after a residual result. */
    clearAgain: () => Promise<SignOutResult>
    /** Tells main that Settings has shown what the first upload brought to CoreLive Dashboard, so it says it once. */
    acknowledgeFirstUpload: () => Promise<void>
    /** Opens the dashboard at the configured server URL; the renderer supplies no address. */
    openDashboard: () => Promise<boolean>
  }
  /** Sync details page data (rows, History, migration summary); read-only. */
  syncDetails: (generation: number) => Promise<OfflineSyncDetails>
  config: ElectronConfigAPI
  app: { getVersion: () => Promise<string> }
  place: AppPlaceAPI
  updater: ElectronUpdaterAPI
  settings: ElectronSettingsAPI
  /** Settings ▸ Connections. The page names an agent by its id, and never a path or a command. */
  agents: {
    list: () => Promise<AgentList>
    /** Connects (true) or disconnects (false) one agent. */
    change: (id: string, isWanted: boolean) => Promise<AgentChange>
    openInstallPage: (id: string) => Promise<boolean>
    copy: (text: string) => Promise<boolean>
  }
  floatingPanels: ElectronPanelsAPI
  liveEditor: LiveEditorSettingsAPI
}

export interface OfflineIPCChannels {
  'offline-editor-draft': {
    request: [number, string]
    response: OfflineDraftRecord
  }
  'offline-editor-draft-now': {
    request: [number, string]
    response: OfflineDraftRecord | null
  }
  'offline-editor-snapshot': { request: void; response: OfflineEditorSnapshot }
  'offline-editor-command': {
    request: [number, WorkspaceCommand]
    response: OfflineCommandResult
  }
  'offline-editor-command-now': {
    request: [number, WorkspaceCommand]
    response: OfflineCommandResult | null
  }
  'offline-editor-keep-unsaved': {
    request: [number, UnsavedDraft[]]
    response: void
  }
  'offline-editor-retry': { request: void; response: void }
  'offline-editor-details': {
    request: [number, number, number]
    response: OfflineDetailsPage
  }
  'offline-editor-undo-history': {
    request: [number, number, number, string]
    response: OfflineUndoPage
  }
  'offline-editor-finished-line': {
    request: [number, string]
    response: FinishedLine | null
  }
  'offline-editor-recovery-copies': {
    request: [number, number, number]
    response: OfflineRecoveryPage
  }
  'offline-editor-year': {
    request: [number, FinishedYearQuery]
    response: FinishedYear
  }
  'offline-editor-year-day': {
    request: [number, FinishedDayQuery]
    response: FinishedDay
  }
  'offline-editor-sign-in': { request: void; response: void }
  'offline-editor-open-settings': { request: void; response: void }
  'offline-editor-open-documentation': { request: void; response: void }
  'offline-editor-show-files': {
    request: 'export' | undefined
    response: void
  }
  'offline-editor-sync-details': {
    request: number
    response: OfflineSyncDetails
  }
  'offline-editor-copy': { request: [number, string]; response: boolean }
  'offline-editor-export': { request: number; response: boolean }
  'offline-editor-preview-recovery': {
    request: number
    response: OfflineRecoveryPreview
  }
  'offline-editor-recover': { request: number; response: boolean }
  'offline-editor-flush-result': {
    request: [OfflineFlushRequest, boolean, string | null]
    response: boolean
  }
  'auth-session-unavailable': { request: void; response: void }
  'settings-window-snapshot': { request: void; response: SettingsSnapshot }
  'settings-window-preferences-patch': {
    request: [number, Extract<WorkspaceCommand, { type: 'preferences' }>]
    response: OfflineSettingsResult
  }
  'settings-window-category-command': {
    request: [number, WorkspaceCommand]
    response: OfflineCommandResult
  }
  'settings-window-sync-details': {
    request: number
    response: OfflineSyncDetails
  }
  'settings-window-account-status': { request: void; response: AccountStatus }
  'settings-window-account-connect': { request: string; response: boolean }
  'settings-window-account-not-now': {
    request: string
    response: SignOutResult
  }
  'settings-window-account-sign-in': {
    request: void
    response: SignInStartResult
  }
  'settings-window-account-cancel-sign-in': { request: void; response: void }
  'settings-window-account-clear-again': {
    request: void
    response: SignOutResult
  }
  'settings-window-account-ack-first-upload': {
    request: void
    response: void
  }
  'settings-window-account-sign-out': {
    request: void
    response: SignOutResult
  }
  'settings-window-account-open-dashboard': {
    request: void
    response: boolean
  }
}

/** Command types the Settings window may send through its category capability. */
const SETTINGS_CATEGORY_COMMAND_TYPES: ReadonlySet<string> = new Set([
  'categoryCreate',
  'categoryRename',
  'categoryRecolor',
  'categorySetNotesOnly',
  'categoryReparent',
  'categoryDelete',
  // "Open it" after a category was made here.
  'select',
  'dailyLinesSet',
  'syncDetailAction',
])

const generation = z.number().int().nonnegative()
const pageOffset = z.number().int().nonnegative()
const pageLimit = z.number().int().min(1).max(100)
const listLimit = z.number().int().min(1).max(HISTORY_LIMIT)
const pagination = z.tuple([generation, pageOffset, listLimit])
const timezone = z.string().min(1).max(100)
export const FinishedYearQuerySchema = z.strictObject({
  lastDay: z.iso.date(),
  timezone,
})
export const FinishedDayQuerySchema = z.strictObject({
  day: z.iso.date(),
  timezone,
  offset: pageOffset,
  limit: pageLimit,
})
/** Validates every offline invoke tuple before the exact window/frame authorization check. */
export const OFFLINE_IPC_ARGUMENT_SCHEMAS = {
  'offline-editor-draft': z.tuple([generation, z.uuid()]),
  'offline-editor-draft-now': z.tuple([generation, z.uuid()]),
  'offline-editor-snapshot': z.tuple([]),
  'offline-editor-command': z.tuple([generation, WorkspaceCommandSchema]),
  'offline-editor-command-now': z.tuple([generation, WorkspaceCommandSchema]),
  'offline-editor-keep-unsaved': z.tuple([
    generation,
    z.array(UnsavedDraftSchema),
  ]),
  'offline-editor-retry': z.tuple([]),
  'offline-editor-details': pagination,
  'offline-editor-undo-history': z.tuple([
    generation,
    pageOffset,
    listLimit,
    z.string().max(255),
  ]),
  'offline-editor-finished-line': z.tuple([generation, z.uuid()]),
  'offline-editor-recovery-copies': pagination,
  'offline-editor-year': z.tuple([generation, FinishedYearQuerySchema]),
  'offline-editor-year-day': z.tuple([generation, FinishedDayQuerySchema]),
  'offline-editor-sign-in': z.tuple([]),
  'offline-editor-open-settings': z.tuple([]),
  'offline-editor-open-documentation': z.tuple([]),
  'offline-editor-show-files': z.tuple([z.literal('export').optional()]),
  'offline-editor-sync-details': z.tuple([generation]),
  'offline-editor-copy': z.tuple([generation, z.string()]),
  'offline-editor-export': z.tuple([generation]),
  'offline-editor-preview-recovery': z.tuple([generation]),
  'offline-editor-recover': z.tuple([generation]),
  'offline-editor-flush-result': z.tuple([
    z.object({ requestId: z.uuid(), generation }),
    z.boolean(),
    z.uuid().nullable(),
  ]),
  'auth-session-unavailable': z.tuple([]),
  'settings-window-snapshot': z.tuple([]),
  'settings-window-preferences-patch': z.tuple([
    generation,
    WorkspaceCommandSchema.refine((command) => command.type === 'preferences'),
  ]),
  'settings-window-category-command': z.tuple([
    generation,
    WorkspaceCommandSchema.refine((command) =>
      SETTINGS_CATEGORY_COMMAND_TYPES.has(command.type),
    ),
  ]),
  'settings-window-sync-details': z.tuple([generation]),
  'settings-window-account-status': z.tuple([]),
  'settings-window-account-connect': z.tuple([z.uuid()]),
  'settings-window-account-not-now': z.tuple([z.uuid()]),
  'settings-window-account-sign-in': z.tuple([]),
  'settings-window-account-cancel-sign-in': z.tuple([]),
  'settings-window-account-clear-again': z.tuple([]),
  'settings-window-account-ack-first-upload': z.tuple([]),
  'settings-window-account-sign-out': z.tuple([]),
  'settings-window-account-open-dashboard': z.tuple([]),
} satisfies Record<keyof OfflineIPCChannels, z.ZodType>
