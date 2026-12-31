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
  clearDelayMs = 0,
) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-editor-store-'))
  await initializeDeviceWorkspace(directory, {
    categoryCount: 2,
    notes: { 1: text, 2: 'Destination writing' },
    removedCategories,
    settings: {
      liveEditorClearOnComplete: clear,
      liveEditorClearDelayMs: clearDelayMs,
    },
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
    onStep: () => () => undefined,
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

/** Does what the key does in LiveEditor. */
const pressUndo = async (
  store: Awaited<ReturnType<typeof createFixture>>['store'],
): Promise<void> =>
  store.inTurn(async () => {
    const step = store.lastStep()
    if (step?.kind === 'finish') await store.undo(step.line.id)
    else if (step) await store.takeBack(step)
  })

/** The words of the check marks in the open note that belong to a record. */
const signsWithRecord = async (
  store: Awaited<ReturnType<typeof createFixture>>['store'],
): Promise<string[]> => {
  const words: string[] = []
  let start = 0
  for (const row of store.getSnapshot().text.split('\n')) {
    if (store.completionAt(start))
      words.push(row.trim().slice('- [x]'.length).trim())
    start += row.length + 1
  }
  return words.sort()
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

  // Act: the letters are newer than the press on the check mark.
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('Tea\nLater')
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

// Value: protects=every word that somebody deletes or finishes; fails_when=Command+Z stops at a finish, takes steps back in another order, or writes into a wrong place; no_claim=how the letters of one word are put together, see textHistory.test.ts.
test('Command+Z goes back through typing, a finish, an opened line and a deleted paragraph, and Shift+Command+Z forward again', async () => {
  // Arrange
  const { store, worker } = await createFixture('A long paragraph\nTea')
  const texts = [store.getSnapshot().text]
  const remember = (): number => texts.push(store.getSnapshot().text)

  // Act
  store.edit('\nTea', { start: 0, end: 16 })
  remember()
  await store.completeAt(1)
  remember()
  store.edit('\n- [x] Tea\nMore', { start: 10, end: 10 })
  remember()
  const line = (await store.finishedLineAt(1))!
  await store.undo(line.id, line)
  remember()
  store.edit('Tea\nMore', { start: 0, end: 1 })
  remember()

  // Assert
  expect(texts).toEqual([
    'A long paragraph\nTea',
    '\nTea',
    '\n- [x] Tea',
    '\n- [x] Tea\nMore',
    '\nTea\nMore',
    'Tea\nMore',
  ])
  for (const text of texts.slice(0, -1).reverse()) {
    await pressUndo(store)
    expect(store.getSnapshot().text).toBe(text)
  }
  await pressUndo(store)
  expect(store.getSnapshot().text).toBe('A long paragraph\nTea')

  // Act / Assert
  for (const text of texts.slice(1)) {
    await store.inTurn(async () => store.redoStep())
    expect(store.getSnapshot().text).toBe(text)
  }
  await store.flush()
  expect(await finishedTitles(worker)).toEqual([])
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

// Value: protects=the words of an agent; fails_when=Command+Z for older typing writes over them or into another place; no_claim=what the agent may do.
test('typing is taken back at its place after an agent wrote above it', async () => {
  // Arrange
  const fixture = await createFixture('One')
  const { store, worker, host, publish } = fixture
  store.edit('One\nTwo', { start: 3, end: 3 })
  await store.flush()
  const { draft } = await worker.call('draft', { categoryId: CATEGORY_ONE })
  const { writtenDraft: _written, ...workspace } = await worker.call(
    'command',
    {
      type: 'save',
      commandId: randomUUID(),
      categoryId: CATEGORY_ONE,
      baseRevision: draft.revision,
      rows: [{ id: randomUUID(), text: 'From an agent' }, ...draft.rows],
    },
  )
  const snapshot = await host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('Workspace not prepared')
  publish({ ...snapshot, workspace })
  expect(store.getSnapshot().text).toBe('From an agent\nOne\nTwo')

  // Act
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('From an agent\nOne')
})

// Value: protects=the text and the records in any order of steps; fails_when=going back to the start and forward again ends anywhere else; no_claim=other seeds, which were tried by hand.
test.each([1, 2, 3])(
  'a long mix of steps goes back to its start and forward to its end (seed %i)',
  async (seed) => {
    // Arrange
    const start = 'One\n- [ ] Two\n  Three  \n\nFour'
    const { store, worker } = await createFixture(start)
    let state = seed
    const random = (below: number): number => {
      state = (state * 48271) % 2147483647
      return state % below
    }

    // Act
    for (let count = 0; count < 25; count++) {
      const { text } = store.getSnapshot()
      const at = random(text.length + 1)
      const caret = { start: at, end: at, direction: 'none' as const }
      store.setSelection(caret)
      const kind = random(6)
      if (kind === 0) await store.completeAt(at)
      else if (kind === 1) {
        const line = await store.finishedLineAt(at)
        // A check mark without words opens nothing.
        const row = text
          .slice(text.lastIndexOf('\n', at - 1) + 1)
          .split('\n')[0]!
        if (line && row.trim() !== '- [x]') await store.undo(line.id, line)
      } else if (kind === 2) {
        const end = Math.min(text.length, at + 1 + random(9))
        store.edit(text.slice(0, at) + text.slice(end), { start: at, end })
      } else {
        const words = ['a', 'b\n', ' ', 'Tea\nMilk', '\n'][random(5)]!
        store.edit(text.slice(0, at) + words + text.slice(at), caret)
      }
    }
    const end = store.getSnapshot().text
    const signs = await signsWithRecord(store)
    let steps = 0
    while (store.lastStep() && steps < 100) {
      await pressUndo(store)
      steps++
    }

    // Assert
    expect(store.getSnapshot().text).toBe(start)
    expect(await finishedTitles(worker)).toEqual([])

    // Act
    for (let step = 0; step < steps; step++) {
      await store.inTurn(async () => store.redoStep())
      // The field tells where its caret is after every step.
      store.setSelection(store.getSnapshot().selection)
      await store.flush()
    }
    await store.flush()
    await store.settleCorrections()

    // Assert
    expect(store.getSnapshot().text).toBe(end)
    expect(await signsWithRecord(store)).toEqual(signs)
    expect(await finishedTitles(worker)).toEqual(
      expect.arrayContaining(signs.filter((words) => words !== '')),
    )
  },
  // Each step is written to the disk.
  30_000,
)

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
  await store.inTurn(async () => store.redoStep())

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

// Value: protects=one record and one text for a line; fails_when=Command+Z after a line was cut to pieces in one go leaves a check mark without a record, and the next one adds the line a second time; no_claim=other ways to take a line apart, which the long mix of steps tries.
test('a finished line that was deleted in two parts comes back whole, with its record', async () => {
  // Arrange
  const { store } = await createFixture('Send the invoice\nLater')
  await store.completeAt(0)
  const record = store.completionAt(0)
  store.edit('- [x] Send the\nLater', { start: 14, end: 22 })
  store.edit('\nLater', { start: 0, end: 14 })

  // Act
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Send the invoice\nLater')
  expect(store.completionAt(0)).toBe(record)

  // Act
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('Send the invoice\nLater')
})

// Value: protects=writing that was deleted before another category was opened; fails_when=Command+Z has forgotten it, or writes over a line that an agent added meanwhile; no_claim=the menu of categories.
test('Command+Z still knows the typing of a note after another one was open', async () => {
  // Arrange
  const { store, worker } = await createFixture('A long paragraph\nTea')
  const select = async (categoryId: string): Promise<boolean> =>
    store.command({ type: 'select', commandId: randomUUID(), categoryId })
  store.edit('\nTea', { start: 0, end: 16 })
  await select(CATEGORY_TWO)
  store.edit('estination writing', { start: 0, end: 1 })
  await store.flush()
  const { draft } = await worker.call('draft', { categoryId: CATEGORY_ONE })
  await worker.call('command', {
    type: 'save',
    commandId: randomUUID(),
    categoryId: CATEGORY_ONE,
    baseRevision: draft.revision,
    rows: [...draft.rows, { id: randomUUID(), text: 'From an agent' }],
  })

  // Act
  await select(CATEGORY_ONE)
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('A long paragraph\nTea\nFrom an agent')

  // Act
  await select(CATEGORY_TWO)
  await pressUndo(store)

  // Assert: two deletions at the same place of two notes are two steps.
  expect(store.getSnapshot().text).toBe('Destination writing')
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
  await Promise.all([pressMark(store, 0), pressUndo(store)])

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Tea\nMilk!')

  // Act
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Tea\nMilk')
})

// Value: protects=what was deleted before a line cleared away, and the line that is meant; fails_when=the clearing cuts the older steps off, or Shift+Command+Z finishes the line above; no_claim=the delay.
test('with "Clear finished lines", Command+Z brings back the line and what was deleted before it', async () => {
  // Arrange
  const { store, worker, host, publish } = await createFixture(
    'Important\nTea\nMilk',
    true,
  )
  store.edit('Tea\nMilk', { start: 0, end: 10 })
  await store.completeAt(4)
  expect(store.getSnapshot().text).toBe('Tea')

  // Act
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('Tea\nMilk')

  // Act
  await store.inTurn(async () => store.redoStep())

  // Assert
  expect(store.getSnapshot().text).toBe('Tea')
  expect(await finishedTitles(worker)).toEqual(['Milk'])
  const snapshot = await host.snapshot()
  if (snapshot.phase === 'ready') publish(snapshot)

  // Act
  await pressUndo(store)
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('Important\nTea\nMilk')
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
  await store.inTurn(async () => store.redoStep())

  // Assert
  expect(store.getSnapshot().text).toBe('Coffee\n- [x] Milk')
})

// Value: protects=the older steps; fails_when=spaces around finished words stop Command+Z there; no_claim=none beyond protects.
test('Command+Z after an opened line with spaces gives them back and goes on', async () => {
  // Arrange
  const { store } = await createFixture('Old\nTea')
  store.edit('Tea', { start: 0, end: 4 })
  await store.completeAt(0)
  store.edit('- [x]  Tea ', { start: 6, end: 9 })
  await pressMark(store, 0)

  // Act
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('- [x]  Tea ')

  // Act
  for (let count = 0; count < 3; count++) await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('Old\nTea')
})

// Value: protects=the way forward in one note; fails_when=typing in another category takes Shift+Command+Z away; no_claim=the menu of categories.
test('Shift+Command+Z still works after typing in another category', async () => {
  // Arrange
  const { store } = await createFixture('')
  const select = async (categoryId: string): Promise<boolean> =>
    store.command({ type: 'select', commandId: randomUUID(), categoryId })
  store.edit('Important', { start: 0, end: 0 })
  await pressUndo(store)
  await select(CATEGORY_TWO)
  store.edit('Destination writing!', { start: 19, end: 19 })
  await select(CATEGORY_ONE)

  // Act
  await store.inTurn(async () => store.redoStep())

  // Assert
  expect(store.getSnapshot().text).toBe('Important')
})

// Value: protects=one text and one record for one line; fails_when=Command+Z after Undo in Details writes the words a second time; no_claim=the button in Details.
test.each([
  ['its words were deleted', { text: '- [x] \nMilk', start: 6, end: 9 }],
  ['it was cut', { text: 'Milk', start: 0, end: 10 }],
])(
  'after %s, Undo in Details brings the line back once, and Command+Z goes on before it',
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

    // Act
    await pressUndo(store)

    // Assert
    expect(store.getSnapshot().text).toBe('Old\nTea\nMilk')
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
  await pressUndo(store)
  await store.settleCorrections()

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Tea\nLater')
  expect(await finishedTitles(worker)).toEqual(['Tea'])

  // Act
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('Tea\nLater')
  expect(await finishedTitles(worker)).toEqual([])
})

// Value: protects=one record for one line; fails_when=Command+Z gives the words back without their record, so Command+Return finishes them twice; no_claim=main clearing it afterwards.
test('with a delay before it clears, a finished line that was changed and changed back keeps its record', async () => {
  // Arrange
  const { store } = await createFixture('Milk', true, [], 5000)
  await store.completeAt(0)
  const record = store.completionAt(0)
  expect(record).not.toBeNull()
  store.edit('- [x] Milky', { start: 10, end: 10 })
  await store.flush()

  // Act
  await pressUndo(store)
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Milk')
  expect(store.completionAt(0)).toBe(record)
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
  await pressUndo(store)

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

// Value: protects=the way back over a new sign-in; fails_when=the steps of the notes are gone when the session was renewed; no_claim=the sign-in itself.
test('Command+Z still works after a new sign-in on this Mac', async () => {
  // Arrange
  const { store, host, publish } = await createFixture('Tea')
  store.edit('', { start: 0, end: 3 })
  await store.flush()
  const snapshot = await host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('Workspace not prepared')

  // Act
  publish({ phase: 'opening', generation: 1 })
  publish({ ...snapshot, generation: 1 })
  await pressUndo(store)

  // Assert
  expect(store.getSnapshot().text).toBe('Tea')
})
