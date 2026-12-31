import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type {
  OfflineEditorAPI,
  OfflineFlushRequest,
} from '@corelive/desktop-contract/offline-editor-api'
import type {
  OfflineEditorSnapshot,
  OfflineSyncStatus,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { afterEach, expect, test, vi } from 'vitest'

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
const CATEGORY_ONE = categoryUuid(1)
const CATEGORY_TWO = categoryUuid(2)
const LOCAL_ONLY_SYNC: OfflineSyncStatus = {
  state: 'local-only',
  waitingCount: 0,
  lastSyncedAt: null,
  boundEmail: null,
}
const SIGN_IN_SYNC: OfflineSyncStatus = {
  ...LOCAL_ONLY_SYNC,
  state: 'sign-in-to-sync',
}

/** Runs the renderer store against the real durable worker and the native event-before-reply contract.
 * Only delivery timing is synthetic; no Electron window or real account is touched.
 * @example const fixture = await createFixture('First\nSecond')
 */
async function createFixture(
  text = 'First\nSecond',
  clear = false,
  removedCategories: number[] = [],
) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-editor-store-'))
  await initializeDeviceWorkspace(directory, {
    categoryCount: 2,
    notes: { 1: text, 2: 'Destination writing' },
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
  const apply: OfflineEditorAPI['command'] = async (generation, command) => {
    if (generation !== snapshot.generation || snapshot.phase !== 'ready')
      return { ok: false, reason: 'account-changed' }
    try {
      const { writtenDraft, ...view } = await worker.call('command', command)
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
  const host: OfflineEditorAPI = {
    version: 1,
    snapshot: async () => snapshot,
    command,
    draft: async (_generation, categoryId) =>
      worker.call('draft', { categoryId }),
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
    let release: (() => void) | undefined
    command.mockImplementationOnce(async (generation, input) => {
      const result = await apply(generation, input)
      if (input.type === kind)
        await new Promise<void>((resolve) => {
          release = resolve
        })
      return result
    })
    return {
      ready: async (): Promise<void> =>
        vi.waitFor(() => expect(release).toBeDefined()),
      release: () => release?.(),
    }
  }
  return {
    store,
    worker,
    host,
    command,
    apply,
    hold,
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
        })
    },
    shown: (requestId?: string): void => {
      for (const listener of shownListeners) listener(requestId)
    },
  }
}

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

test.each(['older', 'status', 'revision', 'recovery', 'opening'] as const)(
  'initial reading preserves the latest %s publication without allowing premature writing',
  async (ordering) => {
    // Arrange
    const fixture = await createFixture('Original writing')
    const baseline = await fixture.host.snapshot()
    if (baseline.phase !== 'ready') throw new Error('Workspace not prepared')
    const initial: OfflineEditorSnapshot =
      ordering === 'opening'
        ? { phase: 'opening', generation: 0, sequence: 10 }
        : { ...baseline, sequence: 10 }
    const delivered: OfflineEditorSnapshot =
      ordering === 'recovery'
        ? { phase: 'recovery', generation: 1, sequence: 11 }
        : {
            ...baseline,
            sequence: ordering === 'older' ? 9 : 11,
            sync: SIGN_IN_SYNC,
            workspace:
              ordering === 'revision'
                ? {
                    ...baseline.workspace,
                    revision: baseline.workspace.revision + 1,
                    draft: {
                      ...baseline.workspace.draft,
                      revision: baseline.workspace.draft.revision + 1,
                      rows: [{ id: 'new-row', text: 'Newer writing' }],
                    },
                  }
                : baseline.workspace,
          }
    let release!: () => void
    vi.spyOn(fixture.host, 'snapshot').mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return initial
    })

    // Act: delivery and the invoke reply are independently delayed.
    const connecting = fixture.store.connect()
    try {
      fixture.publish(delivered)
      expect(fixture.store.getSnapshot().main.phase).toBe('opening')
      fixture.store.edit('An early edit must not replace accepted writing')
      expect(fixture.store.getSnapshot().text).toBe('')
      await expect(fixture.store.flush()).resolves.toBe(false)
    } finally {
      release()
      await connecting
    }

    // Assert: the authoritative publication order wins, including unchanged disk revisions.
    const current = fixture.store.getSnapshot()
    if (ordering === 'recovery') {
      expect(current.main.phase).toBe('recovery')
      expect(current.text).toBe('')
    } else {
      expect(current.main).toMatchObject({
        phase: 'ready',
        sync: ordering === 'older' ? LOCAL_ONLY_SYNC : SIGN_IN_SYNC,
      })
      expect(current.text).toBe(
        ordering === 'revision' ? 'Newer writing' : 'Original writing',
      )
    }
    fixture.publish({ ...baseline, sequence: 8 })
    expect(fixture.store.getSnapshot()).toEqual(current)
    expect(fixture.command).not.toHaveBeenCalled()
  },
)

test.each(['before', 'after', 'after-failure'] as const)(
  'reconnecting preserves its loading or recovery screen when a save reply arrives %s initial reading',
  async (ordering) => {
    // Arrange: keep the real durable write separate from delivery of its reply.
    const fixture = await createFixture('Original writing')
    fixture.store.edit('Saved writing')
    const delivery = fixture.hold('save')
    const saving = fixture.store.flush()
    await delivery.ready()
    const saved = await fixture.host.snapshot()
    let release!: () => void
    vi.spyOn(fixture.host, 'snapshot').mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      if (ordering === 'after-failure')
        throw new Error('Initial reading is unavailable')
      return saved
    })

    // Act: a reconnect retains command settlement without trusting it as initial authority.
    const connecting = fixture.store.connect()
    try {
      if (ordering !== 'before') {
        release()
        await connecting
      }
      delivery.release()
      await expect(saving).resolves.toBe(true)

      // Assert: the old reply cannot bypass an unresolved or failed initial read.
      if (ordering !== 'after') {
        expect(fixture.store.getSnapshot().main.phase).toBe(
          ordering === 'before' ? 'opening' : 'recovery',
        )
        fixture.store.edit('This input must stay blocked')
        expect(fixture.store.getSnapshot().text).toBe('')
        await expect(fixture.store.completeAt(0)).resolves.toBe(false)
      }
    } finally {
      release()
      delivery.release()
      await Promise.allSettled([connecting, saving])
    }
    if (ordering === 'after-failure') await fixture.store.connect()
    expect(fixture.store.getSnapshot()).toMatchObject({
      main: { phase: 'ready' },
      text: 'Saved writing',
      save: 'saved',
    })
    expect(
      (await fixture.worker.call('open', null)).draft.rows.map(
        (row) => row.text,
      ),
    ).toEqual(['Saved writing'])
  },
)

test.each([
  ['storage-failed', 'pending'],
  ['storage-failed', 'uncertain'],
  ['storage-failed', 'recovery'],
  ['worker-unavailable', 'pending'],
  ['worker-unavailable', 'uncertain'],
  ['worker-unavailable', 'recovery'],
  ['invalid-reply', 'pending'],
  ['invalid-reply', 'uncertain'],
  ['invalid-reply', 'recovery'],
  ['timeout', 'pending'],
  ['timeout', 'uncertain'],
  ['timeout', 'recovery'],
] as const)(
  'reconnecting after %s during %s exposes retained writing, Copy and a durable retry',
  async (failure, ordering) => {
    // Arrange: retain an unsaved command while independently controlling its response.
    const fixture = await createFixture('Original writing')
    let started!: () => void
    const commandStarted = new Promise<void>((resolve) => {
      started = resolve
    })
    let release!: () => void
    fixture.command.mockImplementationOnce(
      async () =>
        new Promise((resolve) => {
          release = (): void =>
            resolve({
              ok: false,
              reason: failure === 'timeout' ? 'storage-failed' : failure,
            })
          started()
        }),
    )
    if (failure === 'timeout')
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      fixture.store.edit('Unsaved 日本語\nSecond line')
      const saving = fixture.store.flush()
      await commandStarted

      // Act: the guarded snapshot may arrive before, after, or following a failed initial read.
      if (ordering === 'recovery') {
        vi.spyOn(fixture.host, 'snapshot').mockRejectedValueOnce(
          new Error('Initial reading is unavailable'),
        )
        await fixture.store.connect()
        expect(fixture.store.getSnapshot().main.phase).toBe('recovery')
      } else if (ordering === 'pending') await fixture.store.connect()
      if (failure === 'timeout') await vi.advanceTimersByTimeAsync(12000)
      else release()
      await expect(saving).resolves.toBe(false)
      if (ordering !== 'pending') await fixture.store.connect()

      // Assert: uncertainty preserves command identity without hiding its recovery actions.
      expect(fixture.store.getSnapshot()).toMatchObject({
        main: { phase: 'ready' },
        text: 'Unsaved 日本語\nSecond line',
        save: 'failed',
      })
      await expect(fixture.store.copyWriting()).resolves.toBe(true)
      expect(fixture.copyWriting).toHaveBeenCalledWith(
        0,
        'Unsaved 日本語\nSecond line',
      )
      vi.useRealTimers()
      await expect(fixture.store.retry()).resolves.toBe(true)
      expect(fixture.command.mock.calls[1]?.[1].commandId).toBe(
        fixture.command.mock.calls[0]?.[1].commandId,
      )
      expect(fixture.store.getSnapshot()).toMatchObject({
        main: { phase: 'ready' },
        text: 'Unsaved 日本語\nSecond line',
        save: 'saved',
      })
      expect(
        (await fixture.worker.call('open', null)).draft.rows.map(
          (row) => row.text,
        ),
      ).toEqual(['Unsaved 日本語', 'Second line'])
    } finally {
      release?.()
      vi.useRealTimers()
    }
  },
)

test('later typing stays dirty through an older save acknowledgement and is included in the final flush', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.store.edit('First edited\nSecond', { start: 5, end: 5 })
  const first = fixture.hold('save')
  const saving = fixture.store.flush()
  await first.ready()

  // Act
  fixture.store.edit('First edited\nSecond\nLater input', {
    start: 19,
    end: 19,
  })
  const second = fixture.hold('save')
  first.release()
  await second.ready()

  // Assert
  expect(fixture.store.getSnapshot()).toMatchObject({
    text: 'First edited\nSecond\nLater input',
    save: 'saving',
  })
  second.release()
  await expect(saving).resolves.toBe(true)
  expect(fixture.store.getSnapshot().save).toBe('saved')
  expect(
    (await fixture.worker.call('open', null)).draft.rows.map((row) => row.text),
  ).toEqual(['First edited', 'Second', 'Later input'])
})

test('a shortening acknowledgement cannot reject newer typing within the preserved large draft allowance', async () => {
  // Arrange
  const fixture = await createFixture('a'.repeat(60000))
  fixture.store.edit('a'.repeat(55000))
  const delivery = fixture.hold('save')
  const saving = fixture.store.flush()
  await delivery.ready()

  // Act
  fixture.store.edit('b'.repeat(60000))
  delivery.release()

  // Assert
  await expect(saving).resolves.toBe(true)
  expect(fixture.store.getSnapshot()).toMatchObject({
    text: 'b'.repeat(60000),
    save: 'saved',
  })
  expect((await fixture.worker.call('open', null)).draft).toMatchObject({
    inputLimit: 60000,
    rows: [{ text: 'b'.repeat(60000) }],
  })
})

test('a definite rejected save exposes exact Copy writing and blocks exit until a fresh corrected retry succeeds', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.store.edit('x'.repeat(51001))

  // Act
  fixture.requestFlush()
  await vi.waitFor(() => expect(fixture.replyFlush).toHaveBeenCalled())
  await fixture.store.copyWriting()

  // Assert
  expect(fixture.replyFlush.mock.calls[0]?.[1]).toBe(false)
  expect(fixture.store.getSnapshot().save).toBe('failed')
  expect(fixture.copyWriting).toHaveBeenCalledWith(0, 'x'.repeat(51001))
  fixture.store.edit('Corrected')
  await expect(fixture.store.retry()).resolves.toBe(true)
  expect(fixture.store.getSnapshot()).toMatchObject({
    text: 'Corrected',
    save: 'saved',
  })
  expect(fixture.command.mock.calls[1]?.[1].commandId).not.toBe(
    fixture.command.mock.calls[0]?.[1].commandId,
  )
})

test('an exhausted save conflict offers writing recovery while an Undo with no record leaves saved writing saved', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.command.mockResolvedValue({ ok: false, reason: 'revision-conflict' })
  fixture.store.edit('Changed')

  // Act / Assert
  await expect(fixture.store.flush()).resolves.toBe(false)
  expect(fixture.store.getSnapshot()).toMatchObject({
    save: 'failed',
    error: 'Could not save writing on this Mac. Retry or copy your writing.',
  })
  fixture.command.mockImplementation(fixture.apply)
  await expect(fixture.store.retry()).resolves.toBe(true)
  fixture.command.mockResolvedValue({ ok: false, reason: 'record-unavailable' })
  await expect(
    fixture.store.command({
      type: 'undo',
      commandId: randomUUID(),
      completionId: randomUUID(),
    }),
  ).resolves.toBe(false)
  expect(fixture.store.getSnapshot()).toMatchObject({
    save: 'saved',
    error:
      'This completion is not on this Mac any more. Your writing is still saved.',
  })
})

test('a completion response cannot overwrite a later rewrite and Undo restores the captured text beside it', async () => {
  // Arrange
  const fixture = await createFixture()
  const delivery = fixture.hold('complete')
  const completing = fixture.store.completeAt(2)
  await delivery.ready()

  // Act
  fixture.store.edit('Rewritten\nSecond', { start: 0, end: 5 })
  delivery.release()
  await completing
  const id = fixture.store.getSnapshot().notice!.id
  await fixture.store.flush()
  await fixture.store.command({
    type: 'undo',
    commandId: randomUUID(),
    completionId: id,
  })

  // Assert
  expect(fixture.store.getSnapshot().text).toBe('First\nRewritten\nSecond')
  expect(
    (await fixture.worker.call('open', null)).draft.rows.map((row) => row.text),
  ).toEqual(['First', 'Rewritten', 'Second'])
})

test('an identical checked line inserted before a completion does not steal its Undo identity', async () => {
  // Arrange
  const fixture = await createFixture('Same\nLater')
  await fixture.store.completeAt(1)
  const id = fixture.store.getSnapshot().notice!.id

  // Act
  fixture.store.edit('- [x] Same\n- [x] Same\nLater', { start: 0, end: 0 })
  await fixture.store.command({
    type: 'undo',
    commandId: randomUUID(),
    completionId: id,
  })

  // Assert
  expect(fixture.store.getSnapshot().text).toBe('- [x] Same\nSame\nLater')
})

test('clear-on-complete and success feedback wait for the durable acknowledgement', async () => {
  // Arrange
  const fixture = await createFixture('First\nSecond', true)
  const delivery = fixture.hold('complete')

  // Act
  const completing = fixture.store.completeAt(1)
  await delivery.ready()

  // Assert
  expect(fixture.store.getSnapshot().text).toBe('First\nSecond')
  expect(fixture.store.getSnapshot().notice).toBeNull()
  delivery.release()
  await expect(completing).resolves.toBe(true)
  expect(fixture.store.getSnapshot().text).toBe('Second')
  expect(fixture.store.getSnapshot().notice).toMatchObject({ title: 'First' })
})

test('retry after a lost completion reply reuses its command identity and never creates another completion', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.command.mockImplementationOnce(async (generation, command) => {
    await fixture.apply(generation, command)
    throw new Error('Lost reply')
  })

  // Act
  await expect(fixture.store.completeAt(1)).resolves.toBe(false)
  expect(fixture.store.getSnapshot().save).toBe('failed')
  await expect(fixture.store.retry()).resolves.toBe(true)

  // Assert
  const creates = fixture.command.mock.calls.filter(
    ([, command]) => command.type === 'complete',
  )
  expect(creates).toHaveLength(2)
  expect(creates[1]?.[1]).toEqual(creates[0]?.[1])
  expect((await fixture.worker.call('open', null)).pendingCount).toBe(1)
  expect(fixture.store.getSnapshot().text).toBe('- [x] First\nSecond')
})

test('a native exit receives failure when saving fails and Copy writing retains the exact live text', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.command.mockResolvedValue({ ok: false, reason: 'storage-failed' })
  fixture.store.edit('  Unsaved 日本語\n\n', { start: 0, end: 12 })

  // Act
  fixture.requestFlush()
  await vi.waitFor(() => expect(fixture.replyFlush).toHaveBeenCalled())
  await fixture.store.copyWriting()

  // Assert
  expect(fixture.replyFlush.mock.calls[0]?.[1]).toBe(false)
  expect(fixture.store.getSnapshot()).toMatchObject({
    save: 'failed',
    exitPending: false,
    text: '  Unsaved 日本語\n\n',
  })
  expect(fixture.copyWriting).toHaveBeenCalledWith(0, '  Unsaved 日本語\n\n')
})

test('a late acknowledgement from a previous workspace owner cannot restore its text or success toast into a new owner', async () => {
  // Arrange
  const fixture = await createFixture()
  const delivery = fixture.hold('complete')
  const completing = fixture.store.completeAt(1)
  await delivery.ready()
  const first = await fixture.worker.call('open', null)

  // Act
  fixture.publish({ phase: 'opening', generation: 1 })
  expect(fixture.store.getSnapshot().text).toBe('')
  fixture.publish({
    phase: 'ready',
    generation: 2,
    sync: LOCAL_ONLY_SYNC,
    workspace: {
      ...first,
      ownerId: 'account-b',
      recentUndo: [],
      eligibleUndoCount: 0,
      draft: {
        revision: 0,
        rows: [{ id: randomUUID(), text: 'Other owner writing' }],
      },
    },
  })
  delivery.release()
  await completing

  // Assert
  expect(fixture.store.getSnapshot().text).toBe('Other owner writing')
  expect(fixture.store.getSnapshot().notice).toBeNull()
  expect(JSON.stringify(fixture.store.getSnapshot())).not.toContain('First')
})

test('selecting another category never transplants late source edits into the destination', async () => {
  // Arrange
  const fixture = await createFixture()
  const delivery = fixture.hold('select')
  const selecting = fixture.store.command({
    type: 'select',
    commandId: randomUUID(),
    categoryId: CATEGORY_TWO,
  })
  await delivery.ready()

  // Act
  fixture.store.edit('Source edited while saving\nSecond', { start: 0, end: 5 })
  delivery.release()
  await selecting
  await fixture.store.flush()

  // Assert
  expect(fixture.store.getSnapshot().text).toBe('Destination writing')
  expect(
    (
      await fixture.worker.call('draft', { categoryId: CATEGORY_ONE })
    ).draft.rows.map((row) => row.text),
  ).toEqual(['Source edited while saving', 'Second'])
  expect(
    (
      await fixture.worker.call('draft', { categoryId: CATEGORY_TWO })
    ).draft.rows.map((row) => row.text),
  ).toEqual(['Destination writing'])
})

test('a confirmed category move retains destination writing and late edits to the source', async () => {
  // Arrange
  const fixture = await createFixture('First\nSecond', false, [1])
  const delivery = fixture.hold('moveCategory')
  const moving = fixture.store.command({
    type: 'moveCategory',
    commandId: randomUUID(),
    sourceId: CATEGORY_ONE,
    destinationId: CATEGORY_TWO,
  })
  await delivery.ready()

  // Act
  fixture.store.edit('Edited source\nSecond', { start: 0, end: 5 })
  delivery.release()
  await moving
  await fixture.store.flush()

  // Assert
  expect(fixture.store.getSnapshot().text).toBe(
    'Destination writing\n\nEdited source\nSecond',
  )
})

test('an explicit native reveal releases the exit input barrier after a successful flush', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.store.edit('Ready to hide', { start: 0, end: 12 })

  // Act
  fixture.requestFlush()
  await vi.waitFor(() => expect(fixture.replyFlush).toHaveBeenCalled())
  expect(fixture.store.getSnapshot().exitPending).toBe(true)
  fixture.shown()

  // Assert
  expect(fixture.store.getSnapshot().exitPending).toBe(false)
  expect(fixture.store.getSnapshot().save).toBe('saved')
})

test('releasing a timed-out reload and rejecting its late reply preserves the active flush barrier', async () => {
  // Arrange
  const fixture = await createFixture()
  const reload = '00000000-0000-4000-8000-000000000101'
  const active = '00000000-0000-4000-8000-000000000102'
  let rejectLateReply = (): void => {}
  const lateReply = new Promise<boolean>((resolve) => {
    rejectLateReply = (): void => resolve(false)
  })
  fixture.replyFlush.mockReturnValueOnce(lateReply)
  fixture.requestFlush(reload)
  await vi.waitFor(() => expect(fixture.replyFlush).toHaveBeenCalledOnce())
  fixture.requestFlush(active)
  await vi.waitFor(() => expect(fixture.replyFlush).toHaveBeenCalledTimes(2))

  // Act
  fixture.shown(reload)
  expect(fixture.store.getSnapshot().exitPending).toBe(true)
  rejectLateReply()
  await new Promise<void>((resolve) => setImmediate(resolve))

  // Assert
  expect(fixture.store.getSnapshot().exitPending).toBe(true)
  fixture.shown(active)
  expect(fixture.store.getSnapshot().exitPending).toBe(false)
})

test('Cmd+Enter on a finished line in keep mode sends nothing and shows no error', async () => {
  // Arrange — keep mode ("Clear finished lines" off) with a typed finished row.
  const fixture = await createFixture('- [x] Already done\nSecond')

  // Act
  const completed = await fixture.store.completeAt(3)

  // Assert
  expect(completed).toBe(false)
  expect(
    fixture.command.mock.calls.filter(
      ([, command]) => command.type === 'complete',
    ),
  ).toHaveLength(0)
  expect(fixture.store.getSnapshot().text).toBe('- [x] Already done\nSecond')
  expect(fixture.store.getSnapshot().error).toBeNull()
  expect(fixture.store.getSnapshot().save).toBe('saved')
  expect(fixture.store.getSnapshot().notice).toBeNull()
})

test('switching to keep mode while a save is in flight ends the completion silently without sending it', async () => {
  // Arrange — clear mode, an unsaved edit, and a held save acknowledgement.
  const fixture = await createFixture('- [x] Typed\nSecond', true)
  fixture.store.edit('- [x] Typed\nSecond!', { start: 18, end: 18 })
  const save = fixture.hold('save')

  // Act — the owner switches to keep mode in Settings while the save waits.
  const completing = fixture.store.completeAt(3)
  await save.ready()
  await fixture.apply(0, {
    type: 'preferences',
    commandId: randomUUID(),
    expectedRevision: 0,
    patch: { liveEditorClearOnComplete: false },
  })
  save.release()

  // Assert
  await expect(completing).resolves.toBe(false)
  expect(
    fixture.command.mock.calls.filter(
      ([, command]) => command.type === 'complete',
    ),
  ).toHaveLength(0)
  expect(fixture.store.getSnapshot().error).toBeNull()
  expect(fixture.store.getSnapshot().text).toBe('- [x] Typed\nSecond!')
})

test('a finished-line refusal from the native side ends the completion silently instead of reporting a save failure', async () => {
  // Arrange — clear mode passes the renderer guard; the native side refuses after a late switch.
  const fixture = await createFixture('- [x] Typed\nSecond', true)
  fixture.command.mockImplementation(async (generation, command) =>
    command.type === 'complete'
      ? { ok: false, reason: 'finished-line' }
      : fixture.apply(generation, command),
  )

  // Act
  const completed = await fixture.store.completeAt(3)

  // Assert
  expect(completed).toBe(false)
  expect(fixture.store.getSnapshot().error).toBeNull()
  expect(fixture.store.getSnapshot().save).not.toBe('failed')
  expect(fixture.store.getSnapshot().text).toBe('- [x] Typed\nSecond')
})

test('a keep-mode switch that lands while Cmd+Enter is in flight takes effect once the native side refuses the finished line', async () => {
  // Arrange — clear mode passes the renderer guard; Settings switches to keep mode before main reads the row.
  const fixture = await createFixture('- [x] Typed\nSecond', true)
  fixture.command.mockImplementationOnce(async (generation, command) => {
    await fixture.apply(generation, {
      type: 'preferences',
      commandId: randomUUID(),
      expectedRevision: 0,
      patch: { liveEditorClearOnComplete: false },
    })
    return fixture.apply(generation, command)
  })

  // Act
  const completed = await fixture.store.completeAt(3)
  const pressedAgain = await fixture.store.completeAt(3)

  // Assert — the renderer adopted keep mode, so the second press sends nothing.
  expect(completed).toBe(false)
  expect(pressedAgain).toBe(false)
  const { main } = fixture.store.getSnapshot()
  if (main.phase !== 'ready') throw new Error('Workspace not ready')
  expect(main.workspace.preferences.settings.liveEditorClearOnComplete).toBe(
    false,
  )
  expect(
    fixture.command.mock.calls.filter(
      ([, command]) => command.type === 'complete',
    ),
  ).toHaveLength(1)
  expect(fixture.store.getSnapshot().text).toBe('- [x] Typed\nSecond')
  expect(fixture.store.getSnapshot().error).toBeNull()
})

test('retrying a lost Cmd+Enter reply that the native side now refuses as finished clears the save failure', async () => {
  // Arrange — the completion reply is lost, then the owner switches to keep mode.
  const fixture = await createFixture('- [x] Typed\nSecond', true)
  fixture.command.mockImplementationOnce(async () => {
    throw new Error('Lost reply')
  })
  await expect(fixture.store.completeAt(3)).resolves.toBe(false)
  expect(fixture.store.getSnapshot().save).toBe('failed')
  await fixture.apply(0, {
    type: 'preferences',
    commandId: randomUUID(),
    expectedRevision: 0,
    patch: { liveEditorClearOnComplete: false },
  })

  // Act — a native exit flushes, which retries the retained completion first.
  const flushed = await fixture.store.flush()

  // Assert — nothing was completed and the editor reports saved, so exit is not refused.
  expect(flushed).toBe(true)
  expect(fixture.store.getSnapshot().save).toBe('saved')
  expect(fixture.store.getSnapshot().error).toBeNull()
  expect(fixture.store.getSnapshot().text).toBe('- [x] Typed\nSecond')
  expect((await fixture.worker.call('open', null)).pendingCount).toBe(0)
})

test('clear mode still records a typed finished line from Cmd+Enter', async () => {
  // Arrange
  const fixture = await createFixture('- [x] Typed\nSecond', true)

  // Act
  const completed = await fixture.store.completeAt(3)

  // Assert
  expect(completed).toBe(true)
  expect(fixture.store.getSnapshot().text).toBe('Second')
  expect(fixture.store.getSnapshot().notice).toMatchObject({ title: 'Typed' })
})

test('a refused category command is reported as its own state and never as a storage failure', async () => {
  // Arrange
  const fixture = await createFixture()

  // Act
  const outcome = await fixture.store.categoryCommand({
    type: 'categoryRename',
    commandId: randomUUID(),
    categoryId: CATEGORY_ONE,
    name: 'Home',
  })

  // Assert
  expect(outcome).toEqual({ ok: false, reason: 'default-locked' })
  expect(fixture.store.getSnapshot().save).toBe('saved')
  expect(fixture.store.getSnapshot().error).toBeNull()
})

test('creating a category offline selects it and keeps the previous writing saved', async () => {
  // Arrange
  const fixture = await createFixture('First\nSecond')
  const created = randomUUID()

  // Act
  const outcome = await fixture.store.categoryCommand({
    type: 'categoryCreate',
    commandId: randomUUID(),
    categoryId: created,
    name: 'Ideas',
    color: 'rose',
    parentId: null,
  })

  // Assert
  expect(outcome).toEqual({ ok: true })
  const view = await fixture.worker.call('open', null)
  expect(view.selectedCategoryId).toBe(created)
  expect(view.categories.map((category) => category.name)).toContain('Ideas')
})

// Value: protects=letters typed while Command+S saves; fails_when=the field is disabled for a file save, or the save forgets them; no_claim=the menu, which the VM check covers.
test('typing goes on while a file is saved, and the next save has all of it', async () => {
  // Arrange
  const fixture = await createFixture('')
  const saving = fixture.hold('save')
  fixture.store.edit('hello')
  fixture.requestFileFlush()
  await saving.ready()

  // Act
  const isStopped = fixture.store.getSnapshot().exitPending
  fixture.store.edit('hello world')
  saving.release()
  await vi.waitFor(() => expect(fixture.replyFlush).toHaveBeenCalledOnce())
  await fixture.store.flush()

  // Assert
  expect(isStopped).toBe(false)
  expect(fixture.store.getSnapshot().text).toBe('hello world')
  const { draft } = await fixture.worker.call('draft', {
    categoryId: categoryUuid(1),
  })
  expect(draft.rows.map(({ text }) => text)).toEqual(['hello world'])
})

// Value: protects=Command+S while the writer keeps typing; fails_when=the save waits for a pause and gives up without a word; no_claim=none beyond protects.
test('a file save has what was typed before it, although typing never stops', async () => {
  // Arrange — every save is followed by one more letter.
  const fixture = await createFixture('')
  let text = 'hello'
  fixture.command.mockImplementation(async (generation, input) => {
    const result = await fixture.apply(generation, input)
    if (input.type === 'save' && text.length < 40) {
      text += '.'
      fixture.store.edit(text)
    }
    return result
  })
  fixture.store.edit('hello')

  // Act
  fixture.requestFileFlush()

  // Assert
  await vi.waitFor(() =>
    expect(fixture.replyFlush).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ keepsWriting: true }),
      true,
    ),
  )
})

// Value: protects=Command+S during Japanese input; fails_when=the save gives up or leaves the word out; no_claim=that macOS hands the key to the menu then.
test('a file save waits for the word that is being composed', async () => {
  // Arrange
  const fixture = await createFixture('')
  fixture.store.setComposing(true)
  fixture.store.edit('日本')
  fixture.requestFileFlush()
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(fixture.replyFlush).not.toHaveBeenCalled()

  // Act
  fixture.store.edit('日本語')
  fixture.store.setComposing(false)

  // Assert
  await vi.waitFor(() =>
    expect(fixture.replyFlush).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ keepsWriting: true }),
      true,
    ),
  )
  const { draft } = await fixture.worker.call('draft', {
    categoryId: categoryUuid(1),
  })
  expect(draft.rows.map(({ text }) => text)).toEqual(['日本語'])
})

// Value: protects=finding the text again after Undo; fails_when=the answer names the task's category although its line is in another note; no_claim=the wording, which NativeEditor covers.
test('Undo of a moved task names the note that holds its line', async () => {
  // Arrange — "Clear finished lines" is off, so the finished line stays in the first note.
  const fixture = await createFixture('Send the invoice')
  await fixture.store.completeAt(0)
  const { completions } = await fixture.worker.call('undoHistory', {
    offset: 0,
    limit: 20,
  })
  const completionId = completions[0]!.id
  await fixture.store.command({
    type: 'moveCompletion',
    commandId: randomUUID(),
    completionId,
    categoryId: categoryUuid(2),
  })

  // Act
  const noteId = await fixture.store.undo(completionId)

  // Assert
  expect(noteId).toBe('00000000-0000-4000-8000-000000000001')
  expect(fixture.store.getSnapshot().text).toBe('Send the invoice')
})

test('Undo names the note of the category when an agent gave the old line other text', async () => {
  // Arrange — the finished line stayed in the first note; an agent rewrites it under the same row id.
  const fixture = await createFixture('Send the invoice')
  await fixture.store.completeAt(0)
  const { completions } = await fixture.worker.call('undoHistory', {
    offset: 0,
    limit: 20,
  })
  const completionId = completions[0]!.id
  await fixture.store.command({
    type: 'moveCompletion',
    commandId: randomUUID(),
    completionId,
    categoryId: CATEGORY_TWO,
  })
  const { draft: old } = await fixture.worker.call('draft', {
    categoryId: CATEGORY_ONE,
  })
  await fixture.worker.call('command', {
    type: 'save',
    commandId: randomUUID(),
    categoryId: CATEGORY_ONE,
    baseRevision: old.revision,
    rows: [{ id: old.rows[0]!.id, text: 'Something else' }],
  })

  // Act
  const { writtenDraft } = await fixture.worker.call('command', {
    type: 'undo',
    commandId: randomUUID(),
    completionId,
  })

  // Assert
  expect(writtenDraft.categoryId).toBe('00000000-0000-4000-8000-000000000002')
  expect(writtenDraft.draft.rows.map(({ text }) => text)).toEqual([
    'Destination writing',
    'Send the invoice',
  ])
})

// Value: protects=all later writing after one command that main refuses by its form; fails_when=the command is kept as "maybe saved" and sent again before every save, so nothing is saved until a restart; no_claim=which commands the schema refuses.
test('writing is saved after main refused a command by its form', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.host.command = vi
    .fn(fixture.host.command)
    .mockRejectedValueOnce(
      new Error(
        "Error invoking remote method 'offline-editor-command': Error: IPC validation failed on 'offline-editor-command': 1.name: Too big: expected string to have <=255 characters",
      ),
    )
  const outcome = await fixture.store.categoryCommand({
    type: 'categoryRename',
    commandId: randomUUID(),
    categoryId: CATEGORY_TWO,
    name: 'n'.repeat(300),
  })

  // Act
  fixture.store.edit('Typed afterwards', { start: 5, end: 5 })
  const isSaved = await fixture.store.flush()

  // Assert
  expect(outcome).toEqual({ ok: false, reason: 'invalid-command' })
  expect(isSaved).toBe(true)
  const { draft } = await fixture.worker.call('draft', {
    categoryId: CATEGORY_ONE,
  })
  expect(draft.rows.map((row) => row.text)).toEqual(['Typed afterwards'])
})

// Value: protects=a category that was made for notes a moment ago; fails_when=Command+Enter that waits behind another command finishes a line there; no_claim=the text field, which starts a new line in such a category.
test('Command+Enter that waits finishes nothing in a category that became one for notes', async () => {
  // Arrange
  const fixture = await createFixture()
  const delivery = fixture.hold('categorySetNotesOnly')
  const change = fixture.store.categoryCommand({
    type: 'categorySetNotesOnly',
    commandId: randomUUID(),
    categoryId: CATEGORY_ONE,
    notesOnly: true,
  })
  await delivery.ready()

  // Act
  const finishing = fixture.store.completeAt(0)
  delivery.release()

  // Assert
  expect(await change).toEqual({ ok: true })
  expect(await finishing).toBe(false)
  const { draft } = await fixture.worker.call('draft', {
    categoryId: CATEGORY_ONE,
  })
  expect(draft.rows.map((row) => row.text)).toEqual(['First', 'Second'])
  expect(fixture.store.getSnapshot().error).toBeNull()
})

// Value: protects=text that is typed while an earlier change has no answer; fails_when=that change is refused at last and the text behind it is not saved; no_claim=how long main takes.
test('typed text is saved although the change before it is refused on its second try', async () => {
  // Arrange — the answer to the first try is lost.
  const fixture = await createFixture()
  const apply = fixture.host.command
  fixture.host.command = vi
    .fn(apply)
    .mockRejectedValueOnce(new Error('No answer'))
    .mockResolvedValueOnce({ ok: false, reason: 'category-unavailable' })
  await fixture.store.command({
    type: 'moveCompletion',
    commandId: randomUUID(),
    completionId: randomUUID(),
    categoryId: CATEGORY_TWO,
  })
  fixture.store.edit('Typed afterwards', { start: 5, end: 5 })

  // Act
  const isSaved = await fixture.store.flush()

  // Assert
  expect(isSaved).toBe(true)
  const { draft } = await fixture.worker.call('draft', {
    categoryId: CATEGORY_ONE,
  })
  expect(draft.rows.map((row) => row.text)).toEqual(['Typed afterwards'])
  // The refusal stays: saving the text did not move the task.
  expect(fixture.store.getSnapshot()).toMatchObject({
    save: 'saved',
    error: 'This category is not on this Mac any more. Choose another one.',
  })
})

// Value: protects=finishing a line with Command+Enter; fails_when=the first try was lost and refused later, and the second press reports success while the line is still open; no_claim=who changed the note between.
test('Command+Enter finishes the line also when its lost first try is refused', async () => {
  // Arrange
  const fixture = await createFixture()
  const apply = fixture.host.command
  fixture.host.command = vi
    .fn(apply)
    .mockRejectedValueOnce(new Error('No answer'))
    .mockResolvedValueOnce({ ok: false, reason: 'revision-conflict' })
  await expect(fixture.store.completeAt(1)).resolves.toBe(false)

  // Act
  const isFinished = await fixture.store.completeAt(1)

  // Assert
  expect(isFinished).toBe(true)
  const { draft } = await fixture.worker.call('draft', {
    categoryId: CATEGORY_ONE,
  })
  expect(draft.rows[0]!.completionId).toBeTruthy()
  expect(fixture.store.getSnapshot().error).toBeNull()
})

// Value: protects=why a category was refused; fails_when=text saved right behind it takes the reason away, so the form believes that nobody answered; no_claim=none beyond protects.
test('a refused category keeps its reason while text is saved behind it', async () => {
  // Arrange
  const fixture = await createFixture()
  const apply = fixture.host.command
  let answer = (): void => undefined
  const promise = new Promise<void>((resolve) => {
    answer = resolve
  })
  fixture.host.command = vi.fn(apply).mockImplementationOnce(async () => {
    await promise
    return { ok: false, reason: 'name-taken-local' }
  })
  const creating = fixture.store.categoryCommand({
    type: 'categoryCreate',
    commandId: randomUUID(),
    categoryId: randomUUID(),
    name: 'General',
    color: 'blue',
    parentId: null,
  })
  await vi.waitFor(() => expect(fixture.host.command).toHaveBeenCalledOnce())
  fixture.store.edit('Typed meanwhile', { start: 5, end: 5 })
  const saving = fixture.store.flush()

  // Act
  answer()

  // Assert
  await expect(creating).resolves.toEqual({
    ok: false,
    reason: 'name-taken-local',
  })
  await expect(saving).resolves.toBe(true)
})

test('a refusal that nobody knows by name still says that the writing is saved', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.host.command = async () => ({
    ok: false,
    reason: 'conflict-unavailable',
  })

  // Act
  await fixture.store.command({
    type: 'retrySync',
    commandId: randomUUID(),
    completionId: randomUUID(),
  })

  // Assert
  expect(fixture.store.getSnapshot()).toMatchObject({
    save: 'saved',
    error: 'That change could not be applied. Your writing is still saved.',
  })
})

// Value: protects=letters that are typed into a finished line while its finish is still being saved; fails_when=the answer of the
// worker puts the old words back, or the line loses its record; no_claim=when the record gets the words, see WorkspaceService.test.ts.
test('a finished line that is corrected while it is being saved keeps the letters and its record', async () => {
  // Arrange
  const { store, command, worker } = await createFixture('Tea\nLater')
  let release = (): void => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  await store.completeAt(0)
  const answer = command.getMockImplementation()!
  command.mockImplementationOnce(async (generation, input) => {
    const result = await answer(generation, input)
    await gate
    return result
  })
  store.edit('- [x] Teas\nLater', { start: 9, end: 9 })
  const saving = store.flush()
  await vi.waitFor(() =>
    expect(command).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ type: 'save' }),
    ),
  )

  // Act
  store.edit('- [x] Teas and\nLater', { start: 10, end: 10 })
  release()
  await saving
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Teas and\nLater')
  const { rows } = (await worker.call('draft', { categoryId: CATEGORY_ONE }))
    .draft
  expect(rows[0]).toMatchObject({ text: '- [x] Teas and' })
  expect(rows[0]).toHaveProperty('completionId', store.completionAt(0))
})

/** Does what the key does in LiveEditor. Without a line to take back, the browser undoes typing.
 * @returns Whether the key meant a line.
 */
const pressUndo = async (
  store: Awaited<ReturnType<typeof createFixture>>['store'],
): Promise<boolean> => {
  if (!store.hasLineStep()) return false
  await store.inTurn(async () => {
    const step = store.lastStep()
    if (step?.kind === 'finish') await store.undo(step.line.id)
    else if (step) await store.undoOpen(step)
  })
  return true
}

/** The words of the finished lines that Details would list. */
const finishedTitles = async (
  worker: Awaited<ReturnType<typeof createFixture>>['worker'],
): Promise<string[]> =>
  (await worker.call('undoHistory', { offset: 0, limit: 100 })).completions.map(
    ({ title }) => title,
  )

// Value: protects=taking back two steps in one go; fails_when=the second Command+Z undoes a record that the first one has replaced, so a check mark stays; no_claim=the keys, see NativeEditor.first-line.test.tsx.
test('two quick Command+Z take back an opened line and its finish', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea\nLater')
  await store.completeAt(0)
  const line = (await store.finishedLineAt(0))!
  await store.undo(line.id, line)
  expect(store.getSnapshot().text).toBe('Tea\nLater')

  // Act
  await Promise.all([pressUndo(store), pressUndo(store)])

  // Assert
  expect(store.getSnapshot().text).toBe('Tea\nLater')
  expect(await finishedTitles(worker)).toEqual([])
})

// Value: protects=letters that are typed while a line is opened; fails_when=they bring its check mark back without a record; no_claim=how long that takes.
test('typing in a line while it is opened keeps the letters and leaves no check mark', async () => {
  // Arrange
  const { store, hold, worker } = await createFixture('Tea\nLater')
  await store.completeAt(0)
  const line = (await store.finishedLineAt(0))!
  const held = hold('undo')

  // Act
  const opening = store.undo(line.id, line)
  await held.ready()
  store.edit('- [x] hot Tea\nLater', { start: 6, end: 6 })
  held.release()
  await opening
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('hot Tea\nLater')
  expect(await finishedTitles(worker)).toEqual([])

  // Act: the letters are newer than the press on the check mark, so the key belongs to the browser.
  const isForLine = await pressUndo(store)

  // Assert
  expect(isForLine).toBe(false)
})

// Value: protects=the record of the line that was pressed; fails_when=Command+Z finishes another line with the same words, because the archive does not know the row; no_claim=the archive itself.
test('Command+Z after a pressed check mark finishes the same one of two equal lines', async () => {
  // Arrange
  const { store, host } = await createFixture('Tea\nTea')
  await store.completeAt(5)
  const { undoHistory } = host
  host.undoHistory = async (...page) => {
    const history = await undoHistory(...page)
    return {
      ...history,
      completions: history.completions.map((line) => ({
        ...line,
        lineId: randomUUID(),
      })),
    }
  }
  const snapshot = await host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('Workspace not prepared')
  snapshot.workspace.recentUndo = []

  // Act
  const line = (await store.finishedLineAt(5))!
  await store.undo(line.id, line)
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('Tea\n- [x] Tea')
})

// Value: protects=a correction that main refuses for a while; fails_when=it is forgotten and Details keeps the old words; no_claim=the choice between two versions.
test('a corrected line asks again after a refusal', async () => {
  // Arrange
  const { store, command, worker, apply } = await createFixture('Tea\nLater')
  await store.completeAt(0)
  let isRefused = true
  command.mockImplementation(async (generation, input) =>
    input.type === 'correctWords' && isRefused
      ? { ok: false, reason: 'conflict-open' }
      : apply(generation, input),
  )
  store.edit('- [x] Teas\nLater', { start: 9, end: 9 })
  await store.settleCorrections()
  expect(await finishedTitles(worker)).toEqual(['Tea'])

  // Act
  isRefused = false
  await store.settleCorrections()

  // Assert
  expect(await finishedTitles(worker)).toEqual(['Teas'])
})

// Value: protects=the past from a list that is pasted over finished lines; fails_when=the old records take the new words, or swap them; no_claim=lines that are typed.
test('other finished lines that are pasted over two of them leave their records alone', async () => {
  // Arrange
  const { store, worker } = await createFixture('One\nTwo')
  await store.completeAt(0)
  await store.completeAt(12)
  const { text } = store.getSnapshot()
  expect(text).toBe('- [x] One\n- [x] Two')

  // Act
  store.edit('- [x] Three\n- [x] Four', { start: 0, end: text.length })
  await store.flush()
  await store.settleCorrections()

  // Assert
  expect(await finishedTitles(worker)).toEqual(
    expect.arrayContaining(['One', 'Two']),
  )
  expect(store.completionAt(0)).toBeNull()
})

test('two finished lines that change places take their records along', async () => {
  // Arrange
  const { store, worker } = await createFixture('One\nTwo')
  await store.completeAt(0)
  await store.completeAt(12)
  const [one, two] = [store.completionAt(0), store.completionAt(12)]
  expect(new Set([one, two, null]).size).toBe(3)

  // Act
  store.edit('- [x] Two\n- [x] One', { start: 0, end: 19 })
  await store.flush()
  await store.settleCorrections()

  // Assert
  expect([store.completionAt(0), store.completionAt(12)]).toEqual([two, one])
  expect(await finishedTitles(worker)).toEqual(
    expect.arrayContaining(['One', 'Two']),
  )
})

// Value: protects=knowing which lines CoreLive Dashboard does not have; fails_when=Details asks for more lines than main answers, or a line far down has no word about it; no_claim=the account.
test('the history names every line that waits, and an opened line that was never sent is not among them', async () => {
  // Arrange
  const { store, worker } = await createFixture('One\nTwo')
  await store.completeAt(0)
  await store.completeAt(12)
  const ids = [store.completionAt(0), store.completionAt(12)]

  // Act
  const page = await worker.call('undoHistory', { offset: 0, limit: 1000 })
  await store.undo(ids[1]!)
  const after = await worker.call('undoHistory', { offset: 0, limit: 1000 })

  // Assert
  expect(new Set(page.waitingIds)).toEqual(new Set(ids))
  expect(after).toMatchObject({ waitingIds: [ids[0]], openedCount: 0 })
})

// Value: protects=correcting the last word of the last finished line; fails_when=a letter after Backspace tears it apart, or a later click behind it cannot go on; no_claim=the letter itself, see editorInput.test.tsx.
test('a finished line is being corrected until the caret leaves it', async () => {
  // Arrange
  const { store } = await createFixture('Later\nTea')
  await store.completeAt(6)
  expect(store.isCorrecting(15)).toBe(false)

  // Act
  store.edit('Later\n- [x] Te', { start: 14, end: 15 })
  store.setSelection({ start: 14, end: 14, direction: 'none' })

  // Assert
  expect(store.isCorrecting(14)).toBe(true)

  // Act
  store.setSelection({ start: 0, end: 0, direction: 'none' })
  store.setSelection({ start: 14, end: 14, direction: 'none' })

  // Assert
  expect(store.isCorrecting(14)).toBe(false)
})

// Value: protects=a fast hand; fails_when=Command+Z right after Command+Return takes the typed words and leaves their finish behind; no_claim=the length of the wait.
test('Command+Z waits for a finish that is still being saved', async () => {
  // Arrange
  const { store, worker } = await createFixture('')
  store.edit('Tea', { start: 0, end: 0 })

  // Act
  const finishing = store.completeAt(0)
  await pressUndo(store)
  await finishing

  // Assert
  expect(store.getSnapshot().text).toBe('Tea')
  expect(await finishedTitles(worker)).toEqual([])
})

// Value: protects=the box and the spaces of a line; fails_when=letters that come while main opens a line take them away; no_claim=the length of the wait.
test('a line keeps its box and its spaces when somebody writes in it while it opens', async () => {
  // Arrange
  const { store } = await createFixture('  - [ ] Tea  \nLater')
  await store.completeAt(0)
  expect(store.getSnapshot().text).toBe('  - [x] Tea\nLater')
  const line = (await store.finishedLineAt(0))!

  // Act
  const opening = store.undo(line.id, line)
  store.edit('  - [x] hot Tea\nLater', { start: 8, end: 8 })
  await opening
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('  - [ ] hot Tea  \nLater')
})

// Value: protects=the record of the right line; fails_when=one of two lines with the same words comes back with the record of the other; no_claim=lines that come back in another order than Command+Z and a paste give them.
test('of two cut lines with the same words, the one that was cut last comes back with its own record', async () => {
  // Arrange
  const { store } = await createFixture('Tea\nMilk\nTea')
  await store.completeAt(0)
  await store.completeAt(15)
  expect(store.getSnapshot().text).toBe('- [x] Tea\nMilk\n- [x] Tea')
  const second = store.completionAt(15)
  store.edit('Milk\n- [x] Tea', { start: 0, end: 10 })
  store.edit('Milk\n', { start: 5, end: 14 })

  // Act
  store.edit('Milk\n- [x] Tea', { start: 5, end: 5 })

  // Assert
  expect(store.completionAt(5)).toBe(second)
})

// Value: protects=one record for one line; fails_when=a line that was pasted back and corrected at once keeps its check mark without a record; no_claim=the paste itself.
test('a line that was cut, saved, pasted back and corrected at once keeps its record', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea\nLater')
  await store.completeAt(0)
  store.edit('Later', { start: 0, end: 10 })
  await store.flush()

  // Act
  store.edit('- [x] Tea\nLater', { start: 0, end: 0 })
  store.edit('- [x] Teas\nLater', { start: 9, end: 9 })
  await store.flush()
  store.setSelection({ start: 11, end: 11, direction: 'none' })
  await store.settleCorrections()

  // Assert
  expect(await finishedTitles(worker)).toEqual(['Teas'])
  expect(store.completionAt(0)).not.toBeNull()
})

test('a finished line keeps its record when only its indentation changes', async () => {
  // Arrange
  const { store } = await createFixture('  - [ ] Tea')
  await store.completeAt(0)
  const record = store.completionAt(0)

  // Act
  store.edit(' - [x] Tea', { start: 0, end: 1 })

  // Assert
  expect(record).not.toBeNull()
  expect(store.completionAt(0)).toBe(record)
})

test('a line that was moved in Details goes back to that category with Command+Z and Shift+Command+Z', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea')
  await store.completeAt(0)
  await store.command({
    type: 'moveCompletion',
    commandId: randomUUID(),
    completionId: store.completionAt(0)!,
    categoryId: CATEGORY_TWO,
  })

  // Act
  await pressUndo(store)
  expect(store.redoStep()).toBe(true)
  await store.inTurn(async () => undefined)

  // Assert
  const { completions } = await worker.call('undoHistory', {
    offset: 0,
    limit: 10,
  })
  expect(completions).toMatchObject([
    { title: 'Tea', categoryId: CATEGORY_TWO },
  ])
})

test('letters behind a finished line correct it after the caret has been elsewhere', async () => {
  // Arrange
  const { store } = await createFixture('Tea\nLater')
  store.setSelection({ start: 3, end: 3, direction: 'none' })
  await store.completeAt(3)
  store.setSelection({ start: 9, end: 9, direction: 'none' })
  expect(store.isAfterFinish()).toBe(true)

  // Act
  store.setSelection({ start: 12, end: 12, direction: 'none' })
  store.setSelection({ start: 9, end: 9, direction: 'none' })

  // Assert
  expect(store.isAfterFinish()).toBe(false)
})

// Value: protects=one record and one text for a line; fails_when=Command+Z after a line was cut to pieces leaves a check mark without a record; no_claim=the browser's own steps.
test('a finished line that was deleted in two parts comes back whole, with its record', async () => {
  // Arrange
  const { store } = await createFixture('Send the invoice\nLater')
  await store.completeAt(0)
  const record = store.completionAt(0)
  store.edit('- [x] Send the\nLater', { start: 14, end: 22 })
  store.edit('\nLater', { start: 0, end: 14 })

  // Act: the browser takes both back, one after the other.
  store.edit('- [x] Send the\nLater', { start: 0, end: 0 })
  store.edit('- [x] Send the invoice\nLater', { start: 14, end: 14 })

  // Assert
  expect(record).not.toBeNull()
  expect(store.completionAt(0)).toBe(record)
})

/** Presses the check mark of the line at a place, as LiveEditor does. */
const pressMark = async (
  store: Awaited<ReturnType<typeof createFixture>>['store'],
  at: number,
): Promise<void> => {
  const found = store.finishedLineAt(at)
  return store.inTurn(async () => {
    const line = (await found)!
    await store.undo(line.id, line)
  })
}

// Value: protects=letters that were typed before; fails_when=Command+Z right after a press on a check mark takes them away for good; no_claim=the length of the wait.
test('Command+Z right after a press on a check mark waits for it', async () => {
  // Arrange
  const { store } = await createFixture('Tea\nMilk')
  await store.completeAt(0)
  store.edit('- [x] Tea\nMilk!', { start: 14, end: 14 })

  // Act
  const pressing = pressMark(store, 0)
  const [isForLine] = await Promise.all([pressUndo(store), pressing])

  // Assert
  expect(isForLine).toBe(true)
  expect(store.getSnapshot().text).toBe('- [x] Tea\nMilk!')
})

// Value: protects=letters that come after the key; fails_when=Command+Z during a finish takes them away when the answer comes; no_claim=the length of the wait.
test('letters that are typed after Command+Z, while a line is still being finished, stay', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea\nMilk')

  // Act
  const finishing = store.completeAt(0)
  const undoing = pressUndo(store)
  store.edit('Tea\nMilk!', { start: 8, end: 8 })
  await Promise.all([finishing, undoing])
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Tea\nMilk!')
  expect(await finishedTitles(worker)).toEqual(['Tea'])
})

// Value: protects=writing that nobody finished; fails_when=other words that take the place of a line get its check mark, and go to CoreLive Dashboard as finished; no_claim=words that only correct the line.
test.each([
  ['Tea', 'Tax notes', 0, 3],
  ['- [ ] Tea', '- [ ] Tax notes', 6, 9],
])(
  'when %j becomes %j while it is being finished, the new words are an open line',
  async (text, next, start, end) => {
    // Arrange
    const { store, worker } = await createFixture(`${text}\nLater`)

    // Act
    const finishing = store.completeAt(0)
    store.edit(`${next}\nLater`, { start, end })
    await finishing
    await store.flush()
    await store.settleCorrections()

    // Assert
    expect(store.getSnapshot().text).toBe(`${next}\nLater`)
    expect(await finishedTitles(worker)).toEqual(['Tea'])
  },
)

// Value: protects=the last letters before a category is deleted; fails_when=they stay behind in a note that nobody can open or save; no_claim=the dialog that deletes it.
test('letters that were not saved yet follow their note when its category is deleted', async () => {
  // Arrange
  const { store, worker } = await createFixture('First')
  await store.command({
    type: 'select',
    commandId: randomUUID(),
    categoryId: CATEGORY_TWO,
  })
  store.edit('Destination writing!', { start: 19, end: 19 })
  await worker.call('command', {
    type: 'categoryDelete',
    commandId: randomUUID(),
    categoryId: CATEGORY_TWO,
    destinationId: CATEGORY_ONE,
  })

  // Act
  const isSaved = await store.flush()

  // Assert
  expect(isSaved).toBe(true)
  const { draft } = await worker.call('draft', { categoryId: CATEGORY_ONE })
  expect(draft.rows.map(({ text }) => text)).toEqual([
    'First',
    '',
    'Destination writing!',
  ])
})

// Value: protects=the line that is meant; fails_when=Shift+Command+Z finishes the line above, or Command+Z brings the words back twice; no_claim=the delay.
test('with "Clear finished lines", Command+Z brings the line back, and Shift+Command+Z finishes the same one', async () => {
  // Arrange
  const { store, worker } = await createFixture('Milk\nTea\nMilk', true)
  await store.completeAt(9)
  expect(store.getSnapshot().text).toBe('Milk\nTea')

  // Act
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('Milk\nTea\nMilk')

  // Act
  expect(store.redoStep()).toBe(true)
  await store.inTurn(async () => undefined)

  // Assert
  expect(store.getSnapshot().text).toBe('Milk\nTea')
  expect(await finishedTitles(worker)).toEqual(['Milk'])
})

// Value: protects=the line that was meant; fails_when=Shift+Command+Z finishes the line of an agent that came above; no_claim=what the agent may do.
test('Shift+Command+Z finishes the same line when an agent wrote above it meanwhile', async () => {
  // Arrange
  const { store, worker, host, publish } = await createFixture('Milk')
  await store.completeAt(0)
  await pressUndo(store)
  const { draft } = await worker.call('draft', { categoryId: CATEGORY_ONE })
  const { writtenDraft: _written, ...workspace } = await worker.call(
    'command',
    {
      type: 'save',
      commandId: randomUUID(),
      categoryId: CATEGORY_ONE,
      baseRevision: draft.revision,
      rows: [{ id: randomUUID(), text: 'Coffee' }, ...draft.rows],
    },
  )
  const snapshot = await host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('Workspace not prepared')
  publish({ ...snapshot, workspace })

  // Act
  expect(store.redoStep()).toBe(true)
  await store.inTurn(async () => undefined)

  // Assert
  expect(store.getSnapshot().text).toBe('Coffee\n- [x] Milk')
})

// Value: protects=one text and one record for one line; fails_when=Undo in Details writes the words a second time; no_claim=the button in Details.
test.each([
  ['its words were deleted', { text: '- [x] \nMilk', start: 6, end: 9 }],
  ['it was cut', { text: 'Milk', start: 0, end: 10 }],
])(
  'after %s, Undo in Details brings the line back once',
  async (_how, { text, start, end }) => {
    // Arrange
    const { store, worker } = await createFixture('Old\nTea\nMilk')
    store.edit('Tea\nMilk', { start: 0, end: 4 })
    await store.completeAt(0)
    const id = store.completionAt(0)!
    store.edit(text, { start, end })

    // Act
    await store.undo(id)

    // Assert
    expect(store.getSnapshot().text).toBe('Tea\nMilk')
    expect(await finishedTitles(worker)).toEqual([])
  },
)

// Value: protects=one record for one line; fails_when=letters that come while a line is being finished leave a second, open line; no_claim=the length of the wait.
test('letters inside a line that is being finished stay in the finished line', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea\nLater')

  // Act
  const finishing = store.completeAt(0)
  store.edit('TXea\nLater', { start: 1, end: 1 })
  await finishing
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] TXea\nLater')

  // Act
  store.edit('- [x] Tea\nLater', { start: 7, end: 8 })
  await store.settleCorrections()

  // Assert
  expect(await finishedTitles(worker)).toEqual(['Tea'])
})

// Value: protects=each line's own record; fails_when=two equal lines come back with each other's; no_claim=lines with other words.
test('two equal finished lines that were deleted from below come back with their own records', async () => {
  // Arrange
  const { store } = await createFixture('Tea\nTea\nLater')
  await store.completeAt(0)
  await store.completeAt(12)
  const records = [store.completionAt(0), store.completionAt(12)]
  store.edit('- [x] Tea\nLater', { start: 10, end: 20 })
  store.edit('Later', { start: 0, end: 10 })

  // Act
  store.edit('- [x] Tea\nLater', { start: 0, end: 0 })
  store.edit('- [x] Tea\n- [x] Tea\nLater', { start: 10, end: 10 })

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Tea\n- [x] Tea\nLater')
  expect([store.completionAt(0), store.completionAt(12)]).toEqual(records)
})

test('two quick presses on a check mark open the line once, and Command+Z finishes it again', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea')
  await store.completeAt(0)

  // Act
  await Promise.all([pressMark(store, 0), pressMark(store, 0)])
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Tea')
  expect(await finishedTitles(worker)).toEqual(['Tea'])

  // Act
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('Tea')
  expect(store.lastStep()).toBeNull()
})

// Value: protects=the way back over a new sign-in; fails_when=the last finish is forgotten when the session was renewed; no_claim=the sign-in itself.
test('Command+Z still works after a new sign-in on this Mac', async () => {
  // Arrange
  const { store, host, publish } = await createFixture('Tea')
  await store.completeAt(0)
  const snapshot = await host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('Workspace not prepared')

  // Act
  publish({ phase: 'opening', generation: 1 })
  publish({ ...snapshot, generation: 1 })
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('Tea')
})

// Value: protects=hiding, quitting and another category; fails_when=they wait for a correction of every line that only came back, 50 ms each; no_claim=the paste itself.
test('finished lines that are cut and pasted back send no corrections', async () => {
  // Arrange
  const { store, command } = await createFixture('One\nTwo\nThree')
  await store.completeLines(0, 13)
  const text = '- [x] One\n- [x] Two\n- [x] Three'
  expect(store.getSnapshot().text).toBe(text)
  store.edit('', { start: 0, end: text.length })
  await store.flush()
  command.mockClear()

  // Act
  store.edit(text, { start: 0, end: 0 })
  await store.flush()
  await store.settleCorrections()

  // Assert
  expect(command.mock.calls.map(([, { type }]) => type)).toEqual(['save'])
  expect(store.completionAt(0)).not.toBeNull()
})

// Value: protects=the record of a line that goes away with a word half changed; fails_when=it comes back and its record keeps the old words; no_claim=a restart in between.
test('a correction that was not sent yet waits for a line that is cut and pasted back', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea\nLater')
  await store.completeAt(0)
  store.edit('- [x] Teas\nLater', { start: 9, end: 9 })
  store.edit('Later', { start: 0, end: 11 })
  await store.settleCorrections()

  // Act
  store.edit('- [x] Teas\nLater', { start: 0, end: 0 })
  await store.settleCorrections()

  // Assert
  expect(await finishedTitles(worker)).toEqual(['Teas'])
})

// Value: protects=one record for one line; fails_when=its words stand open below an empty row while the record counts them as finished; no_claim=the length of the wait.
test('Return before the first word of a line that is being finished moves the finished line down', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea\nLater')

  // Act
  const finishing = store.completeAt(0)
  store.edit('\nTea\nLater', { start: 0, end: 0 })
  await finishing
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('\n- [x] Tea\nLater')
  expect(store.completionAt(1)).not.toBeNull()
  expect(await finishedTitles(worker)).toEqual(['Tea'])
})

// Value: protects=the record of a line; fails_when=the browser takes back a Return in the middle of it, and the check mark stands there without a record; no_claim=the key, see line-marks.test.ts.
test('a finished line that was split with Return keeps its record when the browser takes that back', async () => {
  // Arrange
  const { store, worker } = await createFixture('Water the plants\nLater')
  await store.completeAt(0)
  const record = store.completionAt(0)
  store.edit('- [x] Water\n the plants\nLater', { start: 11, end: 11 })

  // Act
  store.editBack('- [x] Water the plants\nLater', -1)
  await store.settleCorrections()

  // Assert
  expect(record).not.toBeNull()
  expect(store.completionAt(0)).toBe(record)
  expect(await finishedTitles(worker)).toEqual(['Water the plants'])
})

// Value: protects=the way back after a slip; fails_when=Command+Z does nothing for a line that was finished right after a letter was typed and deleted; no_claim=none beyond protects.
test('Command+Z opens a line that was finished after a letter was typed and deleted again', async () => {
  // Arrange
  const { store } = await createFixture('Tea')
  store.edit('Teas', { start: 3, end: 3 })
  store.edit('Tea', { start: 3, end: 4 })
  await store.completeAt(0)
  expect(store.getSnapshot().text).toBe('- [x] Tea')

  // Act
  const isForLine = await pressUndo(store)

  // Assert
  expect(isForLine).toBe(true)
  expect(store.getSnapshot().text).toBe('Tea')
})

// Value: protects=the line of an agent; fails_when=letters that somebody types into an empty note at the same moment take it away, although the agent was told that it is there; no_claim=the tool itself.
test('a line that an agent adds to an empty note stays when somebody is typing there', async () => {
  // Arrange
  const { store, worker, publish } = await createFixture('')
  store.edit('Tea', { start: 0, end: 0 })

  // Act
  const { view } = await worker.call('appendTask', {
    operationId: randomUUID(),
    categoryId: CATEGORY_ONE,
    title: 'Call Ada',
    accountId: null,
  })
  publish({
    phase: 'ready',
    generation: 0,
    sync: LOCAL_ONLY_SYNC,
    workspace: view,
  })
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('Tea\n- [ ] Call Ada')
})

// Value: protects=the record of each line; fails_when=the browser takes back a deletion above a finished line, and the line that returns gets the record of the one below; no_claim=the key, see line-marks.test.ts.
test('a finished line that the browser brings back above another one leaves the record of that one alone', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea\nMilk')
  await store.completeLines(0, 8)
  const records = [store.completionAt(0), store.completionAt(10)]
  store.edit('- [x] Milk', { start: 0, end: 10 })
  await store.flush()

  // Act
  store.editBack('- [x] Tea\n- [x] Milk', -1)
  await store.settleCorrections()
  await store.flush()

  // Assert
  expect([store.completionAt(0), store.completionAt(10)]).toEqual(records)
  expect(await finishedTitles(worker)).toEqual(['Milk', 'Tea'])
})

// Value: protects=writing that nobody finished; fails_when=lines that are pasted before a line while it is being finished get its record; no_claim=where the caret of LiveEditor stands then.
test('lines that are pasted before a line that is being finished stay open', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea')

  // Act
  const finishing = store.completeAt(0)
  store.edit('Coffee\nHot Tea', { start: 0, end: 0 })
  await finishing
  await store.flush()
  await store.settleCorrections()

  // Assert
  expect(store.getSnapshot().text).toBe('Coffee\n- [x] Hot Tea')
  expect(await finishedTitles(worker)).toEqual(['Hot Tea'])
})

// Value: protects=writing that nobody finished; fails_when=new words between the spaces of a line are taken for a correction; no_claim=none beyond protects.
test('new words between the spaces of a line that is being finished are an open line', async () => {
  // Arrange
  const { store, worker } = await createFixture('  Tea ')

  // Act
  const finishing = store.completeAt(0)
  store.edit('  Tax notes ', { start: 2, end: 5 })
  await finishing
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('  Tax notes ')
  expect(await finishedTitles(worker)).toEqual(['Tea'])
})

test('a space that is typed before a line while it is being finished stays', async () => {
  // Arrange
  const { store } = await createFixture('Tea')

  // Act
  const finishing = store.completeAt(0)
  store.edit(' Tea', { start: 0, end: 0 })
  await finishing
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('- [x]  Tea')
})

test('a caret that went away and came back means its place, and no new line', async () => {
  // Arrange
  const { store } = await createFixture('Water plants')
  store.setSelection({ start: 5, end: 5, direction: 'none' })
  await store.completeAt(5)
  expect(store.isJustFinished()).toBe(true)

  // Act
  for (const place of [10, 11])
    store.setSelection({ start: place, end: place, direction: 'none' })

  // Assert
  expect(store.isJustFinished()).toBe(false)
})

// Value: protects=a check mark that tells the truth; fails_when=letters that come while a line clears away stay there as a finished line without a record; no_claim=the delay before it clears.
test('with "Clear finished lines", letters that change a line while it is being finished stay open', async () => {
  // Arrange
  const { store } = await createFixture('Tea', true)

  // Act
  const finishing = store.completeAt(0)
  store.edit('Te', { start: 2, end: 3 })
  await finishing
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('Te')
})

// Value: protects=the record of the right line; fails_when=lines that are pasted between the spaces before a check mark take its record; no_claim=none beyond protects.
test('a finished line that is pasted before the check mark of another one does not get its record', async () => {
  // Arrange
  const { store, worker } = await createFixture('  - [ ] Tea')
  await store.completeAt(0)
  const record = store.completionAt(0)

  // Act
  store.edit(' - [x] Coffee\n - [x] Tea', { start: 1, end: 1 })
  await store.settleCorrections()
  await store.flush()

  // Assert
  expect([store.completionAt(0), store.completionAt(14)]).toEqual([
    null,
    record,
  ])
  expect(await finishedTitles(worker)).toEqual(['Tea'])
})

// Value: protects=the last thing somebody did; fails_when=Command+Z finishes a line again although letters came after the press on its check mark; no_claim=how long the search for its record takes.
test('letters that come while a check mark looks for its record are newer than the press', async () => {
  // Arrange
  const { store } = await createFixture('Tea\nLater')
  await store.completeAt(0)
  const line = (await store.finishedLineAt(0))!
  let answer = (): void => undefined
  const search = new Promise<void>((done) => (answer = done))

  // Act
  const pressing = store.inTurn(async () => {
    await search
    await store.undo(line.id, line)
  })
  store.edit('- [x] Tea\nLater!', { start: 15, end: 15 })
  answer()
  await pressing

  // Assert
  expect(store.getSnapshot().text).toBe('Tea\nLater!')
  expect(store.lastStep()).toBeNull()
})

// Value: protects=the way back that "Undo" below the note still offers; fails_when=Command+Z stops once the typing after a finish is gone; no_claim=how many steps the browser makes of the typing.
test('Command+Z goes on with the finished line when the typing after it is gone', async () => {
  // Arrange
  const { store } = await createFixture('Tea')
  await store.completeAt(0)
  store.edit('- [x] Tea\nNext', { start: 9, end: 9 })
  expect(await pressUndo(store)).toBe(false)

  // Act: the browser takes the typing back.
  store.editBack('- [x] Tea', -1)
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('Tea')
})

// Value: protects=the record of each line; fails_when=the browser goes back to a text, and a record comes to another line because both look alike in the text; no_claim=the keys, see line-marks.test.ts.
test.each([
  [
    'a paste of the same lines in another order',
    'Tea\nMilk',
    '- [x] Milk\n- [x] Tea',
    0,
    20,
  ],
  ['deleting the first of two equal lines', 'Tea\nTea', '- [x] Tea', 0, 10],
])(
  'after %s, a step back gives each line its own record',
  async (_how, note, text, start, end) => {
    // Arrange
    const { store, worker } = await createFixture(note)
    await store.completeLines(0, note.length)
    const before = store.getSnapshot().text
    const records = [store.completionAt(0), store.completionAt(10)]
    store.edit(text, { start, end })
    await store.flush()
    await store.settleCorrections()

    // Act
    store.editBack(before, -1)
    await store.flush()
    await store.settleCorrections()

    // Assert
    expect([store.completionAt(0), store.completionAt(10)]).toEqual(records)
    expect(await finishedTitles(worker)).toEqual(note.split('\n').sort())
  },
)

// Value: protects=whole words; fails_when=the caret stays where it was while a finish moves the words, so that the next letter lands in another one; no_claim=a caret in another line.
test('the caret keeps its place in the words when a line with a space at its end is finished', async () => {
  // Arrange
  const { store } = await createFixture('Water plants ')

  // Act
  const finishing = store.completeAt(0)
  store.edit('Water plXants ', { start: 8, end: 8 })
  store.setSelection({ start: 9, end: 9, direction: 'none' })
  await finishing

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Water plXants ')
  expect(store.getSelection()).toMatchObject({ start: 15, end: 15 })
})

// Value: protects=the last letters of a full note; fails_when=the mark of a finish takes the room that a letter was promised, and nothing can be saved any more; no_claim=a note that was too long before.
test('a letter that fits into a full note while a line is being finished is saved', async () => {
  // Arrange
  const rest = 'x'.repeat(50_994)
  const { store } = await createFixture(`Tea\n${rest}`)

  // Act
  const finishing = store.completeAt(0)
  store.edit(`Tesa\n${rest}`, { start: 2, end: 2 })
  await finishing

  // Assert
  expect(await store.flush()).toBe(true)
  expect(store.getSnapshot().text).toBe(`- [x] Tesa\n${rest}`)
})

test('finishing a line again does not take the caret of another finished line with it', async () => {
  // Arrange
  const { store } = await createFixture('Tea\nMilk')
  await store.completeLines(0, 8)
  await pressUndo(store)
  store.setSelection({ start: 7, end: 7, direction: 'none' })

  // Act
  expect(store.redoStep()).toBe(true)
  await store.inTurn(async () => undefined)

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Tea\n- [x] Milk')
  expect(store.isJustFinished()).toBe(false)
})

test('the same words typed once more do not make Command+Z open a line', async () => {
  // Arrange
  const { store } = await createFixture('Tea\nMilk')
  await store.completeAt(0)
  store.edit('- [x] Tea\nOat', { start: 10, end: 14 })

  // Act
  store.edit('- [x] Tea\nMilk', { start: 10, end: 13 })

  // Assert
  expect(await pressUndo(store)).toBe(false)
})

// Value: protects=writing that nobody finished; fails_when=a pasted line gets the record of the line that it was pasted into; no_claim=none beyond protects.
test('a line that is pasted into one that is being finished stays open', async () => {
  // Arrange
  const { store, worker } = await createFixture('Cold Tea')

  // Act
  const finishing = store.completeAt(0)
  store.edit('Coffee\nHot Tea', { start: 0, end: 4 })
  await finishing
  await store.flush()
  await store.settleCorrections()

  // Assert
  expect(store.getSnapshot().text).toBe('Coffee\n- [x] Hot Tea')
  expect(await finishedTitles(worker)).toEqual(['Hot Tea'])
})

// Value: protects=the record of each line; fails_when=the note has had the same text twice, and a step back takes the rows of the wrong one; no_claim=the steps of the browser itself.
test('a step back to a text that the note had twice takes the rows from before', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea\nLater')
  await store.completeAt(0)
  const record = store.completionAt(0)
  const copied = '- [x] Tea\nLater!'
  store.edit(copied, { start: 15, end: 15 })
  store.edit('- [x] Milk\nLater!', { start: 6, end: 9 })
  store.setSelection({ start: 12, end: 12, direction: 'none' })
  await store.settleCorrections()
  store.edit(copied, { start: 0, end: 17 })
  await store.flush()

  // Act
  store.editBack('- [x] Milk\nLater!', -1)
  store.editBack(copied, -1)
  await store.settleCorrections()

  // Assert
  expect(store.completionAt(0)).toBe(record)
  expect(await finishedTitles(worker)).toEqual(['Tea'])
})

// Value: protects=the record of a deleted line; fails_when=it takes the words of the line below, so that Details lists those twice and the deleted ones not at all; no_claim=the hidden marks, see line-marks.test.ts.
test('deleting a finished line up to the words of the next one leaves the record of each', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea\nMilk\nLater')
  await store.completeLines(0, 8)
  const milk = store.completionAt(10)

  // Act
  store.edit('- [x] Milk\nLater', { start: 6, end: 16 })
  await store.settleCorrections()
  await store.flush()

  // Assert
  expect(store.completionAt(0)).toBe(milk)
  expect(await finishedTitles(worker)).toEqual(['Milk', 'Tea'])
})

test('Command+Z takes all typing back before it opens the line', async () => {
  // Arrange
  const { store } = await createFixture('Tea\nMilk')
  await store.completeAt(0)
  store.edit('- [x] Tea\nOat', { start: 10, end: 14 })
  store.edit('- [x] Tea\nMilk', { start: 10, end: 13 })
  store.edit('- [x] Tea\nMilk!', { start: 14, end: 14 })

  // Act / Assert
  store.editBack('- [x] Tea\nMilk', -1)
  expect(store.hasLineStep()).toBe(false)
  store.editBack('- [x] Tea\nOat', -1)
  expect(store.hasLineStep()).toBe(false)
  store.editBack('- [x] Tea\nMilk', -1)
  expect(store.hasLineStep()).toBe(true)
})
