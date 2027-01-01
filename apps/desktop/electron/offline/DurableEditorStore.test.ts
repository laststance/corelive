import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type {
  OfflineEditorAPI,
  OfflineFlushRequest,
} from '@corelive/desktop-contract/offline-editor-api'
import type { DraftRow } from '@corelive/desktop-contract/offline-workspace'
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

/** Does what the key does in LiveEditor: without a line to take back, the browser undoes typing.
 * @returns Whether the key meant a line.
 */
const pressUndo = async (
  store: Awaited<ReturnType<typeof createFixture>>['store'],
): Promise<boolean> => {
  const line = store.lastFinish()
  if (line) await store.undo(line.id)
  return line !== null
}

/** The finished lines that Details would list: their words, and when they were finished. */
const finishedLines = async (
  worker: Awaited<ReturnType<typeof createFixture>>['worker'],
): Promise<{ id: string; title: string | null; completedAt: number }[]> =>
  (await worker.call('undoHistory', { offset: 0, limit: 100 })).completions.map(
    ({ id, title, completedAt }) => ({
      id,
      title,
      completedAt,
    }),
  )

/** Their words in the order of the alphabet. */
const finishedTitles = async (
  worker: Awaited<ReturnType<typeof createFixture>>['worker'],
): Promise<(string | null)[]> =>
  (await finishedLines(worker)).map(({ title }) => title).sort()

/** Lets an agent write a note while LiveEditor has it open. */
const writeByAgent = async (
  { worker, host, publish }: Awaited<ReturnType<typeof createFixture>>,
  write: (rows: DraftRow[]) => DraftRow[],
): Promise<void> => {
  const { draft } = await worker.call('draft', { categoryId: CATEGORY_ONE })
  const { writtenDraft: _written, ...workspace } = await worker.call(
    'command',
    {
      type: 'save',
      commandId: randomUUID(),
      categoryId: CATEGORY_ONE,
      baseRevision: draft.revision,
      rows: write(draft.rows),
    },
  )
  const snapshot = await host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('Workspace not prepared')
  publish({ ...snapshot, workspace })
}

// Value: protects=the words of Details and Your year; fails_when=a corrected typo stays in the record, or each letter is sent by itself; no_claim=lines that are joined, split or pasted over.
test('a corrected finished line gives its record the new words when the caret leaves it', async () => {
  // Arrange
  const { store, worker, command } = await createFixture('Pay teh rent\nLater')
  await store.completeAt(0)
  const record = store.completionAt(0)
  store.setSelection({ start: 13, end: 13, direction: 'none' })
  store.edit('- [x] Pay the rent\nLater', { start: 10, end: 13 })
  await store.flush()
  expect(await finishedTitles(worker)).toEqual(['Pay teh rent'])

  // Act
  store.setSelection({ start: 24, end: 24, direction: 'none' })
  await store.settleCorrections()

  // Assert
  expect(await finishedTitles(worker)).toEqual(['Pay the rent'])
  expect(store.completionAt(0)).toBe(record)
  const sent = command.mock.calls.map(([, { type }]) => type)
  expect(sent.filter((type) => type === 'correctWords')).toHaveLength(1)
})

// Value: protects=the record of each line, and what nobody finished; fails_when=an edit that is more than a correction of one line gives a record, or its words, to another row; no_claim=the hidden marks, see line-marks.test.ts.
test.each([
  {
    what: 'joining two finished lines with a space more before the words',
    note: '- [x]  Tea\n- [x] Milk\nLater',
    range: { start: 7, end: 17 },
    text: '- [x]  Milk\nLater',
    titles: ['Milk', 'Tea'],
  },
  {
    what: 'joining two finished lines at their words',
    note: '- [x] Tea\n- [x] Milk\nLater',
    range: { start: 6, end: 16 },
    text: '- [x] Milk\nLater',
    titles: ['Milk', 'Tea'],
  },
  {
    what: 'joining a finished line and an open one',
    note: '- [x] Tea\n- [ ] Milk\nLater',
    range: { start: 6, end: 16 },
    text: '- [x] Milk\nLater',
    titles: ['Tea'],
  },
  {
    what: 'splitting a finished line',
    note: '- [x] Tea\nLater',
    range: { start: 7, end: 7 },
    text: '- [x] T\nea\nLater',
    titles: ['Tea'],
  },
  {
    what: 'pasting two lines into a finished one',
    note: '- [x] Cold Tea\nLater',
    range: { start: 6, end: 10 },
    text: '- [x] Coffee\nHot Tea\nLater',
    titles: ['Cold Tea'],
  },
  {
    what: 'pasting a finished line over another one',
    note: '- [x] Tea\nLater',
    range: { start: 0, end: 9 },
    text: '- [x] Coffee\nLater',
    titles: ['Tea'],
  },
  {
    what: 'pasting words and a line break over the end of a finished line',
    note: '- [x] Tea\nLater',
    range: { start: 7, end: 10 },
    text: '- [x] Toast\nLater',
    titles: ['Tea'],
  },
  {
    what: 'words that look like a box of their own',
    note: '- [x] Milk\nLater',
    range: { start: 6, end: 10 },
    text: '- [x] - [ ] Milk\nLater',
    titles: ['Milk'],
  },
])('$what changes no record', async ({ note, range, text, titles }) => {
  // Arrange: the lines with a check mark are finished one after another.
  const { store, worker } = await createFixture(note.replaceAll('- [x] ', ''))
  for (const [index, line] of note.split('\n').entries()) {
    const before = store.getSnapshot().text.split('\n').slice(0, index)
    const start = before.reduce((sum, row) => sum + row.length + 1, 0)
    if (line.startsWith('- [x] ')) await store.completeAt(start)
  }
  // Finishing takes spaces around the words away.
  if (store.getSnapshot().text !== note) store.edit(note, { start: 6, end: 6 })
  await store.settleCorrections()
  const times = await finishedLines(worker)

  // Act
  store.edit(text, range)
  store.setSelection({
    start: text.length,
    end: text.length,
    direction: 'none',
  })
  await store.settleCorrections()
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe(text)
  expect(await finishedTitles(worker)).toEqual(titles)
  expect(await finishedLines(worker)).toEqual(times)
})

// Value: protects=writing that nobody finished; fails_when=the answer to a finish puts its check mark, or its record, on a row that has changed since; no_claim=how long an answer takes.
test.each([
  ['a paste before it', 'Tea', 'Teapot\nHot Tea', { start: 0, end: 0 }],
  ['Return inside it', 'Tea', 'T\nea', { start: 1, end: 1 }],
  [
    'a check mark pasted before a box in the words',
    'Explain - [ ] syntax',
    '- [x] Explain - [ ] syntax',
    { start: 0, end: 0 },
  ],
  ['other words', 'Tea', 'Tax notes', { start: 0, end: 3 }],
  [
    'a box pasted before the words',
    '- [ ] Milk',
    '- [ ] - [ ] Milk',
    { start: 6, end: 6 },
  ],
  ['a letter inside it', 'Tea', 'Tesa', { start: 2, end: 2 }],
])(
  'after %s while a line is being finished, the note keeps what was typed and the record what was finished',
  async (_what, line, text, range) => {
    // Arrange
    const { store, worker } = await createFixture(`${line}\nLater`)

    // Act
    const finishing = store.completeAt(0)
    store.edit(`${text}\nLater`, range)
    await finishing
    await store.flush()
    await store.settleCorrections()

    // Assert
    expect(store.getSnapshot().text).toBe(`${text}\nLater`)
    expect(store.completionAt(0)).toBeNull()
    expect(await finishedTitles(worker)).toEqual([
      line.replace(/^- \[ \] /, ''),
    ])
  },
)

// Value: protects=writing that nobody finished; fails_when=Retry after a lost answer finishes the words that took the place of the line; no_claim=the button.
test('words that replace a line after its answer was lost stay open after Retry', async () => {
  // Arrange
  const { store, worker, command, apply } = await createFixture('Tea\nLater')
  await store.flush()
  command.mockImplementationOnce(async (generation, input) => {
    await apply(generation, input)
    throw new Error('The answer got lost')
  })
  expect(await store.completeAt(0)).toBe(false)
  store.edit('TeXa\nLater', { start: 2, end: 2 })
  store.edit('Tax notes\nLater', { start: 0, end: 4 })

  // Act
  await store.retry()
  await store.settleCorrections()

  // Assert
  expect(store.getSnapshot().text).toBe('Tax notes\nLater')
  expect(await finishedTitles(worker)).toEqual(['Tea'])
})

// Value: protects=one record for one line; fails_when=a line that comes back gets the record of another one with the same words; no_claim=that the line gets its own record back.
test('of two equal finished lines, one that is cut and pasted takes no record along', async () => {
  // Arrange
  const { store, worker } = await createFixture('A\nA\nB')
  await store.completeLines(0, 3)
  store.edit('- [x] A\nB', { start: 0, end: 8 })
  store.edit('B', { start: 0, end: 8 })

  // Act
  store.edit('- [x] A\nB', { start: 0, end: 0 })
  await store.flush()

  // Assert
  expect(store.completionAt(0)).toBeNull()
  expect(await finishedTitles(worker)).toEqual(['A', 'A'])
})

test('a finished line that is dragged below an equal one takes no record along', async () => {
  // Arrange
  const { store, worker } = await createFixture('A\nA\nB\nC')
  await store.completeLines(0, 3)

  // Act: the browser tells no place for either half of it.
  store.edit('- [x] A\nB\nC')
  store.edit('- [x] A\nB\n- [x] A\nC')
  await store.flush()

  // Assert
  expect(store.completionAt(10)).toBeNull()
  expect(await finishedTitles(worker)).toEqual(['A', 'A'])
})

// Value: protects=the words of an agent; fails_when=a correction of the writer sends what an agent wrote into the same line later; no_claim=what the agent may do.
test('a corrected line that an agent changes before the caret leaves keeps the words of its record', async () => {
  // Arrange
  const fixture = await createFixture('Tea\nLater')
  const { store, worker } = fixture
  await store.completeAt(0)
  store.setSelection({ start: 9, end: 9, direction: 'none' })
  store.edit('- [x] Teas\nLater', { start: 9, end: 9 })
  await store.flush()
  await writeByAgent(fixture, ([first, ...rest]) => [
    { ...first!, id: randomUUID(), text: '- [x] Coffee' },
    ...rest,
  ])

  // Act
  store.setSelection({ start: 18, end: 18, direction: 'none' })
  await store.settleCorrections()

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Coffee\nLater')
  expect(await finishedTitles(worker)).toEqual(['Tea'])
})

// Value: protects=the rule of 0.34.0 for Command+Z; fails_when=a press on a check mark becomes a step, so that a key finishes a line with words, a time or a category that somebody else has changed since; no_claim=the button "Finish again", see NativeEditor.first-line.test.tsx.
test('a press on a check mark is no step of Command+Z and Shift+Command+Z', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea\nMilk')
  await store.completeLines(0, 8)

  // Act
  await store.undo(store.completionAt(10)!, true)

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Tea\nMilk')
  expect(store.redoFinish()).toBe(false)
  expect(store.lastFinish()).toMatchObject({ title: 'Tea' })
  expect(await finishedTitles(worker)).toEqual(['Tea'])
})

test('Command+Z after a press on a check mark leaves the finished lines of other notes alone', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea')
  const select = async (categoryId: string): Promise<boolean> =>
    store.command({ type: 'select', commandId: randomUUID(), categoryId })
  await store.completeAt(0)
  await select(CATEGORY_TWO)
  await store.completeAt(0)
  await select(CATEGORY_ONE)
  const pressing = store.undo(store.completionAt(0)!, true)

  // Act
  const isForLine = await pressUndo(store)
  await pressing

  // Assert
  expect(isForLine).toBe(false)
  expect(await finishedTitles(worker)).toEqual(['Destination writing'])
})

// Value: protects=writing that somebody else put there; fails_when="Finish again" beside the note finishes a line that has changed since it was opened; no_claim=its time, which is the one of a normal finish.
test('"Finish again" beside the note only finishes the line that was opened, while nobody has changed it', async () => {
  // Arrange
  const fixture = await createFixture('Tea\nLater')
  const { store, worker } = fixture
  await store.completeAt(0)
  const id = store.completionAt(0)!
  const rowId = store.rowOf(id)!
  await store.undo(id, true)
  const text = store.openText(rowId)!

  // Act
  await writeByAgent(fixture, ([first, ...rest]) => [
    { ...first!, text: 'Pay rent' },
    ...rest,
  ])

  // Assert
  expect(await store.finishOpened(rowId, text)).toBe(false)
  expect(store.getSnapshot().text).toBe('Pay rent\nLater')

  // Act
  await writeByAgent(fixture, ([first, ...rest]) => [
    { ...first!, text: 'Tea' },
    ...rest,
  ])

  // Assert
  expect(await store.finishOpened(rowId, text)).toBe(true)
  expect(store.getSnapshot().text).toBe('- [x] Tea\nLater')
  expect(await finishedTitles(worker)).toEqual(['Tea'])
})

// Value: protects=the letters of the note; fails_when=an opened line gets a box that nobody wrote, or loses letters that were typed while main opened it; no_claim=its check mark, which is only text then.
test('letters that are typed into a line while main opens it stay as they were typed', async () => {
  // Arrange
  const { store, worker } = await createFixture('Milk\nLater')
  await store.completeAt(0)
  store.edit('- [x] - [ ] Milk\nLater', { start: 6, end: 10 })
  await store.flush()

  // Act
  const opening = store.undo(store.completionAt(0)!, true)
  store.edit('- [x] - [ ] MiXlk\nLater', { start: 14, end: 14 })
  await opening
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] - [ ] MiXlk\nLater')
  expect(store.completionAt(0)).toBeNull()
  expect(await finishedTitles(worker)).toEqual([])
})

test('a line with corrected words opens with those words, its box and its spaces', async () => {
  // Arrange
  const { store } = await createFixture('  - [ ] Pay teh rent  \nLater')
  await store.completeAt(0)
  store.edit('  - [x] Pay the rent\nLater', { start: 12, end: 15 })

  // Act
  await store.undo(store.completionAt(0)!, true)

  // Assert
  expect(store.getSnapshot().text).toBe('  - [ ] Pay the rent  \nLater')
})

test('Shift+Command+Z finishes the line that Command+Z opened, also when an agent wrote above it', async () => {
  // Arrange
  const fixture = await createFixture('Coffee\nTea', true)
  const { store, worker } = fixture
  await store.completeAt(7)
  await pressUndo(store)
  await writeByAgent(fixture, (rows) => [
    { id: randomUUID(), text: 'Water' },
    ...rows,
  ])

  // Act
  expect(store.redoFinish()).toBe(true)

  // Assert
  await vi.waitFor(() => expect(store.getSnapshot().text).toBe('Water\nCoffee'))
  expect(await finishedTitles(worker)).toEqual(['Tea'])
})

// Value: protects=the line of an agent; fails_when=Shift+Command+Z finishes the words that the agent wrote into the row of the finished line; no_claim=how an agent writes.
test('Shift+Command+Z finishes the line that came back, and not what an agent wrote in its place', async () => {
  // Arrange
  const fixture = await createFixture('Tea\nMilk')
  const { store, worker } = fixture
  await store.completeAt(0)
  await writeByAgent(fixture, ([row, ...others]) => [
    { ...row!, text: 'Water' },
    ...others,
  ])
  const [{ id } = { id: '' }] = await finishedLines(worker)
  await store.undo(id)

  // Act
  expect(store.redoFinish()).toBe(true)

  // Assert
  await vi.waitFor(async () =>
    expect(await finishedTitles(worker)).toEqual(['Tea']),
  )
  expect(store.getSnapshot().text.split('\n').sort()).toEqual([
    '- [x] Tea',
    'Milk',
    'Water',
  ])
})

// Value: protects=the line of an agent; fails_when=Shift+Command+Z clears another line than the one that Undo brought back into a note that was not open; no_claim=the button in Details.
test('with "Clear finished lines", Shift+Command+Z clears the line that came back, and not the one of an agent', async () => {
  // Arrange
  const fixture = await createFixture('Coffee\nTea', true)
  const { store, worker } = fixture
  const select = async (categoryId: string): Promise<boolean> =>
    store.command({ type: 'select', commandId: randomUUID(), categoryId })
  await store.completeAt(7)
  const [{ id } = { id: '' }] = await finishedLines(worker)
  await select(CATEGORY_TWO)
  await writeByAgent(fixture, (rows) => [
    { id: randomUUID(), text: 'Water' },
    ...rows,
  ])
  await store.undo(id)
  await select(CATEGORY_ONE)
  expect(store.getSnapshot().text).toBe('Water\nCoffee\nTea')

  // Act
  expect(store.redoFinish()).toBe(true)

  // Assert
  await vi.waitFor(() => expect(store.getSnapshot().text).toBe('Water\nCoffee'))
  expect(await finishedTitles(worker)).toEqual(['Tea'])
})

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

test('a finished line is being corrected until the caret leaves it', async () => {
  // Arrange
  const { store } = await createFixture('Tea\nLater')
  await store.completeAt(0)

  // Act
  store.setSelection({ start: 9, end: 9, direction: 'none' })
  store.edit('- [x] Te\nLater', { start: 8, end: 9 })
  store.setSelection({ start: 8, end: 8, direction: 'none' })

  // Assert
  expect(store.isCorrecting(8)).toBe(true)

  // Act
  store.setSelection({ start: 14, end: 14, direction: 'none' })
  store.setSelection({ start: 8, end: 8, direction: 'none' })

  // Assert
  expect(store.isCorrecting(8)).toBe(false)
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

// Value: protects=whole words; fails_when=the caret stays where it was while a finish moves the words, so that the next letter lands in another one; no_claim=a caret in another line.
test('the caret keeps its place in the words when a line with a space at its end is finished', async () => {
  // Arrange
  const { store } = await createFixture('Water plants ')
  store.setSelection({ start: 8, end: 8, direction: 'none' })

  // Act
  await store.completeAt(8)

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Water plants')
  expect(store.getSelection()).toMatchObject({ start: 14, end: 14 })
})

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
