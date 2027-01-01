/**
 * Test support: the note of LiveEditor with the real storage thread, and answers of main that can come late.
 *
 * @module durableEditorStoreTestkit
 */
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type {
  OfflineEditorAPI,
  OfflineFlushRequest,
} from '@corelive/desktop-contract/offline-editor-api'
import type {
  OfflineCommandResult,
  OfflineDraftRecord,
  OfflineEditorSnapshot,
  OfflineSyncStatus,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { vi } from 'vitest'

import { DurableEditorStore } from '../../renderer/editor/DurableEditorStore'

import {
  categoryUuid,
  initializeDeviceWorkspace,
} from './deviceWorkspaceFixture'
import {
  WorkspaceWorkerClient,
  WorkspaceWorkerError,
} from './WorkspaceWorkerClient'

const cleanups: (() => Promise<void>)[] = []
export const CATEGORY_ONE = categoryUuid(1)
export const CATEGORY_TWO = categoryUuid(2)
export const LOCAL_ONLY_SYNC: OfflineSyncStatus = {
  state: 'local-only',
  waitingCount: 0,
  lastSyncedAt: null,
  boundEmail: null,
}
/** Runs the renderer store against the real durable worker and the native event-before-reply contract.
 * Only delivery timing is synthetic; no Electron window or real account is touched.
 * @example const fixture = await createFixture('First\nSecond')
 */
export async function createFixture(
  text = 'First\nSecond',
  clear = false,
  removedCategories: number[] = [],
  rowIds: readonly string[] = [],
  categoryCount = 2,
) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-editor-store-'))
  await initializeDeviceWorkspace(directory, {
    categoryCount,
    notes: { 1: text, 2: 'Destination writing' },
    rowIds: { 1: rowIds },
    removedCategories,
    settings: { liveEditorClearOnComplete: clear, liveEditorClearDelayMs: 0 },
  })
  const worker = new WorkspaceWorkerClient({
    directory,
    ownerId: 'device',
    script: new URL('./workspace-worker.ts', import.meta.url),
    execArgv: ['--import', 'tsx'],
  })
  const workspace = await worker.call('open', null)
  let snapshot: OfflineEditorSnapshot = {
    phase: 'ready',
    generation: 0,
    sync: LOCAL_ONLY_SYNC,
    workspace,
  }
  const listeners = new Set<(snapshot: OfflineEditorSnapshot) => void>()
  const flushListeners = new Set<(request: OfflineFlushRequest) => void>()
  const shownListeners = new Set<(requestId?: string) => void>()
  const publish = (next: OfflineEditorSnapshot): void => {
    snapshot = next
    for (const listener of listeners) listener(next)
  }
  /** What the worker has said last about each note. A test cannot stand still for its thread, as the page does. */
  const known = new Map<string, OfflineDraftRecord>()
  for (const { id } of workspace.categories)
    known.set(id, await worker.call('draft', { categoryId: id }))
  const apply: OfflineEditorAPI['command'] = async (generation, command) => {
    if (generation !== snapshot.generation || snapshot.phase !== 'ready')
      return { ok: false, reason: 'account-changed' }
    try {
      const { writtenDraft, ...view } = await worker.call('command', command)
      known.set(writtenDraft.categoryId, writtenDraft)
      publish({
        phase: 'ready',
        generation,
        sync: LOCAL_ONLY_SYNC,
        workspace: view,
      })
      return {
        ok: true,
        generation,
        revision: view.revision,
        workspace: view,
        writtenDraft,
      }
    } catch (error) {
      return {
        ok: false,
        reason:
          error instanceof WorkspaceWorkerError
            ? error.reason
            : 'storage-failed',
        ...(error instanceof WorkspaceWorkerError && error.detail
          ? { detail: error.detail }
          : {}),
      }
    }
  }
  const command = vi.fn(apply)
  const replyFlush = vi.fn<OfflineEditorAPI['replyFlush']>(async () => true)
  const copyWriting = vi.fn<OfflineEditorAPI['copyWriting']>(async () => true)
  const draftNow = vi.fn<OfflineEditorAPI['draftNow']>(
    (_generation, categoryId) => known.get(categoryId) ?? null,
  )
  /** Without {@link answerNow}, main is too late, and the command goes the usual way. */
  const commandNow = vi.fn<OfflineEditorAPI['commandNow']>(() => null)
  /** What main keeps for a page that starts anew. */
  const keepUnsaved = vi.fn<OfflineEditorAPI['keepUnsaved']>(
    async () => undefined,
  )
  const host: OfflineEditorAPI = {
    version: 1,
    snapshot: async () => snapshot,
    command,
    commandNow,
    draft: async (_generation, categoryId) =>
      worker.call('draft', { categoryId }),
    draftNow,
    keepUnsaved,
    retry: async () => {
      publish({
        phase: 'ready',
        generation: snapshot.generation,
        sync: LOCAL_ONLY_SYNC,
        workspace: await worker.call('open', null),
      })
    },
    details: async (_generation, offset, limit) =>
      worker.call('details', { offset, limit }),
    undoHistory: async (_generation, offset, limit) =>
      worker.call('undoHistory', { offset, limit }),
    finishedLine: async (_generation, completionId) =>
      worker.call('finishedLine', { completionId }),
    recoveryCopies: async (_generation, offset, limit) =>
      worker.call('recoveryCopies', { offset, limit }),
    year: async (_generation, query) => worker.call('finishedYear', query),
    yearDay: async (_generation, query) => worker.call('finishedDay', query),
    signIn: async () => undefined,
    openSettings: async () => undefined,
    openDocumentation: async () => undefined,
    showFiles: async () => undefined,
    syncDetails: async () => ({
      rows: [],
      history: [],
      migrationSummary: null,
      preservedBackups: [],
      dashboardOnlyCount: 0,
      recoveryCopyCount: 0,
    }),
    copyWriting,
    export: async () => true,
    previewRecovery: async () => worker.call('previewRecovery', null),
    recover: async () => false,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    onFlush: (listener) => {
      flushListeners.add(listener)
      return () => flushListeners.delete(listener)
    },
    onFileOpened: () => () => undefined,
    onRevealed: () => () => undefined,
    onOpenYear: () => () => undefined,
    onOpenDetails: () => () => undefined,
    onFinishLine: () => () => undefined,
    onShown: (listener) => {
      shownListeners.add(listener)
      return () => shownListeners.delete(listener)
    },
    replyFlush,
  }
  const store = new DurableEditorStore(host)
  await store.connect()
  cleanups.push(async () => {
    store.disconnect()
    await worker.close()
    await rm(directory, { recursive: true })
  })
  const hold = (kind: WorkspaceCommand['type']) => {
    let tellHeld = (): void => undefined
    let release = (): void => undefined
    const held = new Promise<void>((resolve) => (tellHeld = resolve))
    const released = new Promise<void>((resolve) => (release = resolve))
    command.mockImplementationOnce(async (generation, input) => {
      const result = await apply(generation, input)
      if (input.type === kind) {
        tellHeld()
        await released
      }
      return result
    })
    return {
      /** Ends when the worker has answered, and the answer is held back. */
      ready: async (): Promise<void> => held,
      release: (): void => release(),
    }
  }
  return {
    store,
    worker,
    host,
    command,
    commandNow,
    draftNow,
    keepUnsaved,
    known,
    apply,
    hold,
    /** Does a command, and keeps its answer for the moment in which the page stands still for it. */
    answerNow: async (input: WorkspaceCommand): Promise<void> => {
      const result = await worker.call('command', input).then(
        ({ writtenDraft, ...view }): OfflineCommandResult => {
          known.set(writtenDraft.categoryId, writtenDraft)
          // The page hears of it only later, as from main.
          snapshot = {
            phase: 'ready',
            generation: snapshot.generation,
            sync: LOCAL_ONLY_SYNC,
            workspace: view,
          }
          return {
            ok: true,
            generation: snapshot.generation,
            revision: view.revision,
            workspace: view,
            writtenDraft,
          }
        },
        (error: unknown): OfflineCommandResult => ({
          ok: false,
          reason:
            error instanceof WorkspaceWorkerError
              ? error.reason
              : 'storage-failed',
        }),
      )
      commandNow.mockReturnValueOnce(result)
    },
    /** Reads the note of a category as it is on the disk. */
    saved: async (categoryId: string): Promise<string> =>
      (await worker.call('draft', { categoryId })).draft.rows
        .map(({ text }) => text)
        .join('\n'),
    publish,
    replyFlush,
    copyWriting,
    requestFlush: (requestId = randomUUID()): void => {
      for (const listener of flushListeners)
        listener({ requestId, generation: snapshot.generation })
    },
    requestFileFlush: (): void => {
      for (const listener of flushListeners)
        listener({
          requestId: randomUUID(),
          generation: snapshot.generation,
          keepsWriting: true,
          waitsForWord: true,
        })
    },
    requestAgentFlush: (): void => {
      for (const listener of flushListeners)
        listener({
          requestId: randomUUID(),
          generation: snapshot.generation,
          keepsWriting: true,
        })
    },
    shown: (requestId?: string): void => {
      for (const listener of shownListeners) listener(requestId)
    },
  }
}

/** Ends the stores and storage threads of a test, and removes their folders.
 * @example afterEach(closeFixtures)
 */
export async function closeFixtures(): Promise<void> {
  for (const cleanup of cleanups.splice(0)) await cleanup()
}
