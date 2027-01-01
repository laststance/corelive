import type { SyncOutcome } from '@corelive/desktop-contract/category-sync'
import type { CompletionRange } from '@corelive/desktop-contract/completion-history'
import type {
  FinishedDay,
  FinishedDayQuery,
  FinishedLine,
  FinishedYear,
  FinishedYearQuery,
  OfflineRecoveryPreview,
  OfflineUndoPage,
} from '@corelive/desktop-contract/offline-editor-api'
import type {
  CountCheckpoint,
  EditorCategory,
} from '@corelive/desktop-contract/offline-workspace'
import type {
  AccountBinding,
  CategoryOutboxEntry,
  OfflineCompletion,
  OfflineDraftRecord,
  OfflineWorkspace,
  OfflineWorkspaceView as WorkspaceView,
  OutboxEntry,
  TaskAddition,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'

import type { DeviceHistory } from '../mcp/historyDevice'

import { waitingCompletionCount } from './completionUpload'
import { dailyLinesCategory } from './dailyLines'
import type { DraftTextPageInput, DraftTextPageResult } from './draftTextPage'
import {
  needsALookCount,
  openRecoveryCopyCount,
  type SyncDetailsView,
} from './syncDetails'
import { workspaceToday } from './workspaceCounts'

export type { OfflineWorkspaceView as WorkspaceView } from '@corelive/desktop-contract/offline-workspace-v2'

/** The binding facts the controller needs for status and attach decisions. */
type BindingInfo = Pick<
  AccountBinding,
  'accountId' | 'displayEmail' | 'lastSyncedAt'
>

/** A storage milestone or an operation that finished and has already attempted to send its reply. */
export type WorkspaceWorkerActivity =
  | { activity: 'storage-progress' }
  | { activity: 'request-settled'; requestId: string }

export interface WorkspaceWorkerCalls {
  open: { input: null; output: WorkspaceView }
  mcpCompletionHistory: { input: CompletionRange; output: DeviceHistory }
  /** The days of "Your year" with their counts; asked for only while it is open. */
  finishedYear: { input: FinishedYearQuery; output: FinishedYear }
  /** One page of the lines of a day. */
  finishedDay: { input: FinishedDayQuery; output: FinishedDay }
  appendTask: {
    input: {
      operationId: string
      categoryId?: string
      selectedAtStart?: string
      title: string
      accountId: string | null
    }
    output: { view: WorkspaceView; addition: TaskAddition }
  }
  findTaskAddition: {
    input: {
      operationId: string
      accountId: string | null
      original?: Pick<
        WorkspaceWorkerCalls['appendTask']['input'],
        'categoryId' | 'title'
      >
    }
    output: TaskAddition | null
  }
  command: {
    input: WorkspaceCommand
    output: WorkspaceView & { writtenDraft: OfflineDraftRecord }
  }
  draft: { input: { categoryId: string }; output: OfflineDraftRecord }
  /** The note as it is now, with a change that is still being written. It waits for nothing. */
  draftNow: { input: { categoryId: string }; output: OfflineDraftRecord }
  draftPage: {
    input: { categoryId: string; page: DraftTextPageInput }
    output: DraftTextPageResult | { status: 'category-unavailable' }
  }
  /** Uncertain entries plus how many derived keeps could be frozen and sent now (capped at `limit`). */
  pending: {
    input: { limit: number }
    output: { uncertain: OutboxEntry[]; sendable: number }
  }
  /** Every completion waiting for the dashboard, archive included; Settings shows the count after Connect. */
  pendingTotal: { input: null; output: number }
  /** Derives, freezes and marks the next batch in flight; uncertain entries are replayed. */
  markSentBatch: {
    input: { accountId: string; limit: number }
    output: OutboxEntry[]
  }
  receipts: {
    input: { accountId: string; receipts: unknown[] }
    output: WorkspaceView
  }
  /** Uncertain category entries, and the queued ones up to the first that cannot go yet (#412). */
  categoryPending: {
    input: { limit: number }
    output: {
      uncertain: CategoryOutboxEntry[]
      sendable: CategoryOutboxEntry[]
    }
  }
  /** Freezes the wire payload and marks category operations in flight. */
  markCategorySent: {
    input: { accountId: string; operationIds: string[] }
    output: CategoryOutboxEntry[]
  }
  categoryReceipts: {
    input: { accountId: string; receipts: SyncOutcome[] }
    output: WorkspaceView
  }
  /** Counts an unanswered receipt lookup. */
  noteCategoryQuery: {
    input: { accountId: string; operationIds: string[] }
    output: WorkspaceView
  }
  /** Parks operations that the server refused on their own, with a 4xx other than 401. */
  parkCategory: {
    input: { accountId: string; operationIds: string[] }
    output: WorkspaceView
  }
  syncDetails: { input: null; output: SyncDetailsView }
  reconcile: {
    input: {
      accountId: string
      displayEmail: string | null
      categories: EditorCategory[]
      deletions: { sourceId: number; destinationId: number }[]
    }
    output: WorkspaceView
  }
  markSynced: {
    input: { accountId: string; at: number }
    output: WorkspaceView
  }
  binding: { input: null; output: BindingInfo | null }
  /** Makes a Mac that belonged to a deleted account like one that never had an account. */
  forgetAccount: { input: { accountId: string }; output: WorkspaceView }
  localCategory: { input: { serverId: number }; output: string | null }
  recoveryCopies: {
    input: { offset: number; limit: number }
    output: { total: number; copies: OfflineWorkspace['recoveryCopies'] }
  }
  clearDue: { input: null; output: WorkspaceView }
  /** Moves settled history to the archive file; idle work, never on the keep path. */
  archive: { input: null; output: { archived: number } }
  details: {
    input: { offset: number; limit: number }
    output: {
      total: number
      records: { entry: OutboxEntry; completion: OfflineCompletion }[]
    }
  }
  checkpoint: {
    input: {
      accountId: string
      expectedRevision: number
      checkpoint: CountCheckpoint
    }
    output: WorkspaceView
  }
  tracked: {
    input: null
    output: {
      revision: number
      completionIds: string[]
      complete: boolean
      total: number
    }
  }
  undoHistory: {
    input: { offset: number; limit: number; search?: string }
    output: OfflineUndoPage
  }
  finishedLine: {
    input: { completionId: string }
    output: FinishedLine | null
  }
  export: { input: null; output: string }
  previewRecovery: { input: null; output: OfflineRecoveryPreview }
  recover: { input: null; output: WorkspaceView }
}

export type WorkspaceWorkerRequest = {
  [K in keyof WorkspaceWorkerCalls]: {
    requestId: string
    type: K
    input: WorkspaceWorkerCalls[K]['input']
  }
}[keyof WorkspaceWorkerCalls]

/** Snapshot projection runs in the storage worker so even large queues never block main's shortcuts.
 * @param archivedPending - Archived keeps that never uploaded; they wait for the dashboard too.
 * @example workspaceView(state)
 */
export function workspaceView(
  state: OfflineWorkspace,
  archivedPending = 0,
): WorkspaceView {
  const draft = state.drafts[state.selectedCategoryId]
  if (!draft) throw new Error('Invalid selected workspace category')
  const entries = Object.values(state.outbox)
  const eligible = eligibleUndo(state)
  return {
    ownerId: state.ownerId,
    revision: state.revision,
    selectedCategoryId: state.selectedCategoryId,
    categories: state.categories,
    preferences: state.preferences,
    dailyLines: {
      categoryId: dailyLinesCategory(state),
      lines: state.dailyLines.lines,
    },
    draft,
    pendingCount: waitingCompletionCount(state) + archivedPending,
    blockedCount: new Set(
      entries
        .filter((entry) => entry.state === 'blocked')
        .map((entry) => entry.operation.completionId),
    ).size,
    recentUndo: eligible.slice(0, 20),
    eligibleUndoCount: eligible.length,
    nextUndoAt: eligible.reduce<number | null>(
      (next, completion) =>
        next === null
          ? completion.undoUntil
          : Math.min(next, completion.undoUntil),
      null,
    ),
    checkpoint: state.checkpoint,
    // Server-recorded destination of each removed category (suggestion for the confirmed move).
    categoryMoves: state.binding?.deletionReceipts ?? {},
    binding: state.binding
      ? {
          accountId: state.binding.accountId,
          displayEmail: state.binding.displayEmail,
          lastSyncedAt: state.binding.lastSyncedAt,
        }
      : null,
    needsALookCount: needsALookCount(state),
    recoveryCopyCount: openRecoveryCopyCount(state),
    today: workspaceToday(
      state,
      Date.now(),
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    ),
    nextClearAt: Object.values(state.completions).reduce<number | null>(
      (next, completion) => {
        if (
          completion.cancelled ||
          completion.cleared ||
          completion.clearAfter === null
        )
          return next
        return next === null
          ? completion.clearAfter
          : Math.min(next, completion.clearAfter)
      },
      null,
    ),
  }
}

/** Lists the completions whose Undo button is still beside the writing; {@link WorkspaceService.undoable} has them all.
 * @example const eligible = eligibleUndo(state)
 */
function eligibleUndo(state: OfflineWorkspace): OfflineCompletion[] {
  return Object.values(state.completions)
    .filter(
      (completion) =>
        !completion.restored && completion.undoUntil >= Date.now(),
    )
    .sort((left, right) => right.undoUntil - left.undoUntil)
}
