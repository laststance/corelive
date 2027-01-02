import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { OfflineEditorAPI } from '@corelive/desktop-contract/offline-editor-api'
import type { CompletionSyncTransport } from '@corelive/desktop-contract/offline-sync'
import { DraftRowSchema } from '@corelive/desktop-contract/offline-workspace'
import {
  DEVICE_ARCHIVE_FILE_NAME,
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  WorkspaceArchiveSchema,
  type OfflineEditorSnapshot,
  type RetiredCompletion,
  type WorkspaceArchive,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js'
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import {
  afterEach,
  beforeAll,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vitest'

import { DurableEditorStore } from '../../renderer/editor/DurableEditorStore'
import { createAppActions } from '../mcp/appActions'
import { startMcpOwner } from '../mcp/bridgeOwner'
import { createEditorDispatcher } from '../mcp/editorActions'
import { mcpSuccess } from '../mcp/result'
import { parseMcpCall } from '../mcp/tools'
import type { WindowManager } from '../WindowManager'

import { AtomicWorkspaceFile } from './AtomicWorkspaceFile'
import {
  createMcpAccountClient,
  type McpAccountClient,
} from './createSyncTransport'
import {
  buildDeviceWorkspace,
  categoryUuid,
  initializeDeviceWorkspace,
} from './deviceWorkspaceFixture'
import { OfflineAccountRegistry } from './OfflineAccountRegistry'
import { OfflineEditorController } from './OfflineEditorController'
import { OfflineEditorIPC } from './OfflineEditorIPC'
import type { WorkspaceWorkerCalls } from './workspace-worker-protocol'
import { WorkspaceWorkerClient } from './WorkspaceWorkerClient'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  clipboard: { writeText: vi.fn() },
  dialog: { showSaveDialog: vi.fn() },
}))

type Options = ConstructorParameters<typeof OfflineEditorController>[0]
const cleanups: (() => void | Promise<void>)[] = []
const serverCategory = {
  id: 1,
  name: 'General',
  color: 'blue',
  isDefault: true,
  parentId: null,
  removed: false,
} as const

/** A synthetic server: counts every call so tests can prove nothing was sent. */
function createTransport(identity: { clerkId: string; email: string | null }) {
  return {
    whoami: vi.fn<CompletionSyncTransport['whoami']>(async () => identity),
    bootstrap: vi.fn<CompletionSyncTransport['bootstrap']>(async () => ({
      accountId: identity.clerkId,
      categories: [serverCategory],
      deletions: [],
    })),
    apply: vi.fn<CompletionSyncTransport['apply']>(async ({ operations }) => ({
      receipts: operations.map((operation) => ({
        operationId: operation.operationId,
        completionId: operation.completionId,
        revision: operation.revision,
        status: 'applied' as const,
        projection: {
          completionId: operation.completionId,
          revision: operation.revision,
          cancelled: operation.kind === 'cancel',
          categoryId: operation.categoryId,
          title: operation.title,
          completedAt: operation.completedAt,
        },
      })),
    })),
    receipts: vi.fn<CompletionSyncTransport['receipts']>(async () => ({
      receipts: [],
    })),
    categoryApply: vi.fn<CompletionSyncTransport['categoryApply']>(
      async () => ({
        receipts: [],
      }),
    ),
    categoryReceipts: vi.fn<CompletionSyncTransport['categoryReceipts']>(
      async () => ({ receipts: [] }),
    ),
    checkpoint: vi.fn<CompletionSyncTransport['checkpoint']>(
      async ({ day, timezone, completionIds }) => ({
        day,
        timezone,
        total: 0,
        fetchedAt: Date.now(),
        identities: Object.fromEntries(completionIds.map((id) => [id, null])),
      }),
    ),
  }
}
type Transport = ReturnType<typeof createTransport>

/** The synchronization endpoints a sign-in alone must never reach. */
function syncCalls(transport: Transport): number {
  return (
    transport.bootstrap.mock.calls.length +
    transport.apply.mock.calls.length +
    transport.receipts.mock.calls.length +
    transport.categoryApply.mock.calls.length +
    transport.categoryReceipts.mock.calls.length +
    transport.checkpoint.mock.calls.length
  )
}

/**
 * Uses the real device files, registry and worker thread with synthetic auth; never launches
 * Electron. `bound` pre-binds the account the way a previous Connect would have.
 * @example const fixture = await createFixture({ bound: 'account-a', attached: true })
 */
async function createFixture(
  input: {
    existing?: boolean
    categoryNames?: string[]
    removedCategories?: number[]
    bound?: string
    attached?: boolean
    signOutPending?: boolean
    transport?: Transport
    identity?: { clerkId: string; email: string | null }
    override?: Partial<Options>
  } = {},
) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-controller-'))
  const registry = new OfflineAccountRegistry(directory)
  const workspaces = join(directory, 'workspaces')
  if (input.existing ?? true) {
    await initializeDeviceWorkspace(workspaces, {
      notes: { 1: 'Writing survives offline startup' },
      categoryNames: input.categoryNames,
      removedCategories: input.removedCategories,
      boundAccountId: input.bound,
      displayEmail: input.bound ? 'bound@example.com' : null,
    })
    await registry.read()
    await registry.update({
      attachedAccountId: input.attached ? (input.bound ?? null) : null,
      signOutPending: input.signOutPending ?? false,
    })
  }
  const workers: WorkspaceWorkerClient[] = []
  const actor = (): WorkspaceWorkerClient => {
    const worker = new WorkspaceWorkerClient({
      directory: workspaces,
      ownerId: DEVICE_OWNER_ID,
      script: new URL('./workspace-worker.ts', import.meta.url),
      execArgv: ['--import', 'tsx'],
    })
    workers.push(worker)
    return worker
  }
  const identity = input.identity ?? {
    clerkId: input.bound ?? 'account-a',
    email: 'me@example.com',
  }
  const transport = input.transport ?? createTransport(identity)
  const broker = {
    acquire: vi.fn<Options['broker']['acquire']>(
      async (expectedAccountId, generation) => ({
        status: 'ready',
        credential: {
          status: 'ready',
          requestId: randomUUID(),
          expectedAccountId,
          generation,
          accountId: identity.clerkId,
          token: 'test-token',
        },
      }),
    ),
    reset: vi.fn(),
    revoke: vi.fn<Options['broker']['revoke']>(async () => 'revoked'),
  }
  const wasDeleted = vi.fn<Options['wasDeleted']>(async () => false)
  const requestFlush = vi.fn<Options['requestFlush']>(async () => true)
  const endLocalSession = vi.fn<Options['endLocalSession']>(async () => ({
    status: 'signed-out',
  }))
  const log = vi.fn<(line: string) => void>()
  const snapshots: OfflineEditorSnapshot[] = []
  const options: Options = {
    directory,
    registry,
    actor,
    workerScript: 'unused-with-actor-factory',
    broker,
    transport: () => transport,
    wasDeleted,
    requestFlush,
    legacyNotes: () => ({}),
    onSnapshot: (snapshot) => snapshots.push(snapshot),
    endLocalSession,
    log,
    settleTimeoutMs: 100,
    ...input.override,
  }
  const controller = new OfflineEditorController(options)
  cleanups.push(async () => {
    requestFlush.mockResolvedValue(true)
    await controller.shutdown()
    // Failed-exit cases intentionally retain actors; only these synthetic workers are terminated.
    await Promise.all(workers.map(async (worker) => worker.close()))
    await rm(directory, { recursive: true })
  })
  return {
    controller,
    options,
    directory,
    workspaces,
    registry,
    broker,
    wasDeleted,
    requestFlush,
    endLocalSession,
    transport,
    log,
    snapshots,
  }
}

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

/** Reads the prompt as an account client would before responding to it.
 * @example const promptId = pendingPromptId(controller)
 */
function pendingPromptId(controller: OfflineEditorController): string {
  const prompt = controller.accountStatus().pendingConnect
  if (!prompt) throw new Error('Expected a pending account connection')
  return prompt.promptId
}

test('a scoped account read revokes all previously retained pages when the broker reports a different account', async () => {
  // Arrange
  const fixture = await createFixture({
    bound: 'account-a',
    attached: true,
    override: {
      mcpClient: (token) => createMcpAccountClient('http://127.0.0.1', token),
    },
  })
  await fixture.controller.initialize()
  const original = fixture.controller.mcpAccountBinding()!
  const callback = vi.fn(async () => 'verified')
  fixture.broker.acquire.mockImplementation(
    async (expectedAccountId, generation) => ({
      status: 'ready',
      credential: {
        status: 'ready',
        requestId: randomUUID(),
        expectedAccountId,
        generation,
        accountId: 'account-b',
        token: 'synthetic',
      },
    }),
  )

  // Act and Assert
  await expect(
    fixture.controller.withMcpAccount(callback),
  ).rejects.toMatchObject({ code: 'account-changed', dispatched: false })
  expect(original.signal.aborted).toBe(true)
  expect(callback).not.toHaveBeenCalled()
})

test('a known refusal and an interrupted account mutation have different redacted write outcomes', async () => {
  // Arrange
  const fixture = await createFixture({
    bound: 'account-a',
    attached: true,
    override: {
      mcpClient: (token) => createMcpAccountClient('http://127.0.0.1', token),
    },
  })
  await fixture.controller.initialize()
  const refused = async () =>
    Promise.reject(
      Object.assign(new Error('private provider detail'), {
        code: 'NOT_FOUND',
      }),
    )
  const interrupted = async () =>
    Promise.reject(new Error('private network detail'))

  // Act and Assert
  await expect(
    fixture.controller.withMcpAccount(refused),
  ).rejects.toMatchObject({
    code: 'record-unavailable',
    message: 'record-unavailable',
    dispatched: true,
    definiteRefusal: true,
  })
  await expect(
    fixture.controller.withMcpAccount(interrupted),
  ).rejects.toMatchObject({
    code: 'account-unavailable',
    message: 'account-unavailable',
    dispatched: true,
    definiteRefusal: false,
  })
})

test('sign-out that is still saving the editor prevents a verified account mutation from being sent', async () => {
  // Arrange
  const mcpClient = vi.fn((token: string) =>
    createMcpAccountClient('http://127.0.0.1', token),
  )
  const fixture = await createFixture({
    bound: 'account-a',
    attached: true,
    override: { mcpClient },
  })
  await fixture.controller.initialize()
  const verifying = deferred()
  const verified = deferred()
  fixture.transport.whoami.mockImplementation(async (signal) => {
    if (signal) {
      verifying.resolve()
      await verified.promise
    }
    return { clerkId: 'account-a', email: 'me@example.com' }
  })
  const saving = deferred()
  const saved = deferred()
  fixture.requestFlush.mockImplementationOnce(async () => {
    saving.resolve()
    await saved.promise
    return true
  })
  const send = vi.fn(async () => 'updated')

  // Act
  const mutation = fixture.controller.withMcpAccount(send)
  await verifying.promise
  const signingOut = fixture.controller.signOut()
  await saving.promise
  verified.resolve()

  // Assert
  try {
    await expect(mutation).rejects.toMatchObject({
      code: 'account-changed',
      dispatched: false,
    })
    expect(mcpClient).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  } finally {
    saved.resolve()
    await signingOut
  }
})

/**
 * Waits for the controller to reach a state. Every step writes real files, which takes longer than
 * Vitest's one-second default while the other validation gates run.
 * @example await waitForState(() => expect(write).toHaveBeenCalledOnce())
 */
async function waitForState(check: () => void): Promise<void> {
  await vi.waitFor(check, { timeout: 5_000 })
}

/** Holds a specific worker boundary until a concurrency test releases it.
 * @example const gate = deferred(); gate.resolve(); await gate.promise
 */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** Reads the device workspace file the way a relaunch would. */
async function readDevice(workspaces: string) {
  return new AtomicWorkspaceFile({
    directory: workspaces,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  }).read()
}

test.each(['after', 'before', 'queued'] as const)(
  'failed writing survives a renderer restart %s the worker response until acknowledged recovery',
  async (ordering) => {
    // Arrange: real controller, worker and disk; only the preload transport is in-process.
    const listeners = new Set<(snapshot: OfflineEditorSnapshot) => void>()
    const { controller, options } = await createFixture({
      override: { onSnapshot: (snapshot) => ipc.publish(snapshot) },
    })
    const reached = deferred()
    const release = deferred()
    const originalActor = options.actor!
    options.actor = () => {
      const worker = originalActor()
      const originalCall = worker.call.bind(worker)
      worker.call = async <K extends keyof WorkspaceWorkerCalls>(
        method: K,
        input: WorkspaceWorkerCalls[K]['input'],
      ): Promise<WorkspaceWorkerCalls[K]['output']> => {
        if (method === 'command') {
          reached.resolve()
          await release.promise
        }
        return originalCall(method, input)
      }
      return worker
    }
    const frame = {
      url: 'corelive-editor://app/index.html',
      origin: 'corelive-editor://app',
    }
    const editor = {
      isDestroyed: () => false,
      webContents: {
        mainFrame: frame,
        getURL: () => frame.url,
        isDestroyed: () => false,
        isLoadingMainFrame: () => false,
        isCrashed: () => false,
        send: (channel: string, snapshot: OfflineEditorSnapshot): void => {
          if (channel === 'offline-editor-changed')
            for (const listener of listeners) listener(snapshot)
        },
      },
    }
    const ipc = new OfflineEditorIPC(
      {
        getLiveEditorWindow: () => editor as unknown as BrowserWindow,
        getSettingsWindow: () => null,
        setLoginWindowObserver: vi.fn(),
      } as unknown as WindowManager,
      controller,
      { signOutDevice: vi.fn(), isOnline: () => true },
    )
    ipc.register()
    const readSnapshot = vi
      .mocked(ipcMain.handle)
      .mock.calls.filter(([name]) => name === 'offline-editor-snapshot')
      .at(-1)?.[1]
    if (!readSnapshot) throw new Error('Missing snapshot handler')
    const event = {
      sender: editor.webContents,
      senderFrame: frame,
    } as unknown as IpcMainInvokeEvent
    await controller.initialize()
    const command = vi.fn<OfflineEditorAPI['command']>(
      async (generation, input) => controller.command(generation, input),
    )
    const host: OfflineEditorAPI = {
      version: 1,
      snapshot: async () =>
        (await readSnapshot(event)) as OfflineEditorSnapshot,
      command,
      commandNow: () => null,
      draft: async (generation, categoryId) =>
        controller.draft(generation, categoryId),
      draftNow: () => null,
      keepUnsaved: async (generation, drafts) =>
        controller.keepUnsaved(generation, drafts),
      retry: async () => undefined,
      details: async (generation, offset, limit) =>
        controller.details(generation, offset, limit),
      undoHistory: async (generation, offset, limit) =>
        controller.undoHistory(generation, offset, limit),
      finishedLine: async (generation, completionId) =>
        controller.finishedLine(generation, completionId),
      recoveryCopies: async (generation, offset, limit) =>
        controller.recoveryCopies(generation, offset, limit),
      year: async (generation, query) => controller.year(generation, query),
      yearDay: async (generation, query) =>
        controller.yearDay(generation, query),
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
      copyWriting: async () => true,
      export: async () => true,
      previewRecovery: async (generation) =>
        controller.previewRecovery(generation),
      recover: async (generation) => controller.recover(generation),
      subscribe: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      onFlush: () => () => undefined,
      onShown: () => () => undefined,
      onFileOpened: () => () => undefined,
      onRevealed: () => () => undefined,
      onOpenYear: () => () => undefined,
      onOpenDetails: () => () => undefined,
      onFinishLine: () => () => undefined,
      replyFlush: async () => true,
    }
    const store = new DurableEditorStore(host)
    const restarted = new DurableEditorStore(host)
    const fresh = new DurableEditorStore(host)
    cleanups.push(async () => {
      store.disconnect()
      restarted.disconnect()
      fresh.disconnect()
    })
    await store.connect()

    // Act: restart immediately after failure, without waiting for a worker refresh.
    const previouslySent = controller.getSnapshot()
    store.edit('x'.repeat(51001))
    const saving = store.flush()
    await reached.promise
    let reconnect: Promise<void> | undefined
    try {
      if (ordering !== 'after') {
        store.disconnect()
        reconnect = restarted.connect()
        await new Promise<void>((resolve) => setImmediate(resolve))
        // A background notification must not expose old writing during the handoff.
        ipc.publish(controller.getSnapshot())
        // Already-sent notifications can arrive after the new snapshot request starts.
        if (ordering === 'queued')
          for (let delivery = 0; delivery < 8; delivery++)
            for (const listener of listeners) listener(previouslySent)
        expect(restarted.getSnapshot().main.phase).toBe('opening')
        restarted.edit('This edit must wait for the accepted writing')
        expect(restarted.getSnapshot().text).toBe('')
        await expect(ipc.flush(0)).resolves.toBe(false)
      }
    } finally {
      release.resolve()
      await saving
      await reconnect
    }
    await expect(saving).resolves.toBe(false)
    if (ordering === 'after') {
      expect(store.getSnapshot().save).toBe('failed')
      store.disconnect()
      await restarted.connect()
    }

    // Assert: the replacement renderer receives the exact writing and its failed state.
    expect(restarted.getSnapshot()).toMatchObject({
      text: 'x'.repeat(51001),
      save: 'failed',
    })

    // Act: only the user's acknowledged recovery clears the main rescue copy.
    restarted.edit('Writing survives offline startup')
    await expect(restarted.retry()).resolves.toBe(true)
    restarted.disconnect()
    await fresh.connect()

    // Assert: a baseline ACK also removes the retained failed text in main.
    expect(command).toHaveBeenCalledTimes(2)
    expect(controller.getSnapshot()).not.toHaveProperty('unsavedDrafts')
    expect(fresh.getSnapshot()).toMatchObject({
      text: 'Writing survives offline startup',
      save: 'saved',
      error: null,
    })
  },
)

test.each(['crashed', 'loading', 'destroyed', 'contents-destroyed', 'missing'])(
  'a %s renderer cannot allow normal exit to discard main-retained writing',
  async (state) => {
    // Arrange: capacity rejection keeps a real failed-save rescue in main.
    const { controller, requestFlush } = await createFixture()
    await controller.initialize()
    const snapshot = controller.getSnapshot()
    if (snapshot.phase !== 'ready') throw new Error('Missing prepared account')
    const editor = {
      isDestroyed: () => state === 'destroyed',
      webContents: {
        isDestroyed: () => state === 'contents-destroyed',
        isLoadingMainFrame: () => state === 'loading',
        isCrashed: () => state === 'crashed',
        send: vi.fn(),
      },
    }
    const ipc = new OfflineEditorIPC(
      {
        getLiveEditorWindow: () =>
          state === 'missing' ? null : (editor as unknown as BrowserWindow),
        setLoginWindowObserver: vi.fn(),
      } as unknown as WindowManager,
      controller,
      { signOutDevice: vi.fn(), isOnline: () => true },
    )
    requestFlush.mockImplementation(async (generation) => ipc.flush(generation))
    const save = {
      type: 'save' as const,
      commandId: randomUUID(),
      categoryId: categoryUuid(1),
      baseRevision: snapshot.workspace.draft.revision,
      rows: [{ id: randomUUID(), text: 'x'.repeat(51001) }],
    }
    await expect(controller.command(0, save)).resolves.toMatchObject({
      ok: false,
      reason: 'invalid-row',
    })

    // Act / Assert: no unreachable renderer challenge and no destructive exit.
    await expect(ipc.flush(0)).resolves.toBe(false)
    await expect(controller.shutdown()).resolves.toBe(false)
    expect(editor.webContents.send).not.toHaveBeenCalled()
    controller.retrySync()
    await waitForState(() =>
      expect(controller.getSnapshot()).toMatchObject({ unsavedDrafts: [save] }),
    )

    // A successful recovery ACK removes the rescue and permits a later exit.
    await expect(
      controller.command(0, {
        ...save,
        commandId: randomUUID(),
        rows: [{ id: randomUUID(), text: 'Recovered writing' }],
      }),
    ).resolves.toMatchObject({ ok: true })
    await expect(controller.shutdown()).resolves.toBe(true)
  },
)

// Value: protects=refused writing of several notes until it is saved; fails_when=a second refusal or a save in another note throws the first one away; no_claim=how the page shows it, see DurableEditorStore.choice.test.ts.
test('main keeps what could not be saved for each note, until that note or a whole exit is saved', async () => {
  // Arrange
  const { controller, requestFlush } = await createFixture({
    categoryNames: ['Work', 'Personal'],
  })
  await controller.initialize()
  const refused = (category: number) => ({
    type: 'save' as const,
    commandId: randomUUID(),
    categoryId: categoryUuid(category),
    baseRevision: 0,
    rows: [{ id: randomUUID(), text: 'x'.repeat(51001) }],
  })
  const first = refused(1)
  const second = refused(2)

  // Act
  await controller.command(0, first)
  await controller.command(0, second)

  // Assert
  expect(controller.getSnapshot()).toMatchObject({
    unsavedDrafts: [first, second],
  })

  // Act: the second note is saved
  await controller.command(0, {
    ...second,
    commandId: randomUUID(),
    rows: [{ id: randomUUID(), text: 'Short' }],
  })

  // Assert: the first one still holds back an exit without a page
  expect(controller.getSnapshot()).toMatchObject({ unsavedDrafts: [first] })
  expect(controller.canLeaveWithoutRenderer(0)).toBe(false)

  // Act / Assert: a page that has saved everything, perhaps under another category, ends it
  requestFlush.mockResolvedValue(true)
  await expect(controller.shutdown()).resolves.toBe(true)
})

// Value: protects=the letters of a page that dies, and nothing that is saved by then; fails_when=main shows the next page an older save beside or instead of what the page has told it last, or holds back an exit for saved letters; no_claim=when the page tells it, see DurableEditorStore.choice.test.ts.
test('the last list of the page is what main keeps, and an empty one lets CoreLive quit without a page', async () => {
  // Arrange: a refused save, whose category has gone into another one since
  const { controller } = await createFixture({
    categoryNames: ['Work', 'Personal'],
  })
  await controller.initialize()
  const draft = (category: number, text: string) => ({
    type: 'save' as const,
    commandId: randomUUID(),
    categoryId: categoryUuid(category),
    baseRevision: 0,
    rows: [{ id: randomUUID(), text }],
  })
  await controller.command(0, draft(1, 'x'.repeat(51001)))
  // The note of a merged category can still be one of its own there, beside the one that took over.
  const listed = [
    { ...draft(2, 'Tea'), removedIds: [randomUUID()] },
    draft(2, 'Milk'),
  ]

  // Act / Assert
  controller.keepUnsaved(0, listed)
  expect(controller.getSnapshot()).toMatchObject({ unsavedDrafts: listed })
  expect(controller.canLeaveWithoutRenderer(0)).toBe(false)

  // Act / Assert: a page of another session says nothing about this one
  controller.keepUnsaved(1, [])
  expect(controller.getSnapshot()).toMatchObject({ unsavedDrafts: listed })

  // Act / Assert
  controller.keepUnsaved(0, [])
  expect(controller.getSnapshot()).not.toHaveProperty('unsavedDrafts')
  expect(controller.canLeaveWithoutRenderer(0)).toBe(true)
})

test('normal exit waits for a main-process writing command even when the renderer is unavailable', async () => {
  // Arrange
  const { controller, options } = await createFixture()
  const reached = deferred()
  const release = deferred()
  const originalActor = options.actor!
  options.actor = () => {
    const worker = originalActor()
    const originalCall = worker.call.bind(worker)
    worker.call = async <K extends keyof WorkspaceWorkerCalls>(
      method: K,
      input: WorkspaceWorkerCalls[K]['input'],
    ): Promise<WorkspaceWorkerCalls[K]['output']> => {
      if (method === 'command') {
        reached.resolve()
        await release.promise
      }
      return originalCall(method, input)
    }
    return worker
  }
  await controller.initialize()
  const snapshot = controller.getSnapshot()
  if (snapshot.phase !== 'ready') throw new Error('Missing prepared account')
  const save = controller.command(0, {
    type: 'save',
    commandId: randomUUID(),
    categoryId: categoryUuid(1),
    baseRevision: snapshot.workspace.draft.revision,
    rows: [{ id: randomUUID(), text: 'In-flight writing survives' }],
  })
  await reached.promise

  // Act / Assert: a true renderer no-op cannot bypass an unresolved main command.
  try {
    await expect(controller.shutdown()).resolves.toBe(false)
  } finally {
    release.resolve()
    await save
  }
  await expect(save).resolves.toMatchObject({ ok: true })
  await expect(controller.draft(0, categoryUuid(1))).resolves.toMatchObject({
    draft: { rows: [{ text: 'In-flight writing survives' }] },
  })
  await expect(controller.shutdown()).resolves.toBe(true)
})

/** Completes the first draft row so one unsent operation exists in the outbox. */
async function completeOneLine(
  controller: OfflineEditorController,
): Promise<void> {
  const snapshot = controller.getSnapshot()
  if (snapshot.phase !== 'ready') throw new Error('Editor is not ready')
  const result = await controller.command(snapshot.generation, {
    type: 'complete',
    commandId: randomUUID(),
    categoryId: categoryUuid(1),
    baseRevision: snapshot.workspace.draft.revision,
    rowId: snapshot.workspace.draft.rows[0]!.id,
    completionId: randomUUID(),
    completedAt: Date.now(),
    timezone: 'UTC',
  })
  if (!result.ok) throw new Error('Could not complete the line')
}

test('the very first launch opens a local General category with no account, no sign-in prompt and no request', async () => {
  // Arrange
  const fixture = await createFixture({ existing: false })

  // Act
  await fixture.controller.initialize()

  // Assert
  const snapshot = fixture.controller.getSnapshot()
  if (snapshot.phase !== 'ready') throw new Error('Expected a ready editor')
  expect(
    snapshot.workspace.categories.map((category) => category.name),
  ).toEqual(['General'])
  expect(snapshot.sync).toEqual({
    state: 'local-only',
    waitingCount: 0,
    lastSyncedAt: null,
    boundEmail: null,
  })
  expect(fixture.broker.acquire).not.toHaveBeenCalled()
  expect(syncCalls(fixture.transport)).toBe(0)
})

test('a Mac with writing opens it from disk without waiting for authentication', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.broker.acquire.mockImplementation(
    async () => new Promise(() => undefined),
  )

  // Act
  await fixture.controller.initialize()

  // Assert
  expect(fixture.controller.getSnapshot()).toMatchObject({
    phase: 'ready',
    generation: 0,
    workspace: {
      preferences: { theme: 'system' },
      draft: { rows: [{ text: 'Writing survives offline startup' }] },
    },
  })
  expect(fixture.broker.acquire).not.toHaveBeenCalled()
})

test('a copied workspace and registry open on another Mac with every draft and completion', async () => {
  // Arrange: a source Mac with three drafts and one unsent completion
  const source = await createFixture({ existing: false })
  const seeded = buildDeviceWorkspace({
    categoryCount: 3,
    notes: { 1: 'First draft', 2: 'Second draft', 3: 'Third draft' },
  })
  const completionId = randomUUID()
  const operationId = randomUUID()
  seeded.completions[completionId] = {
    id: completionId,
    categoryId: categoryUuid(1),
    originalCategoryId: categoryUuid(1),
    title: 'Carried across Macs',
    rawText: 'Carried across Macs',
    lineId: randomUUID(),
    lineIndex: 0,
    completedAt: 1_800_000_000_000,
    originalCompletedAt: 1_800_000_000_000,
    timezone: 'Asia/Tokyo',
    revision: 1,
    undoUntil: 0,
    cancelled: false,
    restored: false,
    remote: null,
    clearAfter: null,
    cleared: false,
  }
  seeded.outbox[operationId] = {
    state: 'queued',
    operation: {
      operationId,
      completionId,
      deviceId: seeded.deviceId,
      revision: 1,
      expectedRemoteRevision: 0,
      kind: 'create',
      categoryId: categoryUuid(1),
      title: 'Carried across Macs',
      completedAt: 1_800_000_000_000,
      originalCompletedAt: 1_800_000_000_000,
      timezone: 'Asia/Tokyo',
    },
  }
  await new AtomicWorkspaceFile({
    directory: source.workspaces,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  }).initialize(seeded)
  await source.registry.read()
  const target = await createFixture({ existing: false })

  // Act: copy userData/offline the way Time Machine or Migration Assistant would
  await cp(source.directory, target.directory, { recursive: true })
  await target.controller.initialize()

  // Assert
  const snapshot = target.controller.getSnapshot()
  if (snapshot.phase !== 'ready') throw new Error('Expected a ready editor')
  const drafts = await Promise.all(
    [1, 2, 3].map(async (index) =>
      target.controller.draft(snapshot.generation, categoryUuid(index)),
    ),
  )
  expect(drafts.map((record) => record.draft.rows[0]?.text)).toEqual([
    'First draft',
    'Second draft',
    'Third draft',
  ])
  expect(
    (await target.controller.details(snapshot.generation, 0, 10)).records.map(
      (record) => record.completion.title,
    ),
  ).toEqual(['Carried across Macs'])
})

// Value: protects=a person whose notes could not be read for a moment, for example before a disk was ready;
// fails_when=Retry on the recovery screen does nothing, or replaces the files; no_claim=damage that stays, which the
// test below covers.
test('Retry on the recovery screen opens the notes again as soon as their file can be read', async () => {
  // Arrange
  const fixture = await createFixture()
  const file = new AtomicWorkspaceFile({
    directory: fixture.workspaces,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  })
  const [good, goodCopy] = await Promise.all([
    readFile(file.path, 'utf8'),
    readFile(file.recoveryPath, 'utf8').catch(() => null),
  ])
  await writeFile(file.path, 'broken snapshot', 'utf8')
  await writeFile(file.recoveryPath, 'broken recovery', 'utf8')
  await fixture.controller.initialize()
  expect(fixture.controller.getSnapshot().phase).toBe('recovery')

  // Act: a press while the file is still broken changes nothing
  fixture.controller.retrySync()
  await vi.waitFor(() =>
    expect(fixture.controller.getSnapshot().sequence).toBeGreaterThan(1),
  )
  expect(fixture.controller.getSnapshot().phase).toBe('recovery')
  expect(await readFile(file.path, 'utf8')).toBe('broken snapshot')

  // Act: the file is back, and a person presses twice
  await writeFile(file.path, good, 'utf8')
  if (goodCopy !== null) await writeFile(file.recoveryPath, goodCopy, 'utf8')
  fixture.controller.retrySync()
  fixture.controller.retrySync()

  // Assert
  await vi.waitFor(() =>
    expect(fixture.controller.getSnapshot().phase).toBe('ready'),
  )
  const snapshot = fixture.controller.getSnapshot()
  if (snapshot.phase !== 'ready') throw new Error('Expected a ready editor')
  const note = await fixture.controller.draft(
    snapshot.generation,
    categoryUuid(1),
  )
  expect(note.draft.rows[0]?.text).toBe('Writing survives offline startup')
  expect(await readFile(file.path, 'utf8')).toBe(good)
})

// Value: protects=the file of the notes while CoreLive quits; fails_when=a Retry that is still running, or a new one,
// starts another writer after CoreLive closed the last one; no_claim=nothing about a quit that is refused.
test('a Retry just before CoreLive quits starts no writer after the last one is closed', async () => {
  // Arrange
  const actors = vi.fn<() => void>()
  const fixture = await createFixture()
  const makeActor = fixture.options.actor!
  fixture.options.actor = () => {
    actors()
    return makeActor()
  }
  const file = new AtomicWorkspaceFile({
    directory: fixture.workspaces,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  })
  await writeFile(file.path, 'broken snapshot', 'utf8')
  await writeFile(file.recoveryPath, 'broken recovery', 'utf8')
  await fixture.controller.initialize()
  expect(fixture.controller.getSnapshot().phase).toBe('recovery')

  // Act
  fixture.controller.retrySync()
  const closing = fixture.controller.shutdown()
  fixture.controller.retrySync()
  expect(await closing).toBe(true)
  fixture.controller.retrySync()
  await new Promise((resolve) => setTimeout(resolve, 300))

  // Assert
  expect(actors).toHaveBeenCalledTimes(1)
})

test('a corrupt device workspace and recovery copy open recovery and are never replaced by a fresh workspace', async () => {
  // Arrange
  const fixture = await createFixture()
  const file = new AtomicWorkspaceFile({
    directory: fixture.workspaces,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  })
  await writeFile(file.path, 'broken snapshot', 'utf8')
  await writeFile(file.recoveryPath, 'broken recovery', 'utf8')

  // Act
  await fixture.controller.initialize()

  // Assert
  expect(fixture.controller.getSnapshot()).toMatchObject({
    phase: 'recovery',
    canRecover: false,
  })
  expect(await readFile(file.path, 'utf8')).toBe('broken snapshot')
  expect(await readFile(file.recoveryPath, 'utf8')).toBe('broken recovery')
})

test('signing in on a Mac that never attached waits for Connect and sends nothing to the sync endpoints', async () => {
  // Arrange
  const fixture = await createFixture()
  await fixture.controller.initialize()

  // Act
  await fixture.controller.authenticated('account-a')

  // Assert
  expect(syncCalls(fixture.transport)).toBe(0)
  expect(fixture.transport.whoami).toHaveBeenCalledOnce()
  expect(fixture.controller.accountStatus()).toMatchObject({
    state: 'never-attached',
    pendingConnect: { displayEmail: 'me@example.com' },
  })
  expect((await fixture.registry.read()).attachedAccountId).toBeNull()
})

test('the pending Connect prompt survives a relaunch', async () => {
  // Arrange
  const first = await createFixture()
  await first.controller.initialize()
  await first.controller.authenticated('account-a')
  const oldPrompt = pendingPromptId(first.controller)
  await first.controller.shutdown()
  const relaunched = new OfflineEditorController({
    ...first.options,
    registry: new OfflineAccountRegistry(first.directory),
  })

  // Act
  await relaunched.initialize()

  // Assert
  expect(relaunched.accountStatus().pendingConnect).toMatchObject({
    displayEmail: 'me@example.com',
  })
  expect(pendingPromptId(relaunched)).not.toBe(oldPrompt)
  await relaunched.shutdown()
})

test('a payload account that differs from the verified identity is ignored and logged', async () => {
  // Arrange
  const fixture = await createFixture({
    identity: { clerkId: 'account-b', email: 'b@example.com' },
  })
  await fixture.controller.initialize()

  // Act
  await fixture.controller.authenticated('account-a')

  // Assert
  expect(fixture.log).toHaveBeenCalledWith('AUTH_IDENTITY_MISMATCH')
  expect(fixture.controller.accountStatus().pendingConnect).toBeNull()
  expect(syncCalls(fixture.transport)).toBe(0)
})

// Value: protects=true words about the connection; fails_when=one line that CoreLive Dashboard refused makes a connected Mac say that it is offline; no_claim=the words themselves, which NativeEditor.regression-1 has.
test('a line that waits for a decision does not make a connected Mac offline', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.transport.apply.mockImplementation(async ({ operations }) => ({
    receipts: operations.map(({ operationId, completionId, revision }) => ({
      operationId,
      completionId,
      revision,
      status: 'rejected' as const,
      projection: null,
      reason: 'category-removed' as const,
    })),
  }))
  await fixture.controller.initialize()
  await completeOneLine(fixture.controller)
  await fixture.controller.authenticated('account-a')

  // Act
  await fixture.controller.connect(pendingPromptId(fixture.controller))

  // Assert
  await waitForState(() =>
    expect(fixture.controller.getSnapshot()).toMatchObject({
      workspace: { blockedCount: 1 },
      sync: { state: 'synced', waitingCount: 1 },
    }),
  )
})

test('connecting a Mac with no pending keeps shows no first-upload notice', async () => {
  // Arrange
  const fixture = await createFixture()
  await fixture.controller.initialize()
  await fixture.controller.authenticated('account-a')

  // Act
  await fixture.controller.connect(pendingPromptId(fixture.controller))

  // Assert
  expect(fixture.controller.accountStatus().firstUpload).toBeNull()
  await waitForState(() =>
    expect(fixture.controller.getSnapshot()).toMatchObject({
      sync: { state: 'synced', waitingCount: 0 },
    }),
  )
  expect(fixture.controller.accountStatus().firstUpload).toBeNull()
})

test('Connect this Mac binds the account, uploads and reports the Mac as synced', async () => {
  // Arrange
  const fixture = await createFixture()
  await fixture.controller.initialize()
  await completeOneLine(fixture.controller)
  await fixture.controller.authenticated('account-a')

  // Act
  const accepted = await fixture.controller.connect(
    pendingPromptId(fixture.controller),
  )

  // Assert
  expect(accepted).toBe(true)
  await waitForState(() =>
    expect(fixture.controller.getSnapshot()).toMatchObject({
      sync: { state: 'synced', waitingCount: 0, boundEmail: 'me@example.com' },
    }),
  )
  expect(fixture.transport.apply).toHaveBeenCalledOnce()
  expect(fixture.controller.accountStatus()).toMatchObject({
    firstUpload: { state: 'done', count: 1 },
    state: 'attached',
    boundEmail: 'me@example.com',
    pendingConnect: null,
  })
  expect((await readDevice(fixture.workspaces)).binding?.accountId).toBe(
    'account-a',
  )
})

test('Not now ends the session locally and keeps the Mac unbound', async () => {
  // Arrange
  const fixture = await createFixture()
  await fixture.controller.initialize()
  await fixture.controller.authenticated('account-a')

  // Act
  const result = await fixture.controller.notNow(
    pendingPromptId(fixture.controller),
  )

  // Assert
  expect(result).toEqual({ status: 'signed-out' })
  expect(fixture.endLocalSession).toHaveBeenCalledOnce()
  expect(fixture.controller.accountStatus()).toMatchObject({
    state: 'never-attached',
    pendingConnect: null,
  })
  expect((await readDevice(fixture.workspaces)).binding).toBeNull()
  expect(syncCalls(fixture.transport)).toBe(0)
})

test('a decline queued while Connect is saving keeps the accepted account attached', async () => {
  // Arrange
  const fixture = await createFixture()
  await fixture.controller.initialize()
  await fixture.controller.authenticated('account-a')
  const promptId = pendingPromptId(fixture.controller)
  const saving = deferred()
  const saved = deferred()
  const update = fixture.registry.update.bind(fixture.registry)
  vi.spyOn(fixture.registry, 'update').mockImplementationOnce(async (patch) => {
    saving.resolve()
    await saved.promise
    return update(patch)
  })
  const connecting = fixture.controller.connect(promptId)
  await saving.promise

  // Act
  const refused = expect(
    fixture.controller.notNow(promptId),
  ).rejects.toMatchObject({ reason: 'connection-not-pending' })
  saved.resolve()

  // Assert
  await expect(connecting).resolves.toBe(true)
  await refused
  expect(fixture.controller.accountStatus().state).toBe('attached')
  expect(fixture.controller.accountStatus().pendingConnect).toBeNull()
  expect(fixture.endLocalSession).not.toHaveBeenCalled()
})

test('a receipt lookup queued before Connect is refused when the workspace becomes attached', async () => {
  // Arrange
  const fixture = await createFixture()
  const { controller, directory } = fixture
  const { actionsFor } = deviceMcpFixture(directory)
  const actions = await actionsFor(controller)
  const { generation } = controller.getSnapshot()
  const operationId = '00000000-0000-4000-8000-000000000230'
  await controller.appendMcpTask(generation, {
    operationId,
    title: 'Written on this Mac',
  })
  const savedReceipt = await actions.call(
    'client',
    'get_task_addition_result',
    {
      operationId,
    },
  )
  expect(savedReceipt.structuredContent).toMatchObject({
    status: 'saved',
    title: 'Written on this Mac',
  })
  await controller.authenticated('account-a')
  const saving = deferred()
  const saved = deferred()
  const update = fixture.registry.update.bind(fixture.registry)
  vi.spyOn(fixture.registry, 'update').mockImplementationOnce(async (patch) => {
    saving.resolve()
    await saved.promise
    return update(patch)
  })
  const connecting = controller.connect(pendingPromptId(controller))
  await saving.promise
  const reading = vi.spyOn(controller, 'findMcpTask')

  // Act
  const lookup = actions.call('client', 'get_task_addition_result', {
    operationId,
  })
  try {
    await waitForState(() => expect(reading).toHaveBeenCalledOnce())
  } finally {
    saved.resolve()
  }

  // Assert
  expect(await lookup).toMatchObject({
    isError: true,
    structuredContent: { code: 'account-changed', effect: 'none' },
  })
  await expect(connecting).resolves.toBe(true)
  expect(controller.getSnapshot().generation).toBe(generation)
})

test('a receipt already being read is withheld when its account session expires', async () => {
  // Arrange
  const { controller } = await createFixture({
    bound: 'account-a',
    attached: true,
  })
  await controller.initialize()
  const { generation } = controller.getSnapshot()
  const operationId = '00000000-0000-4000-8000-000000000231'
  await controller.appendMcpTask(generation, {
    operationId,
    title: 'Saved while attached',
  })
  const reading = deferred()
  const read = deferred()
  const call = WorkspaceWorkerClient.prototype.call
  const worker = vi
    .spyOn(WorkspaceWorkerClient.prototype, 'call')
    .mockImplementation(async function (
      this: WorkspaceWorkerClient,
      type,
      input,
    ) {
      const result = await call.call(this, type, input)
      if (type === 'findTaskAddition') {
        reading.resolve()
        await read.promise
      }
      return result
    })
  onTestFinished(() => worker.mockRestore())

  // Act
  const lookup = controller.findMcpTask(generation, operationId)
  await reading.promise
  controller.sessionUnavailable()
  read.resolve()

  // Assert
  await expect(lookup).rejects.toMatchObject({ reason: 'account-changed' })
  expect(controller.getSnapshot().generation).toBe(generation)
})

test('a committed addition reports an unknown result when its account expires before the reply', async () => {
  // Arrange
  const { controller, directory, workspaces } = await createFixture({
    bound: 'account-a',
    attached: true,
  })
  const { actionsFor } = deviceMcpFixture(directory)
  const actions = await actionsFor(controller)
  const operationId = '00000000-0000-4000-8000-000000000233'
  const committed = deferred()
  const reply = deferred()
  const call = WorkspaceWorkerClient.prototype.call
  const appended = vi.fn()
  const worker = vi
    .spyOn(WorkspaceWorkerClient.prototype, 'call')
    .mockImplementation(async function (
      this: WorkspaceWorkerClient,
      type,
      input,
    ) {
      const result = await call.call(this, type, input)
      if (type === 'appendTask') {
        appended()
        committed.resolve()
        await reply.promise
      }
      return result
    })
  onTestFinished(() => worker.mockRestore())

  // Act
  const addition = actions.call('client', 'append_unfinished_task', {
    operationId,
    title: 'Keep the original row',
  })
  await committed.promise
  controller.sessionUnavailable()
  reply.resolve()
  const result = await addition
  const receipt = await actions.call('client', 'get_task_addition_result', {
    operationId,
  })

  // Assert
  expect(result).toMatchObject({
    isError: true,
    structuredContent: {
      code: 'result-unknown',
      effect: 'unknown',
      operationId: '00000000-0000-4000-8000-000000000233',
      nextAction: expect.stringContaining('get_task_addition_result'),
    },
  })
  expect(receipt).toMatchObject({
    isError: false,
    structuredContent: {
      status: 'saved',
      operationId: '00000000-0000-4000-8000-000000000233',
      title: 'Keep the original row',
    },
  })
  expect(appended).toHaveBeenCalledOnce()
  const saved = await readDevice(workspaces)
  expect(saved.drafts[categoryUuid(1)]?.rows.map((row) => row.text)).toEqual([
    'Writing survives offline startup',
    '- [ ] Keep the original row',
  ])
})

test('a restored prompt cannot end another account while its sign-in is being verified', async () => {
  // Arrange
  const identity = { clerkId: 'account-b', email: 'b@example.com' }
  const fixture = await createFixture({ identity })
  const { controller } = fixture
  await fixture.registry.update({
    pendingConnect: { accountId: 'account-a', displayEmail: 'a@example.com' },
  })
  await controller.initialize()
  const oldPrompt = pendingPromptId(controller)
  const verifying = deferred()
  const verified = deferred()
  fixture.transport.whoami.mockImplementationOnce(async () => {
    verifying.resolve()
    await verified.promise
    return identity
  })
  const signingIn = controller.authenticated('account-b')
  await verifying.promise

  // Act and assert
  try {
    await expect(controller.notNow(oldPrompt)).rejects.toMatchObject({
      reason: 'connection-not-pending',
    })
    await expect(controller.connect(oldPrompt)).resolves.toBe(false)
    expect(fixture.requestFlush).not.toHaveBeenCalled()
    expect(fixture.endLocalSession).not.toHaveBeenCalled()
  } finally {
    verified.resolve()
    await signingIn
  }
  expect(controller.accountStatus()).toMatchObject({
    state: 'never-attached',
    pendingConnect: { displayEmail: 'b@example.com' },
  })
})

test('a decline stops before clearing the session when another account signs in during its editor flush', async () => {
  // Arrange
  const fixture = await createFixture({
    identity: { clerkId: 'account-b', email: 'b@example.com' },
  })
  const { controller } = fixture
  await fixture.registry.update({
    pendingConnect: { accountId: 'account-a', displayEmail: 'a@example.com' },
  })
  await controller.initialize()
  const oldPrompt = pendingPromptId(controller)
  const saving = deferred()
  const saved = deferred()
  fixture.requestFlush.mockImplementationOnce(async () => {
    saving.resolve()
    await saved.promise
    return true
  })
  const declining = controller.notNow(oldPrompt)
  await saving.promise

  // Act
  const signingIn = controller.authenticated('account-b')
  saved.resolve()

  // Assert
  try {
    await expect(declining).rejects.toMatchObject({
      reason: 'connection-not-pending',
    })
  } finally {
    await signingIn
  }
  expect(fixture.endLocalSession).not.toHaveBeenCalled()
  expect(controller.accountStatus().pendingConnect).toMatchObject({
    displayEmail: 'b@example.com',
  })
})

test.each([
  { previous: 'a stale prompt rejection', replaced: true, flushes: 2 },
  { previous: 'a successful decline', replaced: false, flushes: 1 },
])(
  'explicit sign-out completes with one session teardown after $previous',
  async ({ replaced, flushes }) => {
    // Arrange
    const fixture = await createFixture({
      identity: replaced
        ? { clerkId: 'account-b', email: 'b@example.com' }
        : { clerkId: 'account-a', email: 'a@example.com' },
    })
    const { controller } = fixture
    await fixture.registry.update({
      pendingConnect: { accountId: 'account-a', displayEmail: 'a@example.com' },
    })
    await controller.initialize()
    const saving = deferred()
    const saved = deferred()
    fixture.requestFlush.mockImplementationOnce(async () => {
      saving.resolve()
      await saved.promise
      return true
    })
    const declining = controller.notNow(pendingPromptId(controller))
    await saving.promise

    // Act
    const settled = Promise.allSettled([
      declining,
      controller.signOut(),
      controller.signOut(),
    ])
    const signingIn = replaced
      ? controller.authenticated('account-b')
      : Promise.resolve()
    saved.resolve()
    const [prompt, ...signOuts] = await settled
    await signingIn

    // Assert
    if (replaced)
      expect(prompt).toMatchObject({
        status: 'rejected',
        reason: { reason: 'connection-not-pending' },
      })
    else
      expect(prompt).toEqual({
        status: 'fulfilled',
        value: { status: 'signed-out' },
      })
    expect(signOuts).toEqual([
      { status: 'fulfilled', value: { status: 'signed-out' } },
      { status: 'fulfilled', value: { status: 'signed-out' } },
    ])
    expect(fixture.requestFlush).toHaveBeenCalledTimes(flushes)
    expect(fixture.endLocalSession).toHaveBeenCalledOnce()
    expect(controller.accountStatus().pendingConnect).toBeNull()
  },
)

test('account actions require the displayed prompt and cannot act on a replacement account', async () => {
  // Arrange
  const identity = { clerkId: 'account-a', email: 'me@example.com' }
  const transport = createTransport(identity)
  transport.whoami.mockImplementation(async () => ({ ...identity }))
  const fixture = await createFixture({ identity, transport })
  const { actionsFor } = deviceMcpFixture(fixture.directory)
  const actions = await actionsFor(fixture.controller)
  await fixture.controller.authenticated('account-a')
  const oldPromptId = pendingPromptId(fixture.controller)
  const first = await actions.call('client-a', 'read_account_status', {})
  expect(first.structuredContent).toMatchObject({
    pendingConnect: { displayEmail: 'me@example.com', promptId: oldPromptId },
  })
  identity.clerkId = 'account-b'
  identity.email = 'b@example.com'
  await fixture.controller.authenticated('account-b')
  const currentPromptId = pendingPromptId(fixture.controller)

  // Act and Assert
  for (const action of ['connect_account', 'defer_account_connection']) {
    const missing = await actions.call('client-a', action, {})
    expect(missing.structuredContent).toMatchObject({
      code: 'invalid-input',
      effect: 'none',
      nextAction: expect.stringContaining('read_account_status'),
    })
    const stale = await actions.call('client-a', action, {
      promptId: oldPromptId,
    })
    expect(stale.structuredContent).toMatchObject({
      code: 'connection-not-pending',
      effect: 'none',
      nextAction: expect.stringContaining('read_account_status'),
    })
  }
  const current = await actions.call('client-b', 'read_account_status', {})
  expect(current.structuredContent).toMatchObject({
    state: 'never-attached',
    pendingConnect: {
      displayEmail: 'b@example.com',
      promptId: currentPromptId,
    },
  })
  expect(fixture.endLocalSession).not.toHaveBeenCalled()
  expect(syncCalls(transport)).toBe(0)
  const declined = await actions.call('client-b', 'defer_account_connection', {
    promptId: currentPromptId,
  })
  expect(declined.structuredContent).toMatchObject({ status: 'signed-out' })
  expect(fixture.endLocalSession).toHaveBeenCalledOnce()
})

test('a different account signed in over the bound one stays detached, sends nothing and keeps editing', async () => {
  // Arrange
  const fixture = await createFixture({
    bound: 'account-a',
    identity: { clerkId: 'account-b', email: 'b@example.com' },
  })
  await fixture.controller.initialize()

  // Act
  await fixture.controller.authenticated('account-b')

  // Assert
  expect(syncCalls(fixture.transport)).toBe(0)
  expect(fixture.controller.accountStatus()).toMatchObject({
    state: 'other-account',
    boundEmail: 'bound@example.com',
    signedInEmail: 'b@example.com',
  })
  await expect(completeOneLine(fixture.controller)).resolves.toBeUndefined()
})

describe('a Mac whose account was deleted', () => {
  const openArchive = (directory: string) =>
    new AtomicWorkspaceFile({
      directory,
      ownerId: DEVICE_OWNER_ID,
      fileName: DEVICE_ARCHIVE_FILE_NAME,
      parse: WorkspaceArchiveSchema.parse,
    })

  /** A line of ten days ago that the deleted account had confirmed. */
  const oldLine = (title: string): RetiredCompletion => {
    const completedAt = Date.now() - 10 * 86_400_000
    return {
      completedAt,
      originalCompletedAt: completedAt,
      originalCategoryId: categoryUuid(1),
      timezone: 'UTC',
      cancelled: false,
      revision: 1,
      remoteRevision: 1,
      title,
      rawText: title,
    }
  }

  const archiveOf = (
    retiredCompletions: WorkspaceArchive['retiredCompletions'],
  ): WorkspaceArchive => ({
    version: 1,
    ownerId: DEVICE_OWNER_ID,
    completions: {},
    retiredCompletions,
  })

  /** A Mac of the deleted `account-a`, on which `account-b` can sign in. */
  const createOrphan = async (attached = false) => {
    const fixture = await createFixture({
      bound: 'account-a',
      attached,
      identity: { clerkId: 'account-b', email: 'b@example.com' },
    })
    fixture.wasDeleted.mockImplementation(async (id) => id === 'account-a')
    return fixture
  }

  // Value: protects=the one true sentence about a deleted account; fails_when=the Mac goes on saying "Offline" or "sign in again", loses its notes, or goes on asking; no_claim=the server's answer, which its own tests cover.
  test.each([
    [
      'gives out no sign-in any more',
      (fixture: Awaited<ReturnType<typeof createFixture>>) =>
        fixture.broker.acquire.mockResolvedValue({ status: 'signed-out' }),
    ],
    [
      'looks like a lost connection',
      (fixture: Awaited<ReturnType<typeof createFixture>>) =>
        fixture.broker.acquire.mockResolvedValue({ status: 'unavailable' }),
    ],
    [
      'refuses the last valid sign-in',
      (fixture: Awaited<ReturnType<typeof createFixture>>) =>
        fixture.transport.bootstrap.mockRejectedValue(
          Object.assign(new Error('deleted'), { code: 'UNAUTHORIZED' }),
        ),
    ],
  ])('says so when the account %s', async (_name, breakAccount) => {
    // Arrange
    const fixture = await createFixture({ bound: 'account-a', attached: true })
    fixture.wasDeleted.mockResolvedValue(true)
    breakAccount(fixture)
    const before = await readDevice(fixture.workspaces)

    // Act
    await fixture.controller.initialize()
    await waitForState(() =>
      expect(fixture.controller.accountStatus()).toMatchObject({
        state: 'account-deleted',
        boundEmail: 'bound@example.com',
      }),
    )
    fixture.controller.retrySync()
    await completeOneLine(fixture.controller)

    // Assert
    expect(fixture.wasDeleted.mock.calls).toEqual([['account-a']])
    // LiveEditor is like on a Mac without an account, so Details says of no line that it waits.
    expect(fixture.controller.getSnapshot()).toMatchObject({
      phase: 'ready',
      sync: { state: 'local-only', boundEmail: null },
    })
    expect(await fixture.registry.read()).toMatchObject({
      attachedAccountId: null,
      deletedAccountId: 'account-a',
    })
    const after = await readDevice(fixture.workspaces)
    expect(after.binding).toEqual(before.binding)
    expect(Object.values(after.completions)).toHaveLength(1)
    expect(fixture.transport.apply).not.toHaveBeenCalled()
  })

  // Value: protects=everybody whose sign-in ran out or whose connection is gone; fails_when=anything but a clear yes takes the account away; no_claim=none beyond protects.
  test.each([
    ['no', async () => false],
    [
      'nothing, because the server cannot be reached',
      async () => Promise.reject(new Error('fetch failed')),
    ],
  ])(
    'an expired sign-in changes nothing when the server answers %s',
    async (_name, answer) => {
      // Arrange
      const fixture = await createFixture({
        bound: 'account-a',
        attached: true,
      })
      fixture.broker.acquire.mockResolvedValue({ status: 'signed-out' })
      fixture.wasDeleted.mockImplementation(answer)
      const before = await fixture.registry.read()

      // Act
      await fixture.controller.initialize()
      await waitForState(() => expect(fixture.wasDeleted).toHaveBeenCalled())

      // Assert
      expect(fixture.controller.accountStatus().state).toBe('attached')
      expect(fixture.controller.getSnapshot()).toMatchObject({
        sync: { state: 'sign-in-to-sync' },
      })
      expect(await fixture.registry.read()).toEqual(before)
    },
  )

  // Value: protects=the server from a question every minute, and a Mac from an old answer; fails_when=a "no" is asked for again at once, or never again; no_claim=the length of the hour to the second.
  test('asks again after an hour when the answer was no, and at once when there was none', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2027, 0, 1, 9) })
    onTestFinished(() => void vi.useRealTimers())
    const fixture = await createFixture({ bound: 'account-a', attached: true })
    fixture.broker.acquire.mockResolvedValue({ status: 'signed-out' })
    fixture.wasDeleted.mockRejectedValueOnce(new Error('fetch failed'))
    /** Runs one more sync pass and waits until it is over. */
    const pass = async (): Promise<void> => {
      const passes = fixture.broker.acquire.mock.calls.length
      fixture.controller.retrySync()
      await waitForState(() =>
        expect(fixture.broker.acquire.mock.calls.length).toBeGreaterThan(
          passes,
        ),
      )
      // The answer is handled in the turns after the pass.
      await new Promise((resolve) => setTimeout(resolve, 20))
    }

    // Act
    await fixture.controller.initialize()
    await waitForState(() => expect(fixture.wasDeleted).toHaveBeenCalledOnce())
    await pass()
    const afterFailure = fixture.wasDeleted.mock.calls.length
    await pass()
    await pass()
    const afterNo = fixture.wasDeleted.mock.calls.length
    vi.setSystemTime(Date.UTC(2027, 0, 1, 10, 1))
    await pass()
    const afterAnHour = fixture.wasDeleted.mock.calls.length

    // Assert
    expect([afterFailure, afterNo, afterAnHour]).toEqual([2, 2, 3])
  })

  // Value: protects=hearing of a deletion soon after the last sync that worked; fails_when=a "no" from before that sync silences the question for the rest of the hour; no_claim=none beyond protects.
  test('asks again right away when sync has worked since the last answer', async () => {
    // Arrange
    const fixture = await createFixture({ bound: 'account-a', attached: true })
    fixture.broker.acquire.mockResolvedValueOnce({ status: 'unavailable' })
    await fixture.controller.initialize()
    await waitForState(() => expect(fixture.wasDeleted).toHaveBeenCalledOnce())
    fixture.controller.retrySync()
    await waitForState(() =>
      expect(fixture.controller.getSnapshot()).toMatchObject({
        sync: { state: 'synced' },
      }),
    )
    fixture.wasDeleted.mockResolvedValue(true)
    fixture.broker.acquire.mockResolvedValue({ status: 'unavailable' })

    // Act
    fixture.controller.retrySync()

    // Assert
    await waitForState(() =>
      expect(fixture.controller.accountStatus().state).toBe('account-deleted'),
    )
  })

  // Value: protects=a person whose deleted account still has a sign-in, because Clerk failed; fails_when=Settings goes on asking them to sign in to it; no_claim=none beyond protects.
  test('says so when somebody signs in with the deleted account itself', async () => {
    // Arrange: signed out on the Mac, and the server refuses the sign-in that is left
    const fixture = await createFixture({ bound: 'account-a' })
    fixture.wasDeleted.mockResolvedValue(true)
    fixture.transport.whoami.mockRejectedValue(
      Object.assign(new Error('deleted'), { code: 'UNAUTHORIZED' }),
    )
    await fixture.controller.initialize()

    // Act
    await fixture.controller.authenticated('account-a')

    // Assert
    expect(fixture.controller.accountStatus().state).toBe('account-deleted')
    expect(fixture.wasDeleted.mock.calls).toEqual([['account-a']])
  })

  // Value: protects=how fast a line is finished after the upload of old ones; fails_when=they stay in the file that every line is written to; no_claim=the milliseconds, which the benchmark measures.
  test('old lines go back into the archive soon after they were sent', async () => {
    // Arrange: a line that the daily roll takes away shows when that roll is over
    const fixture = await createOrphan()
    const id = randomUUID()
    await openArchive(fixture.workspaces).initialize(
      archiveOf({ [id]: oldLine('Old') }),
    )
    await new AtomicWorkspaceFile({
      directory: fixture.workspaces,
      ownerId: DEVICE_OWNER_ID,
      fileName: DEVICE_WORKSPACE_FILE_NAME,
      parse: OfflineWorkspaceSchema.parse,
    }).update((state) => ({
      ...state,
      retiredCompletions: { [randomUUID()]: oldLine('Rolled at the start') },
    }))
    const readLines = async () => {
      const state = await readDevice(fixture.workspaces)
      return [state.completions, state.retiredCompletions]
    }
    const soon = { timeout: 8_000, interval: 200 }
    await fixture.controller.initialize()
    await vi.waitFor(
      async () => expect(await readLines()).toEqual([{}, {}]),
      soon,
    )
    await fixture.controller.authenticated('account-b')

    // Act
    await fixture.controller.connect(pendingPromptId(fixture.controller))
    await waitForState(() =>
      expect(fixture.controller.accountStatus().firstUpload).toEqual({
        state: 'done',
        count: 2,
      }),
    )

    // Assert
    await vi.waitFor(
      async () => expect(await readLines()).toEqual([{}, {}]),
      soon,
    )
    const stored = await openArchive(fixture.workspaces).read()
    expect(
      (stored.completions[id] ?? stored.retiredCompletions[id])?.title,
    ).toBe('Old')
  }, 30_000)

  // Value: protects=nothing goes to another account without the press; fails_when=signing in, Not now or a restart sends a line or changes the binding; no_claim=none beyond protects.
  test('offers another account the question of the first time, and sends nothing before the answer', async () => {
    // Arrange: signed out on the Mac first, and the account was deleted later
    const fixture = await createOrphan()
    await fixture.controller.initialize()
    await completeOneLine(fixture.controller)

    // Act
    await fixture.controller.authenticated('account-b')
    const offered = fixture.controller.accountStatus()
    await fixture.controller.notNow(pendingPromptId(fixture.controller))
    const declined = fixture.controller.accountStatus()
    await fixture.controller.shutdown()
    const relaunched = new OfflineEditorController({
      ...fixture.options,
      registry: new OfflineAccountRegistry(fixture.directory),
    })
    await relaunched.initialize()
    const restarted = relaunched.accountStatus()
    await relaunched.shutdown()

    // Assert
    expect(offered).toMatchObject({
      state: 'account-deleted',
      pendingConnect: { displayEmail: 'b@example.com' },
    })
    expect(declined).toMatchObject({
      state: 'account-deleted',
      boundEmail: 'bound@example.com',
      pendingConnect: null,
    })
    expect(restarted.state).toBe('account-deleted')
    expect(syncCalls(fixture.transport)).toBe(0)
    expect((await readDevice(fixture.workspaces)).binding?.accountId).toBe(
      'account-a',
    )
  })

  // Value: protects=going on with another account; fails_when=Connect is refused, a line stays behind or goes twice, or the old address stays; no_claim=each kind of line, which forgetAccount.test.ts covers.
  test('Connect hands the Mac over and sends its finished lines once', async () => {
    // Arrange: account-b signs in over the connection that nobody has ended
    const fixture = await createOrphan(true)
    fixture.broker.acquire.mockResolvedValueOnce({ status: 'unavailable' })
    await fixture.controller.initialize()
    await completeOneLine(fixture.controller)
    await fixture.controller.authenticated('account-b')

    // Act
    const accepted = await fixture.controller.connect(
      pendingPromptId(fixture.controller),
    )

    // Assert
    expect(accepted).toBe(true)
    await waitForState(() =>
      expect(fixture.controller.getSnapshot()).toMatchObject({
        sync: { state: 'synced', waitingCount: 0, boundEmail: 'b@example.com' },
      }),
    )
    expect(fixture.transport.apply).toHaveBeenCalledOnce()
    expect(fixture.controller.accountStatus()).toMatchObject({
      state: 'attached',
      boundEmail: 'b@example.com',
      firstUpload: { state: 'done', count: 1 },
    })
    expect((await readDevice(fixture.workspaces)).binding?.accountId).toBe(
      'account-b',
    )
    expect(await fixture.registry.read()).toMatchObject({
      attachedAccountId: 'account-b',
      deletedAccountId: null,
      pendingConnect: null,
    })
  })

  // Value: protects=the words about the upload; fails_when=Settings says that the lines are there although nothing was sent; no_claim=none beyond protects.
  test('says that lines are on their way as long as they are, also when all of them are old', async () => {
    // Arrange: the only finished line is in the archive, and the server cannot be reached
    const fixture = await createOrphan(true)
    await openArchive(fixture.workspaces).initialize(
      archiveOf({ [randomUUID()]: oldLine('Old') }),
    )
    fixture.transport.bootstrap.mockRejectedValue(new Error('fetch failed'))
    await fixture.controller.initialize()
    await waitForState(() =>
      expect(fixture.controller.accountStatus().state).toBe('account-deleted'),
    )
    await fixture.controller.authenticated('account-b')

    // Act
    await fixture.controller.connect(pendingPromptId(fixture.controller))
    await waitForState(() =>
      expect(fixture.controller.getSnapshot()).toMatchObject({
        sync: { state: 'waiting' },
      }),
    )

    // Assert
    expect(fixture.controller.accountStatus()).toMatchObject({
      firstUpload: { state: 'uploading', count: 1 },
      waitingCount: 1,
    })
  })

  // Value: protects=a person who deletes the second account too; fails_when=the answer about the first one silences the question about the second for an hour; no_claim=none beyond protects.
  test('asks about the new account as soon as that one does not work', async () => {
    // Arrange: a first "no" about account-a, which is deleted a moment later
    const fixture = await createOrphan(true)
    fixture.wasDeleted.mockResolvedValueOnce(false)
    fixture.transport.bootstrap.mockRejectedValue(new Error('fetch failed'))
    await fixture.controller.initialize()
    await waitForState(() => expect(fixture.wasDeleted).toHaveBeenCalledOnce())
    await fixture.controller.authenticated('account-b')

    // Act
    await fixture.controller.connect(pendingPromptId(fixture.controller))

    // Assert
    await waitForState(() =>
      expect(fixture.wasDeleted.mock.calls).toEqual([
        ['account-a'],
        ['account-a'],
        ['account-b'],
      ]),
    )
  })

  // Value: protects=a second try after a full disk; fails_when=the question is gone, or the Mac says connected although nothing was written; no_claim=which file failed, which forgetAccount.test.ts covers.
  test('a Connect that cannot be written keeps the question and sends nothing', async () => {
    // Arrange
    const fixture = await createOrphan()
    await fixture.controller.initialize()
    await fixture.controller.authenticated('account-b')
    const update = vi
      .spyOn(fixture.registry, 'update')
      .mockRejectedValueOnce(new Error('ENOSPC'))

    // Act
    const first = await fixture.controller
      .connect(pendingPromptId(fixture.controller))
      .catch((error: Error) => error)
    const between = fixture.controller.accountStatus()
    const sentBefore = syncCalls(fixture.transport)
    const bindingBetween = (await readDevice(fixture.workspaces)).binding
    update.mockRestore()
    const second = await fixture.controller.connect(
      pendingPromptId(fixture.controller),
    )

    // Assert
    expect(first).toBeInstanceOf(Error)
    expect(between.pendingConnect).toMatchObject({
      displayEmail: 'b@example.com',
    })
    expect(sentBefore).toBe(0)
    // Whoever changes their mind now is bound to neither account.
    expect(bindingBetween).toBeNull()
    expect(second).toBe(true)
  })

  // Value: protects=an account that still exists; fails_when=signing in with another one hands the Mac over; no_claim=none beyond protects.
  test('stays with its account when the server cannot say that it was deleted', async () => {
    // Arrange
    const fixture = await createOrphan()
    fixture.wasDeleted.mockRejectedValue(new Error('fetch failed'))
    await fixture.controller.initialize()

    // Act
    await fixture.controller.authenticated('account-b')

    // Assert
    expect(fixture.controller.accountStatus()).toMatchObject({
      state: 'other-account',
      pendingConnect: null,
    })
    expect((await fixture.registry.read()).deletedAccountId).toBeUndefined()
  })

  // Value: protects=a sign-out that a person asked for while the question was open; fails_when=the late answer signs the Mac in or out again, or is forgotten; no_claim=none beyond protects.
  test('a sign-out during the question wins, and the late answer is kept', async () => {
    // Arrange
    const fixture = await createFixture({ bound: 'account-a', attached: true })
    fixture.broker.acquire.mockResolvedValue({ status: 'signed-out' })
    const asked = deferred()
    const answered = deferred()
    fixture.wasDeleted.mockImplementationOnce(async () => {
      asked.resolve()
      await answered.promise
      return true
    })
    await fixture.controller.initialize()
    await asked.promise

    // Act
    const result = await fixture.controller.signOut()
    answered.resolve()

    // Assert
    expect(result).toEqual({ status: 'signed-out' })
    await waitForState(() =>
      expect(fixture.controller.accountStatus().state).toBe('account-deleted'),
    )
    expect(await fixture.registry.read()).toMatchObject({
      attachedAccountId: null,
      signOutPending: false,
    })
  })
})

test('the bound account signing in again re-attaches and resumes sync', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a' })
  await fixture.controller.initialize()
  expect(fixture.transport.bootstrap).not.toHaveBeenCalled()

  // Act
  await fixture.controller.authenticated('account-a')

  // Assert
  await waitForState(() =>
    expect(fixture.controller.accountStatus().state).toBe('attached'),
  )
  await waitForState(() =>
    expect(fixture.transport.bootstrap).toHaveBeenCalled(),
  )
  expect((await fixture.registry.read()).attachedAccountId).toBe('account-a')
})

// Regression: a sign-out that started during the sign-in
// identity round trip was undone when that round trip resumed (re-attach + loop restart).
test('a sign-out that starts while the sign-in identity check is in flight is never undone by that check', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a' })
  await fixture.controller.initialize()
  const identityReply = deferred()
  fixture.transport.whoami.mockImplementationOnce(async () => {
    await identityReply.promise
    return { clerkId: 'account-a', email: null }
  })
  const signingIn = fixture.controller.authenticated('account-a')
  await waitForState(() =>
    expect(fixture.transport.whoami).toHaveBeenCalledOnce(),
  )

  // Act
  const result = await fixture.controller.signOut()
  identityReply.resolve()
  await signingIn

  // Assert
  expect(result).toEqual({ status: 'signed-out' })
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: null,
    signOutPending: false,
  })
  expect(fixture.controller.accountStatus().state).toBe('signed-out')
  expect(fixture.transport.bootstrap).not.toHaveBeenCalled()
})

// Regression: a sign-in notification queued before
// a sign-out was evaluated after it with the new epoch and re-attached the account.
test('a sign-in notification queued before a sign-out is dropped after that sign-out', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a' })
  await fixture.controller.initialize()
  const firstReply = deferred()
  fixture.transport.whoami.mockImplementationOnce(async () => {
    await firstReply.promise
    return { clerkId: 'account-a', email: null }
  })
  const first = fixture.controller.authenticated('account-a')
  await waitForState(() =>
    expect(fixture.transport.whoami).toHaveBeenCalledOnce(),
  )
  const queued = fixture.controller.authenticated('account-a')

  // Act
  await fixture.controller.signOut()
  firstReply.resolve()
  await Promise.all([first, queued])

  // Assert
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: null,
    signOutPending: false,
  })
  expect(fixture.transport.whoami).toHaveBeenCalledOnce()
  expect(fixture.transport.bootstrap).not.toHaveBeenCalled()
})

// Regression: the attached fast path skipped the
// verified sign-in that clears a journaled sign-out, so sync never resumed.
test('signing in again after a sign-out whose detach and sweep both failed re-attaches and clears the journal', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  const realUpdate = fixture.registry.update.bind(fixture.registry)
  vi.spyOn(fixture.registry, 'update').mockImplementation(async (patch) => {
    if (Object.keys(patch).join() === 'attachedAccountId')
      throw new Error('disk full')
    return realUpdate(patch)
  })
  fixture.endLocalSession.mockResolvedValueOnce({
    status: 'signed-out-residual',
    code: 'SIGNOUT_RESIDUAL_COOKIE',
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  })
  await fixture.controller.signOut()

  // Act
  await fixture.controller.authenticated('account-a')

  // Assert
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: 'account-a',
    signOutPending: false,
  })
  expect(fixture.controller.accountStatus().state).toBe('attached')
})

// Regression: Clear again detached a sign-in that
// had completed after the residual result.
test('Clear again after a later successful sign-in leaves that sign-in attached and sweeps nothing', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  fixture.endLocalSession.mockResolvedValueOnce({
    status: 'signed-out-residual',
    code: 'SIGNOUT_RESIDUAL_COOKIE',
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  })
  await fixture.controller.signOut()
  await fixture.controller.authenticated('account-a')
  const sweepsBefore = fixture.endLocalSession.mock.calls.length

  // Act
  const result = await fixture.controller.clearAgain()

  // Assert
  expect(result).toEqual({ status: 'signed-out' })
  expect(fixture.endLocalSession).toHaveBeenCalledTimes(sweepsBefore)
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: 'account-a',
    signOutPending: false,
  })
})

// Regression: a login that reported in while
// Clear again was sweeping re-attached the Mac and cleared the journal behind a residual result.
test('a sign-in that reports in while Clear again is sweeping cannot attach the Mac', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  fixture.endLocalSession.mockResolvedValueOnce({
    status: 'signed-out-residual',
    code: 'SIGNOUT_RESIDUAL_COOKIE',
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  })
  await fixture.controller.signOut()
  const sweep = deferred()
  fixture.endLocalSession.mockImplementationOnce(async () => {
    await sweep.promise
    return {
      status: 'signed-out-residual',
      code: 'SIGNOUT_RESIDUAL_COOKIE',
      cookieNames: ['__session'],
      domains: ['corelive.app'],
    }
  })
  const clearing = fixture.controller.clearAgain()
  await waitForState(() =>
    expect(fixture.endLocalSession).toHaveBeenCalledTimes(2),
  )

  // Act
  const reported = fixture.controller.authenticated('account-a')
  sweep.resolve()
  const [result] = await Promise.all([clearing, reported])

  // Assert
  expect(result).toMatchObject({ status: 'signed-out-residual' })
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: null,
    signOutPending: true,
  })
  expect(fixture.controller.accountStatus().state).not.toBe('attached')
})

// Regression: an attach already being saved
// when Clear again started landed during the sweep, leaving a residual result on an attached Mac.
test('a sign-in already saving its attach when Clear again starts wins, and Clear again sweeps nothing', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  const residual = {
    status: 'signed-out-residual' as const,
    code: 'SIGNOUT_RESIDUAL_COOKIE' as const,
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  }
  fixture.endLocalSession.mockResolvedValueOnce(residual)
  await fixture.controller.signOut()
  fixture.endLocalSession.mockResolvedValueOnce(residual)
  const attachSaved = deferred()
  const realUpdate = fixture.registry.update.bind(fixture.registry)
  const attachWrite = vi.fn()
  vi.spyOn(fixture.registry, 'update').mockImplementation(async (patch) => {
    if (patch.attachedAccountId === 'account-a') {
      attachWrite()
      await attachSaved.promise
    }
    return realUpdate(patch)
  })
  const signingIn = fixture.controller.authenticated('account-a')
  await waitForState(() => expect(attachWrite).toHaveBeenCalledOnce())

  // Act
  const clearing = fixture.controller.clearAgain()
  attachSaved.resolve()
  const [result] = await Promise.all([clearing, signingIn])

  // Assert
  expect(result).toEqual({ status: 'signed-out' })
  expect(fixture.endLocalSession).toHaveBeenCalledOnce()
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: 'account-a',
    signOutPending: false,
  })
})

// Regression: a sign-in reported during the
// sweep waited behind an older identity check and attached once the sweep had finished.
test('a sign-in reported while Clear again sweeps is dropped even when an older sign-in check is still waiting', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  const residual = {
    status: 'signed-out-residual' as const,
    code: 'SIGNOUT_RESIDUAL_COOKIE' as const,
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  }
  fixture.endLocalSession.mockResolvedValueOnce(residual)
  await fixture.controller.signOut()
  const olderReply = deferred()
  fixture.transport.whoami.mockImplementationOnce(async () => {
    await olderReply.promise
    return { clerkId: 'account-a', email: null }
  })
  const older = fixture.controller.authenticated('account-a')
  await waitForState(() =>
    expect(fixture.transport.whoami).toHaveBeenCalledOnce(),
  )
  const sweep = deferred()
  fixture.endLocalSession.mockImplementationOnce(async () => {
    await sweep.promise
    return residual
  })
  const clearing = fixture.controller.clearAgain()

  // Act
  const reported = fixture.controller.authenticated('account-a')
  sweep.resolve()
  olderReply.resolve()
  const [result] = await Promise.all([clearing, older, reported])

  // Assert
  expect(result).toEqual(residual)
  expect(fixture.transport.whoami).toHaveBeenCalledOnce()
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: null,
    signOutPending: true,
  })
})

// Regression: an explicit
// sign-out during a Clear again that found a racing sign-in attached shared its no-op result.
test('an explicit sign-out during a Clear again that finds the Mac signed in again still signs out', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  fixture.endLocalSession.mockResolvedValueOnce({
    status: 'signed-out-residual',
    code: 'SIGNOUT_RESIDUAL_COOKIE',
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  })
  await fixture.controller.signOut()
  const attachSaved = deferred()
  const realUpdate = fixture.registry.update.bind(fixture.registry)
  const attachWrite = vi.fn()
  vi.spyOn(fixture.registry, 'update').mockImplementation(async (patch) => {
    if (patch.attachedAccountId === 'account-a') {
      attachWrite()
      await attachSaved.promise
    }
    return realUpdate(patch)
  })
  const signingIn = fixture.controller.authenticated('account-a')
  await waitForState(() => expect(attachWrite).toHaveBeenCalledOnce())
  const clearing = fixture.controller.clearAgain()

  // Act
  const explicit = fixture.controller.signOut()
  attachSaved.resolve()
  const [cleared, signedOut] = await Promise.all([
    clearing,
    explicit,
    signingIn,
  ])

  // Assert
  expect(cleared).toEqual({ status: 'signed-out' })
  expect(signedOut).toEqual({ status: 'signed-out' })
  expect(fixture.endLocalSession).toHaveBeenCalledTimes(2)
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: null,
    signOutPending: false,
  })
})

// Regression: a sign-in reported
// during a sign-out that was then cancelled by a failed save was dropped, so sync never resumed.
test('a sign-in reported during a sign-out that fails to save is kept and attaches', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a' })
  await fixture.controller.initialize()
  const flushed = deferred()
  fixture.requestFlush.mockImplementationOnce(async () => {
    await flushed.promise
    return false
  })
  const signingOut = fixture.controller.signOut()

  // Act
  const reported = fixture.controller.authenticated('account-a')
  flushed.resolve()
  const [result] = await Promise.all([signingOut, reported])

  // Assert
  expect(result).toMatchObject({ status: 'flush-failed' })
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: 'account-a',
    signOutPending: false,
  })
})

// Regression: Clear again waited on
// the whole sign-in queue, so a hung identity check left "Clearing…" forever.
test('Clear again does not wait forever on a sign-in whose identity check hangs', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  fixture.endLocalSession.mockResolvedValueOnce({
    status: 'signed-out-residual',
    code: 'SIGNOUT_RESIDUAL_COOKIE',
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  })
  await fixture.controller.signOut()
  const hung = deferred()
  fixture.transport.whoami.mockImplementationOnce(async () => {
    await hung.promise
    return { clerkId: 'account-a', email: null }
  })
  const stuck = fixture.controller.authenticated('account-a')
  await waitForState(() =>
    expect(fixture.transport.whoami).toHaveBeenCalledOnce(),
  )

  // Act
  const result = await fixture.controller.clearAgain()
  hung.resolve()
  await stuck

  // Assert
  expect(result).toEqual({ status: 'signed-out' })
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: null,
    signOutPending: false,
  })
})

// Regression: on an unbound Mac a
// sign-out shared a Clear again that a Connect prompt had made a no-op, leaving the session alive.
test('an explicit sign-out during a Clear again on an unbound Mac ends the session that reached Connect', async () => {
  // Arrange
  const fixture = await createFixture()
  await fixture.controller.initialize()
  fixture.endLocalSession.mockResolvedValueOnce({
    status: 'signed-out-residual',
    code: 'SIGNOUT_RESIDUAL_COOKIE',
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  })
  await fixture.controller.signOut()
  const promptSaved = deferred()
  const realUpdate = fixture.registry.update.bind(fixture.registry)
  const promptWrite = vi.fn()
  vi.spyOn(fixture.registry, 'update').mockImplementation(async (patch) => {
    if (patch.pendingConnect?.accountId === 'account-a') {
      promptWrite()
      await promptSaved.promise
    }
    return realUpdate(patch)
  })
  const signingIn = fixture.controller.authenticated('account-a')
  await waitForState(() => expect(promptWrite).toHaveBeenCalledOnce())
  const clearing = fixture.controller.clearAgain()

  // Act
  const explicit = fixture.controller.signOut()
  promptSaved.resolve()
  const [, signedOut] = await Promise.all([clearing, explicit, signingIn])

  // Assert
  expect(signedOut).toEqual({ status: 'signed-out' })
  expect(fixture.endLocalSession).toHaveBeenCalledTimes(2)
  expect(fixture.controller.accountStatus().pendingConnect).toBeNull()
  expect(await fixture.registry.read()).toMatchObject({
    pendingConnect: null,
    signOutPending: false,
  })
})

// Regression: a sign-out
// cancelled by a failed save still invalidated a sign-in that had arrived before it.
test('a sign-in that arrived before a sign-out cancelled by a failed save still attaches', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a' })
  await fixture.controller.initialize()
  const identityReply = deferred()
  fixture.transport.whoami.mockImplementationOnce(async () => {
    await identityReply.promise
    return { clerkId: 'account-a', email: null }
  })
  const signingIn = fixture.controller.authenticated('account-a')
  await waitForState(() =>
    expect(fixture.transport.whoami).toHaveBeenCalledOnce(),
  )
  fixture.requestFlush.mockResolvedValueOnce(false)

  // Act
  const result = await fixture.controller.signOut()
  identityReply.resolve()
  await signingIn

  // Assert
  expect(result).toMatchObject({ status: 'flush-failed' })
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: 'account-a',
    signOutPending: false,
  })
})

// Regression: a Clear again that
// found nothing to clear still dropped the sign-in of the session that stayed alive.
test('a sign-in reported during a Clear again that clears nothing is still handled', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  fixture.endLocalSession.mockResolvedValueOnce({
    status: 'signed-out-residual',
    code: 'SIGNOUT_RESIDUAL_COOKIE',
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  })
  await fixture.controller.signOut()
  const attachSaved = deferred()
  const realUpdate = fixture.registry.update.bind(fixture.registry)
  const attachWrite = vi.fn()
  vi.spyOn(fixture.registry, 'update').mockImplementation(async (patch) => {
    if (patch.attachedAccountId === 'account-a') {
      attachWrite()
      await attachSaved.promise
    }
    return realUpdate(patch)
  })
  const signingInA = fixture.controller.authenticated('account-a')
  await waitForState(() => expect(attachWrite).toHaveBeenCalledOnce())
  const clearing = fixture.controller.clearAgain()
  // The identity check asks with no expected account; the woken sync loop asks for account-a.
  fixture.broker.acquire.mockImplementation(
    async (expectedAccountId, generation) => ({
      status: 'ready',
      credential: {
        status: 'ready',
        requestId: randomUUID(),
        expectedAccountId,
        generation,
        accountId: expectedAccountId ?? 'account-b',
        token: 'test-token',
      },
    }),
  )
  fixture.transport.whoami.mockImplementation(async () => ({
    clerkId: 'account-b',
    email: 'b@example.com',
  }))

  // Act
  const signingInB = fixture.controller.authenticated('account-b')
  attachSaved.resolve()
  await Promise.all([clearing, signingInA, signingInB])

  // Assert
  expect(fixture.endLocalSession).toHaveBeenCalledOnce()
  expect(fixture.controller.accountStatus().state).toBe('other-account')
  expect((await fixture.registry.read()).attachedAccountId).toBeNull()
})

// Regression: a failing final detach
// write rejected the sign-out after the session had already been swept.
test('a sign-out whose final detach write fails still finishes and keeps the journal for next launch', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  const realUpdate = fixture.registry.update.bind(fixture.registry)
  vi.spyOn(fixture.registry, 'update').mockImplementation(async (patch) => {
    if (patch.signOutPending === false && patch.attachedAccountId === null)
      throw new Error('disk full')
    return realUpdate(patch)
  })

  // Act
  const result = await fixture.controller.signOut()

  // Assert
  expect(result).toEqual({ status: 'signed-out' })
  expect(fixture.log).toHaveBeenCalledWith('SIGNOUT_DETACH_DEFERRED')
  expect((await fixture.registry.read()).signOutPending).toBe(true)
  expect(fixture.controller.accountStatus().state).toBe('signed-out')
})

const desktop = fileURLToPath(new URL('../../', import.meta.url))

/** Starts isolated clients and supplies the ordinary app dispatcher for a test device workspace.
 * @example const {actionsFor,connect} = deviceMcpFixture(directory)
 */
function deviceMcpFixture(directory: string) {
  const noWindows = {
    getLiveEditorWindow: () => null,
    getSettingsWindow: () => null,
    setLoginWindowObserver: vi.fn(),
  } as unknown as WindowManager
  const actionsFor = async (device: OfflineEditorController) => {
    await device.initialize()
    const ipc = new OfflineEditorIPC(noWindows, device, {
      signOutDevice: async (run) => run(),
      isOnline: () => false,
    })
    return createAppActions({
      runtime: { controller: device, ipc },
      profileDirectory: directory,
      native: async () => undefined,
      signOutDevice: async (run) => run(),
    })
  }
  const connect = async () => {
    const client = new Client({
      name: 'CoreLive integration',
      version: '1',
    })
    cleanups.unshift(async () => client.close())
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [
          join(desktop, 'dist-electron/mcp-runtime/stdio.cjs'),
          '--user-data-dir=' + directory,
        ],
        stderr: 'pipe',
      }),
    )
    return client
  }
  return { actionsFor, connect }
}

describe('MCP operations in the device workspace', () => {
  test('editing another line preserves the completed row returned by read_draft', async () => {
    // Arrange
    const { controller } = await createFixture()
    await controller.initialize()
    const snapshot = controller.getSnapshot()
    if (snapshot.phase !== 'ready')
      throw new Error('Expected an editable workspace')
    const categoryId = snapshot.workspace.selectedCategoryId
    const dispatch = createEditorDispatcher(controller, {
      saveTyped: async () => ({ saved: true, openNoteId: null }),
    })
    const rowId = snapshot.workspace.draft.rows[0]!.id
    await dispatch(
      parseMcpCall('complete_draft_line', {
        categoryId,
        rowId,
        baseRevision: 0,
      }),
    )
    const read = await dispatch(parseMcpCall('read_draft', { categoryId }))
    const rows = DraftRowSchema.array().parse(read.rows)

    // Act
    await dispatch(
      parseMcpCall('edit_draft', {
        categoryId,
        baseRevision: read.revision,
        rows: [
          ...rows,
          { id: '00000000-0000-4000-8000-000000000228', text: 'New note' },
        ],
      }),
    )

    // Assert
    const saved = await controller.draft(snapshot.generation, categoryId)
    expect(rows[0]?.completionId).toEqual(expect.any(String))
    expect(saved.draft.rows[0]).toEqual(rows[0])
    expect(saved.draft.rows[1]?.text).toBe('New note')
  })

  // Value: protects=the place of the caret in a note that an agent wrote; fails_when=a carriage return stays in a row, which the text field counts differently, so Command+Enter finishes another line, or a note that already has one cannot be edited; no_claim=the text field.
  test('a carriage return in a row that an agent sends is left out', async () => {
    // Arrange
    const { controller } = await createFixture()
    await controller.initialize()
    const dispatch = createEditorDispatcher(controller, {
      saveTyped: async () => ({ saved: true, openNoteId: null }),
    })

    // Act
    await dispatch(
      parseMcpCall('edit_draft', {
        categoryId: categoryUuid(1),
        baseRevision: 0,
        rows: [
          { id: '00000000-0000-4000-8000-000000000118', text: 'Buy milk\r' },
          { id: '00000000-0000-4000-8000-000000000119', text: 'Run' },
        ],
      }),
    )

    // Assert
    const read = await dispatch(
      parseMcpCall('read_draft', { categoryId: categoryUuid(1) }),
    )
    expect(read.rows).toMatchObject([{ text: 'Buy milk' }, { text: 'Run' }])
  })

  // Value: protects=an agent that lost the answer and asks again; fails_when=the answer names the category that is selected now although the task went to another one; no_claim=none beyond protects.
  test('a repeated task without a category names the one it went to', async () => {
    // Arrange
    const { controller } = await createFixture({
      categoryNames: ['Work', 'Personal'],
    })
    await controller.initialize()
    const dispatch = createEditorDispatcher(controller, {
      saveTyped: async () => ({ saved: true, openNoteId: null }),
    })
    const record = async () =>
      dispatch(
        parseMcpCall('record_completed_task', {
          title: 'Send the invoice',
          completionId: '00000000-0000-4000-8000-00000000c001',
        }),
      )
    const first = await record()
    const generation = controller.getSnapshot().generation
    await controller.command(generation, {
      type: 'select',
      commandId: randomUUID(),
      categoryId: categoryUuid(2),
    })

    // Act
    const second = await record()

    // Assert
    expect([first.categoryId, second.categoryId]).toEqual([
      categoryUuid(1),
      categoryUuid(1),
    ])
  })

  test('a stale edit stays rejected when the current revision cannot be read', async () => {
    // Arrange
    const { controller } = await createFixture()
    await controller.initialize()
    const categoryId = categoryUuid(1)
    const dispatch = createEditorDispatcher(controller, {
      saveTyped: async () => ({ saved: true, openNoteId: null }),
    })
    const id = '00000000-0000-4000-8000-000000000118'
    const change = async (text: string) =>
      dispatch(
        parseMcpCall('edit_draft', {
          categoryId,
          baseRevision: 0,
          rows: [{ id, text }],
        }),
      )
    await change('Saved writing')
    vi.spyOn(controller, 'draft').mockRejectedValueOnce(
      new Error('worker-exit'),
    )

    // Act
    const stale = change('Stale writing')

    // Assert
    await expect(stale).rejects.toMatchObject({
      code: 'revision-conflict',
      effect: 'none',
      detail: { categoryId, expectedRevision: 0 },
    })
    await expect(change('Stale retry')).rejects.toMatchObject({
      code: 'revision-conflict',
      effect: 'none',
      detail: { categoryId, expectedRevision: 0, currentRevision: 1 },
    })
    await expect(
      dispatch(parseMcpCall('read_draft', { categoryId })),
    ).resolves.toMatchObject({ text: 'Saved writing', revision: 1 })
  })

  test('a resident app uses the current Mac time zone for each new dashboard day request', async () => {
    // Arrange
    const dayDetail = vi
      .fn<McpAccountClient['completed']['dayDetail']>()
      .mockResolvedValueOnce({
        date: '2026-11-19',
        count: 1,
        tasks: [
          {
            source: 'completed',
            id: 19,
            title: 'Filed the report',
            completedAt: new Date('2026-11-18T22:30:00.000Z'),
            category: null,
          },
        ],
        categories: [],
      })
      .mockResolvedValueOnce({
        date: '2026-11-19',
        count: 0,
        tasks: [],
        categories: [],
      })
    const fixture = await createFixture({
      bound: 'account-a',
      attached: true,
      override: {
        mcpClient: () =>
          ({ completed: { dayDetail } }) as unknown as ReturnType<
            typeof createMcpAccountClient
          >,
      },
    })
    await fixture.controller.initialize()
    const runtime = {
      controller: fixture.controller,
      ipc: {} as OfflineEditorIPC,
    }
    const actions = createAppActions({
      runtime,
      profileDirectory: fixture.directory,
      native: async () => undefined,
      signOutDevice: async (run) => run(),
    })
    const options = Intl.DateTimeFormat().resolvedOptions()
    const zone = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    onTestFinished(() => zone.mockRestore())

    // Act
    zone.mockReturnValue({ ...options, timeZone: 'Asia/Tokyo' })
    const tokyo = await actions.call('one-session', 'read_activity_day', {
      day: '2026-11-19',
    })
    zone.mockReturnValue({ ...options, timeZone: 'America/Los_Angeles' })
    const losAngeles = await actions.call('one-session', 'read_activity_day', {
      day: '2026-11-19',
    })

    // Assert
    expect(dayDetail).toHaveBeenNthCalledWith(
      1,
      { date: '2026-11-19', timezone: 'Asia/Tokyo' },
      { signal: expect.any(AbortSignal) },
    )
    expect(tokyo.isError).toBe(false)
    expect(tokyo.structuredContent).toEqual({
      date: '2026-11-19',
      count: 1,
      tasks: [
        {
          source: 'completed',
          id: 19,
          title: 'Filed the report',
          completedAt: new Date('2026-11-18T22:30:00.000Z'),
          category: null,
        },
      ],
      categories: [],
    })
    expect(losAngeles.isError).toBe(false)
    expect(losAngeles.structuredContent).toEqual({
      date: '2026-11-19',
      count: 0,
      tasks: [],
      categories: [],
    })
    expect(dayDetail).toHaveBeenNthCalledWith(
      2,
      { date: '2026-11-19', timezone: 'America/Los_Angeles' },
      { signal: expect.any(AbortSignal) },
    )
  })

  test('another category change preserves the revision needed for the next draft or preferences update', async () => {
    // Arrange
    const { controller } = await createFixture({
      categoryNames: ['Work', 'Personal'],
    })
    await controller.initialize()
    const dispatch = createEditorDispatcher(controller, {
      saveTyped: async () => ({ saved: true, openNoteId: null }),
    })
    const work = categoryUuid(1)
    const rows = [
      { id: '00000000-0000-4000-8000-000000000118', text: 'First line' },
    ]
    await dispatch(
      parseMcpCall('select_category', { categoryId: categoryUuid(2) }),
    )

    // Act
    const edited = await dispatch(
      parseMcpCall('edit_draft', { categoryId: work, baseRevision: 0, rows }),
    )
    const completed = await dispatch(
      parseMcpCall('complete_draft_line', {
        categoryId: work,
        baseRevision: edited.revision,
        rowId: rows[0]!.id,
      }),
    )
    const preference = await dispatch(
      parseMcpCall('update_editor_preferences', {
        expectedRevision: 0,
        patch: { showTodayEmber: true },
      }),
    )
    const secondPreference = await dispatch(
      parseMcpCall('update_editor_preferences', {
        expectedRevision: preference.revision,
        patch: { showTodayEmber: false },
      }),
    )

    // Assert
    expect(edited.revision).toBe(1)
    expect(completed.revision).toBe(2)
    expect(preference.revision).toBe(1)
    expect(secondPreference.revision).toBe(2)
  })

  test('a font-size preference patch reaches the stored liveEditorFontSize setting', async () => {
    // Arrange
    const { controller } = await createFixture({
      categoryNames: ['Work'],
    })
    await controller.initialize()
    const dispatch = createEditorDispatcher(controller, {
      saveTyped: async () => ({ saved: true, openNoteId: null }),
    })

    // Act
    const updated = await dispatch(
      parseMcpCall('update_editor_preferences', {
        expectedRevision: 0,
        patch: { liveEditorFontSizePx: 22 },
      }),
    )
    const snap = controller.getSnapshot()

    // Assert
    expect(updated.revision).toBe(1)
    expect(snap.phase).toBe('ready')
    if (snap.phase === 'ready')
      expect(snap.workspace.preferences.settings.liveEditorFontSize).toBe(22)
  })

  test('clearing a finished line drops it from the draft while keeping history', async () => {
    // Arrange
    const { controller } = await createFixture({
      categoryNames: ['Work'],
    })
    await controller.initialize()
    const dispatch = createEditorDispatcher(controller, {
      saveTyped: async () => ({ saved: true, openNoteId: null }),
    })
    const categoryId = categoryUuid(1)
    const rowId = '00000000-0000-4000-8000-000000000118'
    await dispatch(
      parseMcpCall('edit_draft', {
        categoryId,
        baseRevision: 0,
        rows: [{ id: rowId, text: 'Finished line' }],
      }),
    )
    const completed = await dispatch(
      parseMcpCall('complete_draft_line', {
        categoryId,
        baseRevision: 1,
        rowId,
      }),
    )

    // Act
    await dispatch(
      parseMcpCall('clear_completed_line', {
        completionId: completed.completionId,
      }),
    )
    const draft = await dispatch(parseMcpCall('read_draft', { categoryId }))
    const snap = controller.getSnapshot()

    // Assert
    const rows = DraftRowSchema.array().parse(draft.rows)
    expect(rows.some((row) => row.id === rowId)).toBe(false)
    expect(snap.phase).toBe('ready')
    if (snap.phase === 'ready')
      expect(
        snap.workspace.recentUndo.some(
          (completion) => completion.id === completed.completionId,
        ),
      ).toBe(true)
  })

  test('renaming a category removed by a move reports category-unavailable', async () => {
    // Arrange
    const { controller } = await createFixture({
      categoryNames: ['Work', 'Personal'],
      removedCategories: [2],
    })
    await controller.initialize()
    const dispatch = createEditorDispatcher(controller, {
      saveTyped: async () => ({ saved: true, openNoteId: null }),
    })
    const removed = categoryUuid(2)
    await dispatch(
      parseMcpCall('move_removed_category_writing', {
        sourceId: removed,
        destinationId: categoryUuid(1),
      }),
    )

    // Act
    const renamed = dispatch(
      parseMcpCall('rename_category', { categoryId: removed, name: 'Gone' }),
    )

    // Assert
    await expect(renamed).rejects.toMatchObject({
      code: 'category-unavailable',
      effect: 'none',
    })
  })
})

describe('MCP over macOS stdio', () => {
  // The helper builds two native slices, which need a separate budget on cold runners.
  beforeAll(() => {
    if (process.platform !== 'darwin') return
    execFileSync(process.execPath, ['scripts/build-mcp.mjs'], {
      cwd: desktop,
      timeout: 55_000,
    })
  }, 60_000)

  test.runIf(process.platform === 'darwin')(
    'a standard stdio client reads a nine-megabyte draft and pages a larger note at one revision',
    async () => {
      // Arrange
      const { directory, controller } = await createFixture({ existing: false })
      const inlineText = '日'.repeat(750_000)
      const huge = '🌸' + '本'.repeat(930_000)
      await initializeDeviceWorkspace(join(directory, 'workspaces'), {
        categoryCount: 2,
        notes: { 1: inlineText, 2: huge },
        rowIds: { 2: ['00000000-0000-4000-8000-000000000232'] },
      })
      const { actionsFor, connect } = deviceMcpFixture(directory)
      onTestFinished(
        await startMcpOwner(directory, await actionsFor(controller)),
      )
      const client = await connect()
      const categoryId = categoryUuid(2)
      const read = async (args: Record<string, unknown>) =>
        client.callTool({ name: 'read_draft', arguments: args })

      // Act
      const full = await read({ categoryId: categoryUuid(1) })
      const refused = await read({ categoryId })
      const selected = await read({ textPage: { offset: 0, limit: 2 } })
      const first = await read({
        categoryId,
        textPage: { offset: 0, limit: 1 },
      })
      const page = CallToolResultSchema.parse(first).structuredContent
      const next = await read({
        categoryId: page?.categoryId,
        textPage: {
          offset: page?.nextOffset,
          limit: 2,
          expectedRevision: page?.revision,
        },
      })
      const last = await read({
        categoryId,
        textPage: { offset: huge.length - 1, expectedRevision: 0 },
      })
      const stale = await read({
        categoryId,
        textPage: { offset: 2, expectedRevision: 1 },
      })
      const missingRevision = await read({
        categoryId,
        textPage: { offset: 2 },
      })
      const missingCategory = await read({
        textPage: { offset: 2, expectedRevision: 0 },
      })
      const splitEmoji = await read({
        categoryId,
        textPage: { offset: 1, limit: 1, expectedRevision: 0 },
      })
      const [row] = DraftRowSchema.pick({ id: true })
        .array()
        .parse(page?.rowSpans)
      const edit = await client.callTool({
        name: 'edit_draft',
        arguments: {
          categoryId: page?.categoryId,
          baseRevision: page?.revision,
          rows: [{ id: row?.id, text: huge.slice(0, -1) + '語' }],
        },
      })
      const edited = await read({
        categoryId,
        textPage: { offset: 930_001, expectedRevision: 1 },
      })

      // Assert
      expect(full.structuredContent).toMatchObject({ text: inlineText })
      expect(full.structuredContent).not.toHaveProperty('rowSpans')
      expect(refused.structuredContent).toMatchObject({
        code: 'result-too-large',
        categoryId,
        revision: 0,
        nextAction: expect.stringContaining('textPage'),
      })
      expect(selected.structuredContent).toMatchObject({
        categoryId: categoryUuid(1),
        text: '日日',
        nextOffset: 2,
        revision: 0,
      })
      expect(first.structuredContent).toMatchObject({
        text: '🌸',
        nextOffset: 2,
        revision: 0,
        rowSpans: [
          {
            id: '00000000-0000-4000-8000-000000000232',
            startOffset: 0,
            endOffset: 930_002,
          },
        ],
      })
      expect(next.structuredContent).toMatchObject({
        text: '本本',
        nextOffset: 4,
      })
      expect(last.structuredContent).toMatchObject({
        text: '本',
        nextOffset: null,
      })
      expect(stale.structuredContent).toMatchObject({
        code: 'revision-conflict',
        currentRevision: 0,
      })
      for (const invalid of [missingRevision, missingCategory, splitEmoji]) {
        expect(invalid.isError).toBe(true)
        expect(invalid.structuredContent).toMatchObject({
          code: 'invalid-input',
          effect: 'none',
        })
      }
      expect(edit.structuredContent).toMatchObject({
        status: 'saved',
        revision: 1,
      })
      expect(edited.structuredContent).toMatchObject({
        text: '語',
        revision: 1,
        rowSpans: [{ id: '00000000-0000-4000-8000-000000000232' }],
      })
    },
    30_000,
  )

  test.runIf(process.platform === 'darwin')(
    'a large workspace can be saved byte-for-byte after an inline export refusal on the same stdio connection',
    async () => {
      // Arrange
      const { directory, controller } = await createFixture({ existing: false })
      const journal = '日'.repeat(6 * 1024 * 1024)
      await initializeDeviceWorkspace(join(directory, 'workspaces'), {
        notes: { 1: journal },
      })
      const { actionsFor, connect } = deviceMcpFixture(directory)
      const actions = await actionsFor(controller)
      const sessions = new Set<string>()
      const stop = await startMcpOwner(directory, {
        ...actions,
        call: async (session, name, args) => {
          sessions.add(session)
          return actions.call(session, name, args)
        },
      })
      onTestFinished(stop)
      const client = await connect()
      const expected = await controller.export(
        controller.getSnapshot().generation,
      )

      // Act
      const inline = await client.callTool({ name: 'export_workspace' })
      const path = join(directory, 'Exports', 'complete.json')
      await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
      const saved = await client.callTool({
        name: 'save_workspace_backup',
        arguments: { filename: 'complete.json' },
      })
      const categories = await client.callTool({ name: 'list_categories' })

      // Assert
      const actualBytes = Buffer.byteLength(
        JSON.stringify(mcpSuccess({ format: 'json', writing: expected })),
      )
      expect(actualBytes).toBeGreaterThan(32 * 1024 * 1024)
      expect(inline.isError).toBe(true)
      expect(inline.structuredContent).toMatchObject({
        code: 'result-too-large',
        effect: 'none',
        limitBytes: 10_481_664,
        resultBytes: actualBytes,
        backupBytes: Buffer.byteLength(expected),
        nextAction: expect.stringContaining('save_workspace_backup'),
      })
      expect(saved.structuredContent).toEqual({ path })
      expect((await readFile(path)).equals(Buffer.from(expected))).toBe(true)
      expect(expected.includes(journal)).toBe(true)
      expect(categories.isError).toBe(false)
      expect(sessions.size).toBe(1)
    },
    30_000,
  )

  test.runIf(process.platform === 'darwin')(
    'losing an implicit addition reply cannot claim the receipt of an earlier explicit category request',
    async () => {
      // Arrange
      const { directory, controller } = await createFixture({
        categoryNames: ['Work', 'Personal'],
      })
      const { actionsFor, connect } = deviceMcpFixture(directory)
      const actions = await actionsFor(controller)
      const operationId = '00000000-0000-4000-8000-000000000220'
      const title = 'Use the intended category'
      let additions = 0
      let replacement: (() => void) | undefined
      onTestFinished(() => replacement?.())
      const stop = await startMcpOwner(directory, {
        ...actions,
        call: async (session, name, args) => {
          const result = await actions.call(session, name, args)
          if (name === 'append_unfinished_task' && ++additions === 2) {
            stop()
            replacement = await startMcpOwner(directory, actions)
          }
          return result
        },
      })
      onTestFinished(stop)
      const client = await connect()
      const saved = await client.callTool({
        name: 'append_unfinished_task',
        arguments: { operationId, title, categoryId: categoryUuid(1) },
      })

      // Act
      const interrupted = await client.callTool({
        name: 'append_unfinished_task',
        arguments: { operationId, title },
      })
      const receipt = await client.callTool({
        name: 'get_task_addition_result',
        arguments: { operationId },
      })
      const exact = await client.callTool({
        name: 'get_task_addition_result',
        arguments: {
          operationId,
          original: { categoryId: categoryUuid(1), title },
        },
      })
      const conflict = await client.callTool({
        name: 'get_task_addition_result',
        arguments: { operationId, original: { title } },
      })

      // Assert
      expect(saved.isError).toBe(false)
      expect(interrupted.isError).toBe(true)
      expect(interrupted.structuredContent).toMatchObject({
        effect: 'unknown',
        operationId,
      })
      expect(receipt.structuredContent).toEqual(saved.structuredContent)
      expect(exact.structuredContent).toEqual(saved.structuredContent)
      expect(conflict.structuredContent).toMatchObject({
        code: 'command-conflict',
        effect: 'none',
      })
      expect(additions).toBe(2)
    },
  )

  test.runIf(process.platform === 'darwin')(
    'two independent stdio sessions read the note, add to the original category and recover the saved result after an app-owner restart',
    async () => {
      // Arrange
      const fixture = await createFixture({
        categoryNames: ['Work', 'Personal'],
      })
      const { directory, controller, options } = fixture
      const { actionsFor, connect } = deviceMcpFixture(directory)
      const close = await startMcpOwner(directory, await actionsFor(controller))
      cleanups.unshift(close)
      const first = await connect(),
        second = await connect()
      const operationId = '00000000-0000-4000-8000-000000000109'
      const work = categoryUuid(1),
        personal = categoryUuid(2)

      // Act
      const before = await first.callTool({ name: 'read_draft', arguments: {} })
      await second.callTool({
        name: 'select_category',
        arguments: { categoryId: personal },
      })
      const saved = await first.callTool({
        name: 'append_unfinished_task',
        arguments: {
          operationId,
          categoryId:
            CallToolResultSchema.parse(before).structuredContent?.categoryId,
          title: 'Send the invoice',
        },
      })
      await first.callTool({
        name: 'record_completed_task',
        arguments: { categoryId: work, title: 'Filed the report' },
      })
      const history = await first.callTool({
        name: 'list_completions',
        arguments: {},
      })
      await Promise.all([first.close(), second.close()])
      close()
      await controller.shutdown()
      const restarted = new OfflineEditorController(options)
      // Shut down the restarted controller before the shared fixture closes its workers and removes its files.
      cleanups.unshift(async () => {
        await restarted.shutdown()
      })
      const closeRestarted = await startMcpOwner(
        directory,
        await actionsFor(restarted),
      )
      cleanups.unshift(closeRestarted)
      const reconnected = await connect()
      const recovered = await reconnected.callTool({
        name: 'get_task_addition_result',
        arguments: { operationId },
      })
      const original = await reconnected.callTool({
        name: 'read_draft',
        arguments: { categoryId: work },
      })
      const other = await reconnected.callTool({
        name: 'read_draft',
        arguments: {},
      })

      // Assert
      expect(before.structuredContent).toMatchObject({
        categoryId: work,
        categoryPath: 'Work',
        text: 'Writing survives offline startup',
      })
      expect(saved.isError).toBe(false)
      expect(recovered.structuredContent).toEqual(saved.structuredContent)
      expect(CallToolResultSchema.parse(original).structuredContent?.text).toBe(
        'Writing survives offline startup\n- [ ] Send the invoice',
      )
      expect(other.structuredContent).toMatchObject({
        categoryId: personal,
        text: '',
      })
      expect(history.structuredContent).toMatchObject({
        scope: 'device',
        total: 1,
        entries: [{ title: 'Filed the report' }],
      })
    },
    30000,
  )
})

describe('MCP additions in the device workspace', () => {
  test('adding a task keeps pending typing in Work and a later category switch cannot redirect it to Personal', async () => {
    // Arrange
    const { controller } = await createFixture({
      categoryNames: ['Work', 'Personal'],
    })
    await controller.initialize()
    const work = categoryUuid(1),
      personal = categoryUuid(2)
    const operationId = '00000000-0000-4000-8000-000000000101'
    let pending = true
    const flush = vi.fn(async (generation: number) => {
      if (pending) {
        pending = false
        const { draft } = await controller.draft(generation, work)
        await controller.command(generation, {
          type: 'save',
          commandId: randomUUID(),
          categoryId: work,
          baseRevision: draft.revision,
          rows: [{ id: draft.rows[0]!.id, text: 'Typing still in the editor' }],
        })
      }
      return { saved: true, openNoteId: null }
    })
    const dispatch = createEditorDispatcher(controller, {
      saveTyped: flush,
    })
    // Act
    const before = await dispatch(parseMcpCall('read_draft', {}))
    await dispatch(parseMcpCall('select_category', { categoryId: personal }))
    const added = await dispatch(
      parseMcpCall('append_unfinished_task', {
        title: 'Send the invoice',
        operationId,
        categoryId: before.categoryId,
      }),
    )
    const after = await dispatch(
      parseMcpCall('read_draft', { categoryId: work }),
    )
    const elsewhere = await dispatch(parseMcpCall('read_draft', {}))
    // Assert
    expect(before).toMatchObject({
      text: 'Typing still in the editor',
      categoryId: work,
    })
    expect(added).toMatchObject({
      status: 'saved',
      categoryId: work,
      title: 'Send the invoice',
    })
    expect(after.text).toBe(
      'Typing still in the editor\n- [ ] Send the invoice',
    )
    expect(elsewhere.categoryId).toBe(personal)
    expect(elsewhere.text).not.toContain('Send the invoice')
  })

  test('two real worker writes preserve both intentions; reconnection returns the original category name and row', async () => {
    // Arrange
    const { controller } = await createFixture({
      categoryNames: ['Work', 'Personal'],
    })
    await controller.initialize()
    const makeClient = () =>
      createEditorDispatcher(controller, {
        saveTyped: async () => ({ saved: true, openNoteId: null }),
      })
    const first = makeClient(),
      second = makeClient(),
      categoryId = categoryUuid(2)
    const firstId = '00000000-0000-4000-8000-000000000102',
      secondId = '00000000-0000-4000-8000-000000000103'
    const add = (operationId: string) =>
      parseMcpCall('append_unfinished_task', {
        title: 'Repeated title',
        operationId,
        categoryId,
      })
    // Act
    const [firstSave, secondSave] = await Promise.all([
      first(add(firstId)),
      second(add(secondId)),
    ])
    await second(
      parseMcpCall('rename_category', { categoryId, name: 'Renamed' }),
    )
    const fresh = makeClient()
    const saved = await fresh(
      parseMcpCall('get_task_addition_result', { operationId: firstId }),
    )
    const replay = await fresh(add(firstId))
    const draft = await fresh(parseMcpCall('read_draft', { categoryId }))
    // Assert
    expect(saved).toEqual(firstSave)
    expect(replay).toEqual(firstSave)
    expect(firstSave.rowId).not.toBe(secondSave.rowId)
    expect(saved.categoryPath).toBe('Personal')
    expect(String(draft.text).split('- [ ] Repeated title').length - 1).toBe(2)
  })

  test('a failed typing flush leaves the saved draft unchanged and confirms no task addition', async () => {
    // Arrange
    const { controller } = await createFixture()
    await controller.initialize()
    const { generation } = controller.getSnapshot()
    const categoryId = categoryUuid(1)
    const before = await controller.draft(generation, categoryId)
    const flush = vi.fn(async () => ({ saved: false, openNoteId: null }))
    const dispatch = createEditorDispatcher(controller, {
      saveTyped: flush,
    })
    const operationId = '00000000-0000-4000-8000-000000000104'
    // Act / Assert
    await expect(
      dispatch(
        parseMcpCall('append_unfinished_task', {
          title: 'New task',
          operationId,
        }),
      ),
    ).rejects.toMatchObject({ code: 'flush-failed', effect: 'none' })
    expect(flush).toHaveBeenCalledTimes(2)
    await expect(
      dispatch(parseMcpCall('get_task_addition_result', { operationId })),
    ).rejects.toMatchObject({ code: 'result-unknown', effect: 'unknown' })
    expect(flush).toHaveBeenCalledTimes(2)
    expect(await controller.draft(generation, categoryId)).toEqual(before)
  })

  test('direct completion enters history once and leaves the unfinished draft untouched', async () => {
    // Arrange
    const { controller } = await createFixture()
    await controller.initialize()
    const dispatch = createEditorDispatcher(controller, {
      saveTyped: async () => ({ saved: true, openNoteId: null }),
    })
    const before = await dispatch(parseMcpCall('read_draft', {}))
    // Act
    const recorded = await dispatch(
      parseMcpCall('record_completed_task', { title: 'Already delivered' }),
    )
    const after = await dispatch(parseMcpCall('read_draft', {}))
    const undo = await controller.undoHistory(
      controller.getSnapshot().generation,
      0,
      10,
    )
    // Assert
    expect(after).toEqual(before)
    expect(undo.completions).toMatchObject([
      { id: recorded.completionId, title: 'Already delivered' },
    ])
  })
})

// Regression: after a deferred detach
// the editor kept showing a synced state while Settings said signed out.
test('after a sign-out whose detach was deferred the editor shows local-only sync', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  const realUpdate = fixture.registry.update.bind(fixture.registry)
  vi.spyOn(fixture.registry, 'update').mockImplementation(async (patch) => {
    if (Object.keys(patch).join() === 'attachedAccountId')
      throw new Error('disk full')
    return realUpdate(patch)
  })
  fixture.endLocalSession.mockResolvedValueOnce({
    status: 'signed-out-residual',
    code: 'SIGNOUT_RESIDUAL_COOKIE',
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  })

  // Act
  await fixture.controller.signOut()

  // Assert
  const snapshot = fixture.controller.getSnapshot()
  if (snapshot.phase !== 'ready') throw new Error('Expected a ready editor')
  expect(snapshot.sync.state).toBe('local-only')
})

// Regression: Connect used the prompt
// it read before its worker calls and attached that account after a newer sign-in replaced it.
test('Connect attaches nothing when a newer sign-in replaced the prompt while it was preparing', async () => {
  // Arrange
  const fixture = await createFixture()
  await fixture.controller.initialize()
  await fixture.controller.authenticated('account-a')
  const realCall = WorkspaceWorkerClient.prototype.call
  const totalAsked = vi.fn()
  const totalGate = deferred()
  const callSpy = vi
    .spyOn(WorkspaceWorkerClient.prototype, 'call')
    .mockImplementation(async function (
      this: WorkspaceWorkerClient,
      type,
      input,
    ) {
      if (type === 'pendingTotal') {
        totalAsked()
        await totalGate.promise
      }
      return realCall.call(this, type, input)
    })
  onTestFinished(() => callSpy.mockRestore())
  const connecting = fixture.controller.connect(
    pendingPromptId(fixture.controller),
  )
  await waitForState(() => expect(totalAsked).toHaveBeenCalledOnce())
  fixture.broker.acquire.mockImplementation(
    async (expectedAccountId, generation) => ({
      status: 'ready',
      credential: {
        status: 'ready',
        requestId: randomUUID(),
        expectedAccountId,
        generation,
        accountId: 'account-b',
        token: 'test-token',
      },
    }),
  )
  fixture.transport.whoami.mockImplementation(async () => ({
    clerkId: 'account-b',
    email: 'b@example.com',
  }))
  await fixture.controller.authenticated('account-b')

  // Act
  totalGate.resolve()
  const connected = await connecting

  // Assert
  expect(connected).toBe(false)
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: null,
    pendingConnect: { accountId: 'account-b' },
  })
})

// Regression: a sign-in made after
// the sweep, while the final detach was being saved, was dropped as part of the ended session.
test('a sign-in made after the sign-out sweep is kept while the final detach is being saved', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  const detachSaved = deferred()
  const realUpdate = fixture.registry.update.bind(fixture.registry)
  const finalWrite = vi.fn()
  vi.spyOn(fixture.registry, 'update').mockImplementation(async (patch) => {
    if (patch.signOutPending === false && patch.attachedAccountId === null) {
      finalWrite()
      await detachSaved.promise
    }
    return realUpdate(patch)
  })
  const signingOut = fixture.controller.signOut()
  await waitForState(() => expect(finalWrite).toHaveBeenCalledOnce())

  // Act
  const signingIn = fixture.controller.authenticated('account-a')
  detachSaved.resolve()
  const [result] = await Promise.all([signingOut, signingIn])

  // Assert
  expect(result).toEqual({ status: 'signed-out' })
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: 'account-a',
    signOutPending: false,
  })
})

// Regression: quitting did not wait for
// a sign-out in flight, so the app could exit before its journal reached disk.
test('quitting during a sign-out waits until that sign-out has finished', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  const journalSaved = deferred()
  const realUpdate = fixture.registry.update.bind(fixture.registry)
  const journalWrite = vi.fn()
  vi.spyOn(fixture.registry, 'update').mockImplementation(async (patch) => {
    if (patch.signOutPending === true) {
      journalWrite()
      await journalSaved.promise
    }
    return realUpdate(patch)
  })
  const signingOut = fixture.controller.signOut()
  await waitForState(() => expect(journalWrite).toHaveBeenCalledOnce())
  const quitFinished = vi.fn()

  // Act
  const quitting = fixture.controller.shutdown().then(quitFinished)
  await new Promise((resolve) => setTimeout(resolve, 20))
  const quitBeforeJournal = quitFinished.mock.calls.length
  journalSaved.resolve()
  await Promise.all([signingOut, quitting])

  // Assert
  expect(quitBeforeJournal).toBe(0)
  expect(quitFinished).toHaveBeenCalledWith(true)
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: null,
    signOutPending: false,
  })
})

// Regression: a sign-out
// cancelled by a failed journal write still invalidated a sign-in that had arrived before it.
test('a sign-in queued before a sign-out whose journal write fails still attaches', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a' })
  await fixture.controller.initialize()
  const identityReply = deferred()
  fixture.transport.whoami.mockImplementationOnce(async () => {
    await identityReply.promise
    return { clerkId: 'account-a', email: null }
  })
  const signingIn = fixture.controller.authenticated('account-a')
  await waitForState(() =>
    expect(fixture.transport.whoami).toHaveBeenCalledOnce(),
  )
  const realUpdate = fixture.registry.update.bind(fixture.registry)
  vi.spyOn(fixture.registry, 'update').mockImplementation(async (patch) => {
    if (patch.signOutPending === true) throw new Error('disk full')
    return realUpdate(patch)
  })

  // Act
  const result = await fixture.controller.signOut()
  identityReply.resolve()
  await signingIn

  // Assert
  expect(result).toMatchObject({ status: 'flush-failed' })
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: 'account-a',
    signOutPending: false,
  })
})

// Regression: a sign-in for another
// account right after Connect, before the binding existed, left one account attached and the other
// account's Connect prompt showing.
test('another account signing in right after Connect, before the binding exists, detaches and offers it Connect', async () => {
  // Arrange
  const fixture = await createFixture()
  await fixture.controller.initialize()
  fixture.transport.bootstrap.mockImplementation(
    async () => new Promise<never>(() => undefined),
  )
  await fixture.controller.authenticated('account-a')
  await fixture.controller.connect(pendingPromptId(fixture.controller))
  // The identity check asks with no expected account; a woken sync loop asks for account-a.
  fixture.broker.acquire.mockImplementation(
    async (expectedAccountId, generation) => ({
      status: 'ready',
      credential: {
        status: 'ready',
        requestId: randomUUID(),
        expectedAccountId,
        generation,
        accountId: expectedAccountId ?? 'account-b',
        token: 'test-token',
      },
    }),
  )
  fixture.transport.whoami.mockImplementation(async () => ({
    clerkId: 'account-b',
    email: 'b@example.com',
  }))

  // Act
  await fixture.controller.authenticated('account-b')

  // Assert
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: null,
    pendingConnect: { accountId: 'account-b' },
  })
  expect(fixture.controller.accountStatus().pendingConnect).toMatchObject({
    displayEmail: 'b@example.com',
  })
})

// Regression: Clear again during a
// sign-out cancelled by a failed save returned that flush-failed and swept nothing.
test('Clear again during a sign-out that fails to save still clears the leftover sign-in data', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  fixture.endLocalSession.mockResolvedValueOnce({
    status: 'signed-out-residual',
    code: 'SIGNOUT_RESIDUAL_COOKIE',
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  })
  await fixture.controller.signOut()
  const flushed = deferred()
  fixture.requestFlush.mockImplementationOnce(async () => {
    await flushed.promise
    return false
  })
  const signingOut = fixture.controller.signOut()

  // Act
  const clearing = fixture.controller.clearAgain()
  flushed.resolve()
  const [, cleared] = await Promise.all([signingOut, clearing])

  // Assert
  expect(cleared).toEqual({ status: 'signed-out' })
  expect(fixture.endLocalSession).toHaveBeenCalledTimes(2)
  expect((await fixture.registry.read()).signOutPending).toBe(false)
})

// Regression: a sweep that threw rejected the
// sign-out, so Settings showed neither the cleanup note nor Clear again.
test('a session sweep that throws ends in the residual result with the journal kept for Clear again', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  fixture.endLocalSession.mockRejectedValueOnce(
    new Error('cookies unavailable'),
  )

  // Act
  const result = await fixture.controller.signOut()

  // Assert
  expect(result).toEqual({
    status: 'signed-out-residual',
    code: 'SIGNOUT_RESIDUAL_COOKIE',
    cookieNames: [],
    domains: [],
  })
  expect((await fixture.registry.read()).signOutPending).toBe(true)
  expect(fixture.log).toHaveBeenCalledWith('SIGNOUT_SWEEP_FAILED')
})

// Regression: the sign-out flush left the
// open editor's exit barrier set, so writing stayed disabled after a Settings sign-out.
test('signing out releases the open editor once its writing is saved, so editing continues', async () => {
  // Arrange
  const releaseEditorBarrier = vi.fn()
  const fixture = await createFixture({
    bound: 'account-a',
    attached: true,
    override: { releaseEditorBarrier },
  })
  await fixture.controller.initialize()

  // Act
  await fixture.controller.signOut()

  // Assert
  expect(releaseEditorBarrier).toHaveBeenCalledOnce()
})

test('sign-out completes offline with unsent operations, keeps the editor ready and the binding untouched', async () => {
  // Arrange
  const transport = createTransport({ clerkId: 'account-a', email: null })
  transport.bootstrap.mockRejectedValue(new Error('network down'))
  const fixture = await createFixture({
    bound: 'account-a',
    attached: true,
    transport,
  })
  fixture.broker.revoke.mockResolvedValue('skipped')
  await fixture.controller.initialize()
  await completeOneLine(fixture.controller)
  const before = await readDevice(fixture.workspaces)

  // Act
  const result = await fixture.controller.signOut()

  // Assert
  expect(result).toEqual({ status: 'signed-out' })
  const after = await readDevice(fixture.workspaces)
  expect(Object.keys(after.outbox)).toEqual(Object.keys(before.outbox))
  expect(after.binding).toEqual(before.binding)
  expect(fixture.controller.getSnapshot()).toMatchObject({
    phase: 'ready',
    sync: { state: 'local-only', waitingCount: 1 },
  })
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: null,
    signOutPending: false,
  })
  expect(fixture.log).toHaveBeenCalledWith('SIGNOUT_REMOTE_REVOKE_SKIPPED')
})

test('sign-out runs flush, journal, revoke and local session end in that order', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  const order: string[] = []
  fixture.requestFlush.mockImplementation(async () => {
    order.push('flush')
    return true
  })
  fixture.broker.revoke.mockImplementation(async () => {
    order.push(
      `revoke journal=${(await fixture.registry.read()).signOutPending}`,
    )
    return 'revoked'
  })
  fixture.endLocalSession.mockImplementation(async () => {
    order.push('end-session')
    return { status: 'signed-out' }
  })
  await fixture.controller.initialize()

  // Act
  await fixture.controller.signOut()

  // Assert
  expect(order).toEqual(['flush', 'revoke journal=true', 'end-session'])
})

test('a failed disk flush cancels sign-out without any side effect', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  fixture.requestFlush.mockResolvedValue(false)

  // Act
  const result = await fixture.controller.signOut()

  // Assert
  expect(result).toEqual({
    status: 'flush-failed',
    code: 'SIGNOUT_FLUSH_FAILED',
  })
  expect(fixture.endLocalSession).not.toHaveBeenCalled()
  expect(await fixture.registry.read()).toMatchObject({
    attachedAccountId: 'account-a',
    signOutPending: false,
  })
  expect(fixture.log).toHaveBeenCalledWith('SIGNOUT_FLUSH_FAILED')
})

test('a residual cookie keeps the journal set and Clear again finishes it', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  const residual = {
    status: 'signed-out-residual' as const,
    code: 'SIGNOUT_RESIDUAL_COOKIE' as const,
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  }
  fixture.endLocalSession.mockResolvedValueOnce(residual)

  // Act
  const first = await fixture.controller.signOut()
  const journalAfterResidual = (await fixture.registry.read()).signOutPending
  const second = await fixture.controller.clearAgain()

  // Assert
  expect(first).toEqual(residual)
  expect(journalAfterResidual).toBe(true)
  expect(second).toEqual({ status: 'signed-out' })
  expect((await fixture.registry.read()).signOutPending).toBe(false)
})

// Regression: a deferred detach plus a residual sweep
// left the signed-out Mac reported as attached.
test('a sign-out whose detach write fails and whose sweep is residual never reports the Mac as attached', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()
  const realUpdate = fixture.registry.update.bind(fixture.registry)
  vi.spyOn(fixture.registry, 'update').mockImplementation(async (patch) => {
    if (Object.keys(patch).join() === 'attachedAccountId')
      throw new Error('disk full')
    return realUpdate(patch)
  })
  fixture.endLocalSession.mockResolvedValueOnce({
    status: 'signed-out-residual',
    code: 'SIGNOUT_RESIDUAL_COOKIE',
    cookieNames: ['__session'],
    domains: ['corelive.app'],
  })

  // Act
  const result = await fixture.controller.signOut()

  // Assert
  expect(result.status).toBe('signed-out-residual')
  expect(fixture.controller.accountStatus().state).toBe('signed-out')
  expect(fixture.log).toHaveBeenCalledWith('SIGNOUT_DETACH_DEFERRED')
})

test('a crash after detach is finished at the next launch before any attach, and a lingering session does not re-attach', async () => {
  // Arrange
  const fixture = await createFixture({
    bound: 'account-a',
    signOutPending: true,
  })

  // Act
  await fixture.controller.initialize()

  // Assert
  expect(fixture.endLocalSession).toHaveBeenCalledOnce()
  expect((await fixture.registry.read()).signOutPending).toBe(false)
  expect(fixture.broker.acquire).not.toHaveBeenCalled()
  expect(syncCalls(fixture.transport)).toBe(0)
  expect(fixture.controller.getSnapshot()).toMatchObject({
    phase: 'ready',
    sync: { state: 'local-only' },
  })
})

test.each(['settling', 'never-settling'] as const)(
  'signing out during an in-flight batch with a %s request leaves the operation uncertain for the bound account',
  async (kind) => {
    // Arrange
    const transport = createTransport({ clerkId: 'account-a', email: null })
    transport.apply.mockImplementation(
      async (_input, signal) =>
        new Promise((_resolve, reject) => {
          if (kind === 'settling')
            signal?.addEventListener('abort', () =>
              reject(new Error('aborted')),
            )
        }),
    )
    const fixture = await createFixture({
      bound: 'account-a',
      attached: true,
      transport,
    })
    await fixture.controller.initialize()
    await completeOneLine(fixture.controller)
    await waitForState(() => expect(transport.apply).toHaveBeenCalledOnce())

    // Act
    const result = await fixture.controller.signOut()

    // Assert
    expect(result).toEqual({ status: 'signed-out' })
    const state = await readDevice(fixture.workspaces)
    expect(Object.values(state.outbox).map((entry) => entry.state)).toEqual([
      'sent',
    ])
    expect(state.binding?.accountId).toBe('account-a')
  },
)

test('an expired session of the attached account asks to sign in to sync, but a deliberate sign-out never does', async () => {
  // Arrange
  const fixture = await createFixture({ bound: 'account-a', attached: true })
  await fixture.controller.initialize()

  // Act
  fixture.controller.sessionUnavailable()
  const expired = fixture.controller.getSnapshot()
  await fixture.controller.signOut()
  const signedOut = fixture.controller.getSnapshot()

  // Assert
  expect(expired).toMatchObject({ sync: { state: 'sign-in-to-sync' } })
  expect(signedOut).toMatchObject({ sync: { state: 'local-only' } })
})

test('signing out while another account is signed in leaves the binding, outbox and last sync time untouched', async () => {
  // Arrange
  const fixture = await createFixture({
    bound: 'account-a',
    identity: { clerkId: 'account-b', email: 'b@example.com' },
  })
  await fixture.controller.initialize()
  await completeOneLine(fixture.controller)
  await fixture.controller.authenticated('account-b')
  const before = await readDevice(fixture.workspaces)

  // Act
  await fixture.controller.signOut()

  // Assert
  const after = await readDevice(fixture.workspaces)
  expect(after.binding).toEqual(before.binding)
  expect(after.outbox).toEqual(before.outbox)
  expect(fixture.controller.accountStatus().state).toBe('signed-out')
})

// Value: protects=the note during a quit; fails_when=nobody can tell that the notes are closing, or a refused quit keeps the note closed for typing; no_claim=what LiveEditor does with it, which OfflineEditorIPC covers.
test('a quit is known from its start, and a refused one is over', async () => {
  // Arrange
  const { controller, requestFlush } = await createFixture()
  await controller.initialize()
  const seen: boolean[] = []
  requestFlush.mockImplementation(async () => {
    seen.push(controller.isShuttingDown)
    return seen.length > 1
  })

  // Act
  const isRefusedOver = !(await controller.shutdown())
  seen.push(controller.isShuttingDown)
  await controller.shutdown()

  // Assert
  expect(isRefusedOver).toBe(true)
  expect(seen).toEqual([true, false, true])
  expect(controller.isShuttingDown).toBe(true)
})
