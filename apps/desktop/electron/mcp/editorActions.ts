import { randomUUID } from 'node:crypto'

import type {
  OfflineEditorSnapshot,
  TaskAddition,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { createCategoryHierarchy } from '@corelive/live-editor/categoryHierarchy'

import type { OfflineEditorController } from '../offline/OfflineEditorController'
import type { OfflineEditorIPC } from '../offline/OfflineEditorIPC'

import { McpActionError } from './result'
import {
  ACCOUNT_PROMPT_NEXT_ACTION,
  dispatchMcpAction,
  type McpActions,
  type McpCall,
} from './tools'

export type EditorRuntime = {
  controller: OfflineEditorController
  ipc: OfflineEditorIPC
}
type Ready = Extract<OfflineEditorSnapshot, { phase: 'ready' }>
type CommandIntent = WorkspaceCommand extends infer C
  ? C extends WorkspaceCommand
    ? Omit<C, 'commandId'>
    : never
  : never

const nextSteps: Record<string, string> = {
  'category-unavailable': 'List categories and confirm the intended target.',
  'revision-conflict':
    'Read the current revision and preserve intervening edits before saving.',
  'conflict-open':
    'Read both versions with list_pending_records and choose one with resolve_completion_conflict first.',
  'command-conflict':
    'Inspect the original operation. A separate request requires a fresh operation ID.',
  'account-changed':
    'Read the current account and category before starting a new request.',
  'connection-not-pending': ACCOUNT_PROMPT_NEXT_ACTION,
  'invalid-row': 'Read the current row IDs and check the editor input limit.',
}

/** Translates workspace refusals into caller-safe recovery instructions without returning worker diagnostics.
 * @example workspaceRefusal('revision-conflict', {categoryId})
 */
export function workspaceRefusal(
  reason: string,
  detail: Record<string, unknown> = {},
) {
  const interrupted = [
    'result-unknown',
    'storage-failed',
    'worker-unavailable',
    'worker-crashed',
    'worker-exit',
    'worker-closed',
  ].includes(reason)
  return new McpActionError(
    reason,
    interrupted
      ? 'Check the original operation ID before attempting another change.'
      : (nextSteps[reason] ??
          'Read the current CoreLive state and check the requested operation.'),
    interrupted ? 'unknown' : 'none',
    detail,
  )
}

/** Returns only the fields an agent needs to confirm a durable save; the account/device scope stays in CoreLive.
 * @example additionResult(operationId, saved)
 */
function additionResult(operationId: string, saved: TaskAddition) {
  return {
    status: 'saved',
    operationId,
    categoryId: saved.categoryId,
    categoryPath: saved.categoryPath,
    rowId: saved.rowId,
    title: saved.title,
  }
}

/** Executes a single editor or category operation against one flushed snapshot and the ordinary storage actor.
 * @example await runEditorAction(runtime, snapshot, parseMcpCall('read_draft',{}))
 */
async function runEditorAction(
  controller: OfflineEditorController,
  snapshot: Ready,
  call: McpCall,
  selectedAtStart = snapshot.workspace.selectedCategoryId,
): Promise<Record<string, unknown>> {
  const { generation, workspace } = snapshot
  const active = workspace.categories.filter((c) => !c.removed && !c.historical)
  const paths = createCategoryHierarchy(active).paths
  const requireCategory = (id: string) => {
    if (!paths.has(id))
      throw workspaceRefusal('category-unavailable', { categoryId: id })
    return id
  }
  const command = async (
    intent: CommandIntent,
    result: Record<string, unknown> = {},
  ) => {
    const outcome = await controller.command(generation, {
      ...intent,
      commandId: randomUUID(),
    })
    if (!outcome.ok) {
      const detail: Record<string, unknown> = {
        ...result,
        ...(outcome.detail ? { detail: outcome.detail } : {}),
      }
      if (outcome.reason === 'revision-conflict' && 'baseRevision' in intent) {
        detail.expectedRevision = intent.baseRevision
        // The refusal is final even if the worker stops before it can report the current revision.
        const current = await controller
          .draft(generation, intent.categoryId)
          .catch(() => undefined)
        if (current?.categoryId === intent.categoryId)
          detail.currentRevision = current.draft.revision
      }
      throw workspaceRefusal(outcome.reason, detail)
    }
    if (!outcome.workspace)
      throw new McpActionError(
        'account-changed',
        'Inspect the original operation before repeating the change.',
        'unknown',
      )
    // The next change uses the revision of the edited document or preferences, even if other categories changed.
    let revision = outcome.revision
    if ('baseRevision' in intent && outcome.writtenDraft)
      revision = outcome.writtenDraft.draft.revision
    if (intent.type === 'preferences')
      revision = outcome.workspace.preferences.revision
    // A repeated request can belong to another category than the one that is selected now.
    const recorded =
      intent.type === 'recordCompletedTask' &&
      outcome.workspace.recentUndo.find(({ id }) => id === intent.completionId)
    return {
      ...result,
      ...(recorded ? { categoryId: recorded.categoryId } : {}),
      status: 'saved',
      revision,
    }
  }
  const actions: McpActions = {
    export_workspace: async () => ({
      writing: await controller.export(generation),
    }),
    read_draft: async (args) => {
      const id = requireCategory(
        args.categoryId ?? workspace.selectedCategoryId,
      )
      const categoryPath = paths.get(id)
      if (args.textPage) {
        const result = await controller.draftPage(generation, {
          categoryId: id,
          page: args.textPage,
        })
        switch (result.status) {
          case 'page':
            return { categoryId: id, categoryPath, ...result.page }
          case 'revision-conflict':
            throw workspaceRefusal('revision-conflict', {
              expectedRevision: args.textPage.expectedRevision,
              currentRevision: result.currentRevision,
            })
          case 'category-unavailable':
            throw workspaceRefusal('category-unavailable', { categoryId: id })
          case 'invalid-offset':
            throw new McpActionError(
              'invalid-input',
              'Use a nextOffset from a previous page, or start at zero.',
            )
        }
      }
      const { categoryId, draft } = await controller.draft(generation, id)
      if (id !== categoryId)
        throw workspaceRefusal('category-unavailable', { categoryId: id })
      return {
        categoryId,
        categoryPath,
        revision: draft.revision,
        text: draft.rows.map((row) => row.text).join('\n'),
        rows: draft.rows,
      }
    },
    append_unfinished_task: async (args) =>
      additionResult(
        args.operationId,
        await controller.appendMcpTask(generation, {
          ...args,
          selectedAtStart,
        }),
      ),
    get_task_addition_result: async ({ operationId, original }) => {
      const saved = await controller.findMcpTask(
        generation,
        operationId,
        original,
      )
      if (!saved)
        throw new McpActionError(
          'result-unknown',
          'Report the unconfirmed addition without resending it.',
          'unknown',
          { operationId },
        )
      return additionResult(operationId, saved)
    },
    list_categories: () => ({
      selectedCategoryId: workspace.selectedCategoryId,
      categories: active.map(
        ({ id, name, parentId, color, isDefault, notesOnly }) => ({
          categoryId: id,
          name,
          parentId,
          color,
          isDefault,
          notesOnly,
          path: paths.get(id),
        }),
      ),
    }),
    edit_draft: async (args) =>
      command(
        {
          type: 'save',
          requireActiveCategory: true,
          ...args,
          // The editor joins rows with a line feed; a carriage return would shift every place after it.
          rows: args.rows.map((row) => ({
            ...row,
            text: row.text.replaceAll('\r', ''),
          })),
          categoryId: requireCategory(args.categoryId),
        },
        { categoryId: args.categoryId, baseRevision: args.baseRevision },
      ),
    complete_draft_line: async (args) => {
      const completionId = randomUUID()
      return command(
        {
          type: 'complete',
          ...args,
          requireActiveCategory: true,
          categoryId: requireCategory(args.categoryId),
          completionId,
          completedAt: Date.now(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        { completionId, categoryId: args.categoryId, rowId: args.rowId },
      )
    },
    record_completed_task: async (args) => {
      // The workspace checks the category itself: a repeated request must succeed also after it is gone.
      const categoryId = args.categoryId ?? workspace.selectedCategoryId
      const completionId = args.completionId ?? randomUUID()
      return command(
        {
          type: 'recordCompletedTask',
          categoryId,
          isDefaultCategory: args.categoryId === undefined,
          completionId,
          title: args.title,
          completedAt: args.completedAt
            ? Date.parse(args.completedAt)
            : Date.now(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        // An older one is not in the answer of the workspace, so its category stays unnamed.
        args.completionId && args.categoryId === undefined
          ? { completionId }
          : { completionId, categoryId },
      )
    },
    undo_completion: async (args) => command({ type: 'undo', ...args }, args),
    clear_completed_line: async (args) =>
      command({ type: 'clear', ...args }, args),
    move_completion: async (args) =>
      command({ type: 'moveCompletion', ...args }, args),
    correct_completion_time: async (args) =>
      command(
        {
          type: 'correctTime',
          completionId: args.completionId,
          completedAt: Date.parse(args.completedAt),
        },
        args,
      ),
    list_undoable_completions: async (args) => {
      const { total, completions } = await controller.undoHistory(
        generation,
        args.offset,
        args.limit,
      )
      return { total, completions }
    },
    select_category: async (args) =>
      command(
        {
          type: 'select',
          requireActiveCategory: true,
          categoryId: requireCategory(args.categoryId),
        },
        args,
      ),
    create_category: async (args) => {
      const categoryId = randomUUID()
      return command(
        { type: 'categoryCreate', categoryId, ...args },
        { categoryId },
      )
    },
    rename_category: async (args) =>
      command({ type: 'categoryRename', ...args }, args),
    recolor_category: async (args) =>
      command({ type: 'categoryRecolor', ...args }, args),
    set_category_notes_only: async (args) =>
      command({ type: 'categorySetNotesOnly', ...args }, args),
    move_category: async (args) =>
      command({ type: 'categoryReparent', ...args }, args),
    promote_category: async (args) =>
      command({ type: 'categoryReparent', ...args, parentId: null }, args),
    delete_category: async (args) =>
      command({ type: 'categoryDelete', ...args }, args),
    move_removed_category_writing: async (args) =>
      command({ type: 'moveCategory', ...args }, args),
    update_editor_preferences: async (args) => {
      // The agent-facing key carries the px unit; the stored preference key does not.
      const { liveEditorFontSizePx, ...stored } = args.patch
      const patch =
        liveEditorFontSizePx === undefined
          ? stored
          : { ...stored, liveEditorFontSize: liveEditorFontSizePx }
      return command({ type: 'preferences', ...args, patch })
    },
    retry_completion_sync: async (args) =>
      command({ type: 'retrySync', ...args }, args),
    resolve_completion_conflict: async (args) =>
      command({ type: 'resolveConflict', ...args }, args),
    resolve_sync_detail: async (args) =>
      command({ type: 'syncDetailAction', ...args }),
    restore_recovery_copy: async (args) =>
      command({ type: 'restoreRecovery', ...args }, args),
    list_recovery_copies: async (args) =>
      controller.recoveryCopies(generation, args.offset, args.limit),
    list_pending_records: async (args) =>
      controller.details(generation, args.offset, args.limit),
  }
  const result = await dispatchMcpAction(actions, call)
  if (!result)
    throw new McpActionError(
      'unknown-tool',
      'List CoreLive tools and choose the intended operation.',
    )
  return result
}

/** Serializes the MCP operations that read or change what LiveEditor shows.
 * The app dispatcher shares this queue between editor commands and reloads.
 * @example const enqueue = createEditorOperationQueue()
 */
export function createEditorOperationQueue() {
  let tail = Promise.resolve()
  return async <Result>(run: () => Promise<Result>): Promise<Result> => {
    const result = tail.then(run)
    tail = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }
}

/** Coordinates each agent's draft read or mutation with the live renderer and other MCP clients.
 * The writer goes on typing meanwhile: LiveEditor puts letters that are not saved yet over what the agent has changed.
 * @example const dispatch = createEditorDispatcher(controller, ipc)
 */
export function createEditorDispatcher(
  controller: OfflineEditorController,
  ipc: Pick<OfflineEditorIPC, 'saveTyped'>,
  enqueue = createEditorOperationQueue(),
) {
  return async (call: McpCall): Promise<Record<string, unknown>> =>
    enqueue(async () => {
      const snapshot = await controller.readSnapshot()
      if (snapshot.phase !== 'ready')
        throw new McpActionError(
          'workspace-unavailable',
          'Open CoreLive and inspect workspace recovery.',
        )
      if (call.name === 'get_task_addition_result')
        return runEditorAction(controller, snapshot, call)
      const binding = controller.mcpAccountBinding()
      let flushed = await ipc.saveTyped(snapshot.generation, 'agent')
      // An unacknowledged pre-write challenge cannot have dispatched the addition. Only this safe retry is automatic.
      if (
        !flushed.saved &&
        call.name === 'append_unfinished_task' &&
        !binding?.signal.aborted
      )
        flushed = await ipc.saveTyped(snapshot.generation, 'agent')
      if (!flushed.saved)
        throw new McpActionError(
          'flush-failed',
          'Finish typing or composing in LiveEditor and retry.',
        )
      const current = await controller.readSnapshot()
      if (
        current.phase !== 'ready' ||
        current.generation !== snapshot.generation ||
        binding?.signal.aborted ||
        (binding?.epoch ?? null) !==
          (controller.mcpAccountBinding()?.epoch ?? null)
      )
        throw workspaceRefusal('account-changed')
      return await runEditorAction(
        controller,
        current,
        call,
        // The writer can have chosen a note that the workspace does not know of yet.
        flushed.openNoteId ?? snapshot.workspace.selectedCategoryId,
      )
    })
}
