/**
 * The device workspace, registry and editor runtime contracts (#216).
 *
 * These are the canonical runtime schemas. The v1 per-account schemas stay in
 * `offline-workspace.ts` (`OfflineWorkspaceV1Schema`, ...) only for the v1 migration,
 * together with the shared wire shapes. Category ids are local UUIDs everywhere; server
 * ids live only in {@link AccountBindingSchema} and in frozen wire payloads.
 *
 * @module offline-workspace-v2
 */
import { z } from 'zod'

import { CategoryColorSchema } from './category'
import {
  CategoryFieldRevisionsSchema,
  type SyncStatus,
  CategoryOperationSchema,
  CategoryWireOperationSchema,
  SyncDetailActionSchema,
} from './category-sync'
import {
  CompletionSyncOperationSchema,
  DraftRowSchema,
  DraftSchema,
  OfflineCompletionV1Schema,
  OfflinePreferencesSchema,
  requireReceiptEvidence,
  SyncFailureSchema,
  type OfflineDraft,
  type OfflinePreferences,
  type OfflineTodayCount,
} from './offline-workspace'
import { UserSettingsPatchSchema } from './settings'

const identity = z.uuid()
const revision = z.number().int().nonnegative()
const timestamp = z.number().int().min(0).max(253402300799999)
const sha256Hex = z.string().regex(/^[a-f0-9]{64}$/)

/** The only owner id a v2 workspace accepts. */
export const DEVICE_OWNER_ID = 'device'

/** File names (without `.json`) of the v2 files, written through `AtomicWorkspaceFile` `fileName`. */
export const DEVICE_WORKSPACE_FILE_NAME = 'device'
export const DEVICE_REGISTRY_FILE_NAME = 'device-registry'
/** The settled-history file next to the device workspace (`device-archive.json`, #216 perf gate). */
export const DEVICE_ARCHIVE_FILE_NAME = 'device-archive'

/** The one file on this Mac that a note is also written to. It is never synced. */
export const NoteFileSchema = z.object({
  /** Absolute path, as the user chose it. */
  path: z.string().min(1).max(4096),
  /** SHA-256 of the file's bytes when CoreLive last read or wrote it; tells whether another app changed it. */
  hash: sha256Hex,
  /** Every line end in the file was CRLF, so saving writes CRLF again. */
  crlf: z.boolean(),
  /** The file starts with a UTF-8 byte order mark. */
  bom: z.boolean(),
  /** Revision of the note that the file holds. A newer note is not in the file yet. */
  savedRevision: revision,
})
export type NoteFile = z.infer<typeof NoteFileSchema>

/** A category with a local UUID. `historical` ones only keep old references alive. */
export const LocalCategorySchema = z.object({
  id: identity,
  name: z.string().min(1).max(30),
  color: CategoryColorSchema,
  isDefault: z.boolean(),
  parentId: identity.nullable(),
  removed: z.boolean().default(false),
  historical: z.boolean().default(false),
  /** For writing, not finishing: Command+Enter starts a new line. Stays on this Mac; never synced. */
  notesOnly: z.boolean().default(false),
  file: NoteFileSchema.nullable().default(null),
  fieldRevisions: CategoryFieldRevisionsSchema.default({
    name: 0,
    color: 0,
    parentLocalId: 0,
  }),
})
export type LocalCategory = z.infer<typeof LocalCategorySchema>

/** The most daily lines one list may hold. */
export const DAILY_LINES_MAX = 30
/** The longest single daily line, the same as a completion title. */
export const DAILY_LINE_MAX_LENGTH = 255

/** What a new list may hold. A stored one is only measured, so an older line cannot keep the notes from opening. */
const newDailyLines = z
  .array(
    // Kept as written, with the spaces before it; a note's row has no line break.
    z
      .string()
      .max(DAILY_LINE_MAX_LENGTH)
      .regex(/^(?=.*\S)[^\r\n]*$/),
  )
  .max(DAILY_LINES_MAX)

/** Lines that CoreLive adds to one category's note once a day. They stay on this Mac. */
export const DailyLinesSchema = z.object({
  categoryId: identity.nullable(),
  lines: z.array(z.string()),
  /** Local day of the last addition, so a restart or a second run adds nothing. */
  lastAddedDay: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
})
export type DailyLines = z.infer<typeof DailyLinesSchema>

/** Server projection of a completion with the category as a local id. */
export const LocalCompletionProjectionSchema = z.object({
  completionId: identity,
  revision,
  cancelled: z.boolean(),
  categoryId: identity,
  title: z.string(),
  completedAt: timestamp,
})
export type LocalCompletionProjection = z.infer<
  typeof LocalCompletionProjectionSchema
>

/** Receipt for a completion operation, stored with local category ids. */
export const LocalCompletionReceiptSchema = z
  .object({
    operationId: identity,
    completionId: identity,
    revision,
    status: z.enum(['applied', 'rejected']),
    projection: LocalCompletionProjectionSchema.nullable(),
    reason: SyncFailureSchema.optional(),
  })
  .superRefine(requireReceiptEvidence)

/** Completion operation as the editor queues it: local category id. */
export const LocalCompletionOperationSchema =
  CompletionSyncOperationSchema.omit({
    categoryId: true,
  }).extend({ categoryId: identity })

/** The v1 completion row with local category ids; every other field is unchanged. */
export const OfflineCompletionSchema = OfflineCompletionV1Schema.extend({
  categoryId: identity,
  originalCategoryId: identity,
  remote: LocalCompletionProjectionSchema.nullable(),
})
export type OfflineCompletion = z.infer<typeof OfflineCompletionSchema>

/** Retirement keeps the writing. Entries migrated from v1 carry none (v1 never kept it). */
export const RetiredCompletionSchema = z.object({
  completedAt: timestamp,
  originalCompletedAt: timestamp,
  originalCategoryId: identity,
  /** Where the Dashboard has it; files from before a task could move have only the original. */
  categoryId: identity.optional(),
  timezone: z.string(),
  cancelled: z.boolean(),
  /** Undone on this Mac, not canceled by the dashboard; files from before this mark do not say. */
  restored: z.boolean().optional(),
  revision,
  remoteRevision: revision,
  title: z.string().min(1).max(255).optional(),
  rawText: z.string().optional(),
})
export type RetiredCompletion = z.infer<typeof RetiredCompletionSchema>

export const OutboxEntrySchema = z.object({
  operation: LocalCompletionOperationSchema,
  /** Frozen server-id payload, written when the entry is first marked in flight. */
  wire: CompletionSyncOperationSchema.optional(),
  state: z.enum(['queued', 'sent', 'blocked']),
  failure: SyncFailureSchema.optional(),
  receipt: LocalCompletionReceiptSchema.optional(),
})
export type OutboxEntry = z.infer<typeof OutboxEntrySchema>

export const CategoryOutboxEntrySchema = z.object({
  operation: CategoryOperationSchema,
  wire: CategoryWireOperationSchema.optional(),
  state: z.enum(['queued', 'sent', 'blocked', 'parked']),
  /** Unanswered `category.syncReceipts` lookups; from 3 on, Sync details says that it waits for CoreLive Dashboard. */
  receiptQueries: z.number().int().nonnegative().default(0),
  /** Local revision of each touched field at freeze time. */
  frozenRevisions: z
    .array(
      z.object({
        localId: identity,
        field: z.enum(['name', 'color', 'parentLocalId', 'delete']),
        revision,
      }),
    )
    .default([]),
})
export type CategoryOutboxEntry = z.infer<typeof CategoryOutboxEntrySchema>

/** Why a change of a field was declined. */
export const DECLINED_KINDS = [
  'name-taken',
  'conflict',
  'invalid-parent',
  'forbidden',
  'digest-mismatch',
  'delete-blocked',
  'parked',
] as const

/** One resolved or informational entry in the History of Sync details. */
export const SyncHistoryItemSchema = z.object({
  id: identity,
  at: timestamp,
  /** Stable kind: a refusal that already reverted, a resolved row, or a mirror note. */
  kind: z.enum([
    'resolved',
    'reverted',
    'server-delete-unknown-destination',
    'server-delete-cycle',
    'applied-elsewhere',
  ]),
  categoryPath: z.string(),
  field: z.string(),
  macValue: z.string().nullable(),
  dashboardValue: z.string().nullable(),
  reason: z.string().optional(),
})
export type SyncHistoryItem = z.infer<typeof SyncHistoryItemSchema>

/** Longest History the workspace keeps. */
export const SYNC_HISTORY_LIMIT = 50

export const DeclinedFieldSchema = z.object({
  kind: z.enum(DECLINED_KINDS),
  localValue: z.string().nullable(),
  serverValue: z.string().nullable(),
})

/** The single account this Mac syncs with. */
export const AccountBindingSchema = z.object({
  accountId: z.string().min(1),
  /** From the verified identity; null when migrated from v1, which never stored it. */
  displayEmail: z.string().nullable(),
  serverCategoryIds: z.record(identity, z.number().int().positive()),
  /** Last server state seen: the three-way merge base. */
  base: z.record(
    identity,
    z.object({
      name: z.string(),
      color: CategoryColorSchema,
      parentLocalId: identity.nullable(),
    }),
  ),
  /** localId -> field ('delete' included) -> declined marker. */
  declined: z.record(identity, z.record(z.string(), DeclinedFieldSchema)),
  /** Server deletions already mirrored: local source id -> local destination id. */
  deletionReceipts: z.record(identity, identity),
  lastSyncedAt: timestamp.nullable(),
})
export type AccountBinding = z.infer<typeof AccountBindingSchema>

export const RecoveryCopySchema = z.object({
  id: identity,
  categoryId: identity,
  text: z.string(),
  reason: z.string(),
  createdAt: timestamp,
  restoredTo: identity.optional(),
  /** Where the text came from: another account, an older version, or a note of the first versions. */
  origin: z
    .object({
      kind: z.enum(['other-account', 'older-version', 'legacy-note']),
      accountId: z.string().nullable(),
    })
    .optional(),
})
export type RecoveryCopy = z.infer<typeof RecoveryCopySchema>

/** What the migration did, keyed by v1 file checksum so each change imports once. */
export const MigrationReceiptSchema = z.object({
  version: z.literal(2),
  /** Checksum of the converted source file, or null when the workspace was created fresh. */
  sourceChecksum: sha256Hex.nullable(),
  receipts: z.record(
    sha256Hex,
    z.object({
      fileName: z.string(),
      accountId: z.string().nullable(),
      outcome: z.enum([
        'source-converted',
        'recovery-imported',
        'backup-preserved',
        'older-version-imported',
      ]),
      at: timestamp,
    }),
  ),
  /** Last checksum seen per v1 file name. */
  v1Files: z.record(z.string(), sha256Hex),
  /** Completions an older build retired without text. Only CoreLive Dashboard has their words. */
  dashboardOnly: z.record(
    identity,
    z.object({
      completedAt: timestamp,
      originalCategoryId: identity,
      cancelled: z.boolean(),
      /** Older receipts cannot establish which account or category maps to this marker. */
      sourceAccountId: z.string().optional(),
      categoryVerified: z.boolean().optional(),
      /** Original category from the verified v1 owner, kept even before a local mapping exists. */
      sourceServerCategoryId: z.number().int().optional(),
    }),
  ),
  /** How much the migration brought over and kept. */
  summary: z
    .object({
      sourceAccountId: z.string().nullable(),
      importedDrafts: z.number().int().nonnegative(),
      importedCompletions: z.number().int().nonnegative(),
      recoveryCopies: z.number().int().nonnegative(),
      v1FilesKept: z.number().int().nonnegative(),
      preservedBackups: z.number().int().nonnegative(),
    })
    .nullable(),
})
export type MigrationReceipt = z.infer<typeof MigrationReceiptSchema>

/** A task addition's immutable result, retained with its original account scope. */
export const TaskAdditionSchema = z.object({
  accountId: z.string().nullable(),
  deviceId: identity,
  categoryId: identity,
  categoryPath: z.string(),
  rowId: identity,
  title: z.string().min(1).max(255),
})
export type TaskAddition = z.infer<typeof TaskAdditionSchema>

/** A durable answer to a replayed command id. Older receipts lack addition data. */
export const CommandReceiptSchema = z.object({
  digest: z.string(),
  completionId: identity.optional(),
  taskAddition: TaskAdditionSchema.optional(),
  revision,
})

const TaskAdditionReceiptSchema = z.object({
  digest: z.string(),
  taskAddition: TaskAdditionSchema,
})

/** Version 2 of the workspace: one per device, `ownerId: "device"`. */
export const OfflineWorkspaceSchema = z.object({
  version: z.literal(2),
  ownerId: z.literal(DEVICE_OWNER_ID),
  deviceId: identity,
  revision,
  createdAt: timestamp,
  selectedCategoryId: identity,
  categories: z.array(LocalCategorySchema),
  preferences: OfflinePreferencesSchema,
  dailyLines: DailyLinesSchema.default({
    categoryId: null,
    lines: [],
    lastAddedDay: null,
  }),
  drafts: z.record(identity, DraftSchema),
  completions: z.record(identity, OfflineCompletionSchema),
  retiredCompletions: z.record(identity, RetiredCompletionSchema).default({}),
  outbox: z.record(identity, OutboxEntrySchema),
  categoryOutbox: z.record(identity, CategoryOutboxEntrySchema).default({}),
  syncHistory: z.array(SyncHistoryItemSchema).default([]),
  commandReceipts: z.record(identity, CommandReceiptSchema),
  taskAdditionReceipts: z
    .record(identity, TaskAdditionReceiptSchema)
    .default({}),
  categoryMoves: z.record(identity, identity),
  binding: AccountBindingSchema.nullable(),
  migration: MigrationReceiptSchema,
  checkpoint: z
    .object({
      day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      timezone: z.string(),
      total: z.number().int().nonnegative(),
      fetchedAt: timestamp,
      identities: z.record(
        identity,
        LocalCompletionProjectionSchema.nullable(),
      ),
    })
    .nullable(),
  recoveryCopies: z.array(RecoveryCopySchema),
})
export type OfflineWorkspace = z.infer<typeof OfflineWorkspaceSchema>

/** The records that grow with use; {@link validateWorkspaceChange} validates them per entry. */
const BULK_RECORD_SCHEMAS = {
  completions: OfflineCompletionSchema,
  retiredCompletions: RetiredCompletionSchema,
  outbox: OutboxEntrySchema,
  categoryOutbox: CategoryOutboxEntrySchema,
  commandReceipts: CommandReceiptSchema,
  taskAdditionReceipts: TaskAdditionReceiptSchema,
} as const
const BULK_RECORD_KEYS = Object.keys(BULK_RECORD_SCHEMAS) as Array<
  keyof typeof BULK_RECORD_SCHEMAS
>
const WorkspaceWithoutBulkRecordsSchema = OfflineWorkspaceSchema.omit({
  completions: true,
  retiredCompletions: true,
  outbox: true,
  categoryOutbox: true,
  commandReceipts: true,
  taskAdditionReceipts: true,
})

/**
 * Validates a candidate workspace against the schema, re-checking only what changed.
 *
 * Entries of the growing records that are the very same object as in the previously
 * validated workspace are valid by construction and are reused, so a commit that changes
 * one completion validates one completion instead of the whole history (#216 perf gate).
 * Everything else, including every other field, goes through the full schema, and a
 * candidate that shares nothing with `previous` costs exactly one full parse.
 *
 * @param candidate - The reducer's output; may share unchanged entry objects with `previous`.
 * @param previous - The last fully validated workspace.
 * @returns The validated workspace (shared entries are the same references as in `previous`).
 * @throws {z.ZodError} When any field or changed entry is invalid.
 * @example const next = validateWorkspaceChange({ ...state, revision: state.revision + 1 }, state)
 */
export function validateWorkspaceChange(
  candidate: unknown,
  previous: OfflineWorkspace,
): OfflineWorkspace {
  const rest = WorkspaceWithoutBulkRecordsSchema.parse(candidate)
  const source = candidate as Record<string, unknown>
  const bulk: Record<string, Record<string, unknown>> = {}
  for (const key of BULK_RECORD_KEYS) {
    const container = source[key] ?? {}
    // A malformed container (not a plain object) fails the full record schema.
    if (typeof container !== 'object' || container === null)
      OfflineWorkspaceSchema.shape[key].parse(container)
    const before: Record<string, unknown> = previous[key]
    if (container === before) {
      bulk[key] = before
      continue
    }
    const after: Record<string, unknown> = {}
    for (const [id, entry] of Object.entries(container)) {
      after[id] =
        before[id] === entry
          ? entry
          : (identity.parse(id), BULK_RECORD_SCHEMAS[key].parse(entry))
    }
    bulk[key] = after
  }
  return { ...rest, ...bulk } as OfflineWorkspace
}

/**
 * Settled history moved out of the keep path (#216 perf gate): completions and retired
 * records old enough that no Undo, clear, outbox or conflict flow can touch them.
 * Same envelope and durability as the workspace; nothing here is ever deleted.
 */
export const WorkspaceArchiveSchema = z.object({
  version: z.literal(1),
  ownerId: z.literal(DEVICE_OWNER_ID),
  completions: z.record(identity, OfflineCompletionSchema),
  retiredCompletions: z.record(identity, RetiredCompletionSchema),
})
export type WorkspaceArchive = z.infer<typeof WorkspaceArchiveSchema>

/** Registry v2: the attached account, the sign-out journal and the pending Connect. */
export const DeviceRegistrySchema = z.object({
  version: z.literal(2),
  deviceId: identity,
  attachedAccountId: z.string().nullable(),
  /** The server said that this account was deleted, so a Mac that belongs to it may connect another one. */
  deletedAccountId: z.string().nullish(),
  signOutPending: z.boolean(),
  pendingConnect: z
    .object({ accountId: z.string().min(1), displayEmail: z.string() })
    .nullable(),
})
export type DeviceRegistry = z.infer<typeof DeviceRegistrySchema>

/** A draft read for one local category. */
export interface OfflineDraftRecord {
  categoryId: string
  draft: OfflineDraft
  /** The record that an Undo opened. Its `lineId` is the row that has the words now. */
  undone?: OfflineCompletion
  /** No note had that row before: the finished line was changed, deleted or cleared, so Undo wrote a new one. */
  isNewLine?: boolean
}

const commandIdentity = z.object({ commandId: identity })
const categoryCommand = commandIdentity.extend({
  categoryId: identity,
  requireActiveCategory: z.literal(true).optional(),
})
const SaveCommandSchema = categoryCommand.extend({
  type: z.literal('save'),
  baseRevision: revision,
  rows: z.array(DraftRowSchema),
})
/** A save that the disk has not taken. The removed rows stood in the note before it. When somebody changes the note
 * since, they tell a line that the writer has changed from a new one, so that it does not come back beside its new words.
 */
export const UnsavedDraftSchema = SaveCommandSchema.extend({
  removedIds: z.array(identity).optional(),
})
export type UnsavedDraft = z.infer<typeof UnsavedDraftSchema>
export const WorkspaceCommandSchema = z.discriminatedUnion('type', [
  SaveCommandSchema,
  categoryCommand.extend({
    type: z.literal('complete'),
    baseRevision: revision,
    rowId: identity,
    completionId: identity,
    completedAt: timestamp,
    timezone: z.string().min(1).max(100),
  }),
  commandIdentity.extend({ type: z.literal('undo'), completionId: identity }),
  commandIdentity.extend({
    type: z.literal('recordCompletedTask'),
    categoryId: identity,
    /** The caller named no category, so a repeated request can carry another one. */
    isDefaultCategory: z.boolean().optional(),
    completionId: identity,
    title: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .regex(/^[^\r\n\0]+$/),
    completedAt: timestamp,
    timezone: z.string().min(1).max(100),
  }),
  commandIdentity.extend({ type: z.literal('clear'), completionId: identity }),
  categoryCommand.extend({ type: z.literal('select') }),
  commandIdentity.extend({
    type: z.literal('moveCategory'),
    sourceId: identity,
    destinationId: identity,
  }),
  commandIdentity.extend({
    type: z.literal('moveCompletion'),
    completionId: identity,
    categoryId: identity,
  }),
  commandIdentity.extend({
    type: z.literal('correctTime'),
    completionId: identity,
    completedAt: timestamp,
  }),
  commandIdentity.extend({
    type: z.literal('resolveConflict'),
    completionId: identity,
    choice: z.enum(['server', 'local']),
    expectedLocalRevision: revision,
    expectedRemoteRevision: revision,
    /** The category the writer saw under "On the server"; another one there refuses the choice. */
    expectedRemoteCategoryId: identity.optional(),
  }),
  commandIdentity.extend({
    type: z.literal('retrySync'),
    completionId: identity,
  }),
  commandIdentity.extend({
    type: z.literal('restoreRecovery'),
    copyId: identity,
    destinationId: identity,
  }),
  commandIdentity.extend({
    type: z.literal('categoryCreate'),
    /** Chosen by the caller so the editor can select the new category without a lookup. */
    categoryId: identity,
    name: z.string().max(255),
    color: CategoryColorSchema,
    parentId: identity.nullable(),
    notesOnly: z.boolean().optional(),
    /** LiveEditor stays at its note, for a category that is made in Settings. */
    isInBackground: z.boolean().optional(),
  }),
  commandIdentity.extend({
    type: z.literal('categoryRename'),
    categoryId: identity,
    name: z.string().max(255),
  }),
  commandIdentity.extend({
    type: z.literal('categoryRecolor'),
    categoryId: identity,
    color: CategoryColorSchema,
  }),
  commandIdentity.extend({
    type: z.literal('categorySetNotesOnly'),
    categoryId: identity,
    notesOnly: z.boolean(),
  }),
  commandIdentity.extend({
    type: z.literal('categoryReparent'),
    categoryId: identity,
    parentId: identity.nullable(),
  }),
  // The three file commands come from main only; see NOTE_FILE_COMMAND_TYPES.
  commandIdentity.extend({
    type: z.literal('fileOpened'),
    categoryId: identity,
    name: z.string().max(255),
    text: z.string(),
    file: NoteFileSchema.omit({ savedRevision: true }),
    /** Removed categories that still have this file, under any of its names. */
    unlinkedCategoryIds: z.array(identity),
  }),
  commandIdentity.extend({
    type: z.literal('fileLoaded'),
    categoryId: identity,
    text: z.string(),
    file: NoteFileSchema.omit({ savedRevision: true }),
  }),
  commandIdentity.extend({
    type: z.literal('fileSaved'),
    categoryId: identity,
    file: NoteFileSchema,
    /** Categories that were linked to the same file; it belongs to this one now. */
    unlinkedCategoryIds: z.array(identity),
  }),
  commandIdentity.extend({
    type: z.literal('dailyLinesSet'),
    categoryId: identity,
    lines: newDailyLines,
  }),
  commandIdentity.extend({
    type: z.literal('categoryDelete'),
    categoryId: identity,
    destinationId: identity,
  }),
  commandIdentity.extend({
    type: z.literal('syncDetailAction'),
    /** Row id from {@link SyncDetailRow}: `<localId>:<field>`. */
    rowId: z.string().min(1).max(100),
    action: SyncDetailActionSchema,
    /** Required by `choose-another-name`. */
    name: z.string().max(255).optional(),
  }),
  commandIdentity.extend({
    type: z.literal('preferences'),
    expectedRevision: revision,
    patch: UserSettingsPatchSchema,
    theme: z.string().min(1).max(50).optional(),
  }),
])
export type WorkspaceCommand = z.infer<typeof WorkspaceCommandSchema>

/** Commands that carry a file path. Main refuses them from a window, so a page can never choose a path. */
export const NOTE_FILE_COMMAND_TYPES: ReadonlySet<WorkspaceCommand['type']> =
  new Set(['fileOpened', 'fileLoaded', 'fileSaved'])

/** Bounded renderer-facing projection; large history and command ledgers stay in the worker. */
export interface OfflineWorkspaceView {
  ownerId: string
  revision: number
  selectedCategoryId: string
  categories: LocalCategory[]
  preferences: OfflinePreferences
  /** The daily list with the category its lines go to now. */
  dailyLines: Pick<DailyLines, 'categoryId' | 'lines'>
  draft: OfflineDraft
  pendingCount: number
  blockedCount: number
  recentUndo: OfflineCompletion[]
  eligibleUndoCount: number
  checkpoint: OfflineWorkspace['checkpoint']
  today: OfflineTodayCount
  nextClearAt: number | null
  nextUndoAt: number | null
  /** Local source id -> local destination id of every removed category. */
  categoryMoves: Record<string, string>
  recoveryCopyCount: number
  /** "Needs a look" rows on the Sync details page. */
  needsALookCount: number
  /** The bound account's display facts; null on a Mac that never attached. */
  binding: {
    accountId: string
    displayEmail: string | null
    lastSyncedAt: number | null
  } | null
}

/**
 * Sync health for the editor. `local-only` covers both a Mac that never attached and one
 * that signed out; the editor then shows only the save line.
 */
export type OfflineSyncStatus = SyncStatus

export type OfflineEditorSnapshot = {
  /** Main's transient publication order, independent of durable workspace revisions. */
  sequence?: number
} & (
  | {
      phase: 'ready'
      generation: number
      workspace: OfflineWorkspaceView
      sync: OfflineSyncStatus
      storageError?: boolean
      /** What could not be saved last, one for each note. A page that starts anew shows it again. */
      unsavedDrafts?: UnsavedDraft[]
    }
  | {
      phase: 'opening' | 'recovery'
      generation: number
      reason?: string
      canRecover?: boolean
    }
)
export type OfflineCommandResult =
  | {
      ok: true
      generation: number
      revision: number
      workspace: OfflineWorkspaceView | null
      writtenDraft?: OfflineDraftRecord
    }
  | {
      ok: false
      reason: string
      /** Extra copy input, e.g. the name of a child that would meet its own name at the top level after a delete. */
      detail?: string
    }
