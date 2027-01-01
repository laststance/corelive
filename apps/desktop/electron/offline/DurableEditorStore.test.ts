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

// Value: protects=a finished line that was only selected; fails_when=Undo of a letter in another line takes the record from it, so that Undo in Details cannot open it; no_claim=the keys, see finished-lines.test.ts.
test('a finished line that was selected while Undo brought back a letter below it can still be opened', async () => {
  // Arrange
  const { store } = await createFixture('Tea\nCall Adam')
  await store.completeAt(1)
  const id = store.getSnapshot().notice!.id
  store.edit('- [x] Tea\nCall Ada', { start: 18, end: 19 })
  await store.flush()

  // Act
  store.edit('- [x] Tea\nCall Adam', { start: 0, end: 18, isHistory: true })
  await store.flush()
  await store.command({
    type: 'undo',
    commandId: randomUUID(),
    completionId: id,
  })

  // Assert
  expect(store.getSnapshot().text).toBe('Tea\nCall Adam')
})

// Value: protects=the record of each of two equal lines; fails_when=the line that is left after Redo gets the record of the one that Redo took away; no_claim=that it keeps its own, see issue 392.
test('when Redo takes away one of two equal finished lines that are selected, the other one gets no record of it', async () => {
  // Arrange
  const { store, worker } = await createFixture('Tea\nTea\nLater')
  await store.completeAt(1)
  await store.completeAt(11)
  await store.flush()
  const before = (await worker.call('open', null)).draft.rows
  expect(before.map((row) => Boolean(row.completionId))).toEqual([
    true,
    true,
    false,
  ])

  // Act
  store.edit('- [x] Tea\nLater', { start: 0, end: 25, isHistory: true })
  await store.flush()

  // Assert
  const { rows } = (await worker.call('open', null)).draft
  expect(rows.map((row) => row.text)).toEqual(['- [x] Tea', 'Later'])
  expect(rows[0]?.completionId).toBeUndefined()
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

/** Does what an agent does in the open app: it changes the workspace, and main tells the window.
 * @example await asAgent(fixture, { type: 'correctTime', commandId, completionId, completedAt })
 */
async function asAgent(
  { worker, publish }: Awaited<ReturnType<typeof createFixture>>,
  command: WorkspaceCommand,
): Promise<void> {
  const { writtenDraft: _, ...workspace } = await worker.call(
    'command',
    command,
  )
  publish({ phase: 'ready', generation: 0, sync: LOCAL_ONLY_SYNC, workspace })
}

/** Lists the finished lines as Details does, each with the row that it has.
 * @example const [run] = await readRecords(worker)
 */
async function readRecords(worker: WorkspaceWorkerClient) {
  const { completions } = await worker.call('undoHistory', {
    offset: 0,
    limit: 20,
  })
  return completions
}

// Value: protects=the time of a finished line; fails_when=Shift+Command+Z comes before the answer to Command+Z and takes the next line with the same words; no_claim=how long an answer takes.
test('Shift+Command+Z before the answer to Command+Z finishes nothing, and the next press finishes the same line', async () => {
  // Arrange
  const fixture = await createFixture('Run\nRun')
  const { store, worker } = fixture
  await store.completeAt(0)
  const [before] = await readRecords(worker)
  const answer = fixture.hold('undo')
  const undoing = store.undo(store.lastFinish()!.id)
  await answer.ready()

  // Act
  const isTaken = store.redoFinish()
  answer.release()
  await undoing
  await store.flush()

  // Assert
  expect(isTaken).toBe(true)
  expect(store.getSnapshot().text).toBe('Run\nRun')
  expect(await readRecords(worker)).toEqual([])

  // Act
  store.redoFinish()
  await store.flush()

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Run\nRun')
  expect(await readRecords(worker)).toMatchObject([
    { lineId: before!.lineId, completedAt: before!.completedAt },
  ])
})

/** Finishes Tea and Run and takes both back, so that Shift+Command+Z finishes Tea first and then Run.
 * @example const { fixture, times } = await undoTwoLines()
 */
async function undoTwoLines() {
  const fixture = await createFixture('Tea\nRun')
  const { store, worker } = fixture
  await store.completeAt(0)
  await store.completeAt(10)
  const times = Object.fromEntries(
    (await readRecords(worker)).map((line) => [line.title, line.completedAt]),
  )
  await store.undo(store.lastFinish()!.id)
  await store.undo(store.lastFinish()!.id)
  return { fixture, times }
}

// Value: protects=the time of a line that is finished again; fails_when=its row is free until the line before it is done, and Command+Enter takes it with the time of now; no_claim=none beyond protects.
test('Command+Enter on a line that Shift+Command+Z finishes already changes nothing', async () => {
  // Arrange
  const { fixture, times } = await undoTwoLines()
  const { store, worker } = fixture
  const answer = fixture.hold('complete')
  store.redoFinish()
  await answer.ready()
  store.redoFinish()

  // Act
  const finishing = store.completeAt(5)
  answer.release()
  await store.flush()

  // Assert
  await expect(finishing).resolves.toBe(false)
  expect(store.getSnapshot().text).toBe('- [x] Tea\n- [x] Run')
  const records = await readRecords(worker)
  expect(
    Object.fromEntries(records.map((line) => [line.title, line.completedAt])),
  ).toEqual(times)
})

// Value: protects=a file that has what somebody did before Command+S; fails_when=the second of two lines is finished only after the file was written; no_claim=the file itself, see NoteFiles.test.ts.
test('a file save has both lines that Shift+Command+Z finished before it', async () => {
  // Arrange: main reads the note for the file as soon as the window answers.
  const { fixture } = await undoTwoLines()
  const { store, replyFlush } = fixture
  const confirmed: string[] = []
  replyFlush.mockImplementation(async () => {
    confirmed.push(store.getSnapshot().text)
    return true
  })
  const answer = fixture.hold('complete')
  store.redoFinish()
  await answer.ready()
  store.redoFinish()

  // Act
  fixture.requestFileFlush()
  answer.release()

  // Assert
  await vi.waitFor(() => expect(confirmed).toHaveLength(1))
  expect(confirmed).toEqual(['- [x] Tea\n- [x] Run'])
})

// Value: protects=a line that somebody finishes again on the way to another category; fails_when=the other note is open before the line is looked for, and nothing can finish it any more; no_claim=none beyond protects.
test('Shift+Command+Z just before another category opens finishes the line in its note', async () => {
  // Arrange
  const fixture = await createFixture('Tea')
  const { store, worker } = fixture
  await store.completeAt(0)
  const [before] = await readRecords(worker)
  await store.undo(store.lastFinish()!.id)
  const answer = fixture.hold('select')
  const selecting = store.command({
    type: 'select',
    commandId: randomUUID(),
    categoryId: CATEGORY_TWO,
  })
  await answer.ready()

  // Act
  store.redoFinish()
  answer.release()
  await selecting
  await store.flush()

  // Assert
  await vi.waitFor(async () =>
    expect(await readRecords(worker)).toMatchObject([
      { title: 'Tea', completedAt: before!.completedAt },
    ]),
  )
  const { draft } = await worker.call('draft', { categoryId: CATEGORY_ONE })
  expect(draft.rows.map(({ text }) => text)).toEqual(['- [x] Tea'])
})

// Value: protects=words that an agent wrote; fails_when=they stand in the row of the undone line and get its time; no_claim=what the agent sees.
test('Shift+Command+Z finishes nothing when an agent gave the row other words', async () => {
  // Arrange
  const fixture = await createFixture('Tea')
  const { store, worker } = fixture
  await store.completeAt(0)
  await store.undo(store.lastFinish()!.id)
  const { draft } = await worker.call('draft', { categoryId: CATEGORY_ONE })
  await asAgent(fixture, {
    type: 'save',
    commandId: randomUUID(),
    categoryId: CATEGORY_ONE,
    baseRevision: draft.revision,
    rows: [{ id: draft.rows[0]!.id, text: 'Coffee' }],
  })

  // Act
  store.redoFinish()
  await store.flush()

  // Assert
  expect(store.getSnapshot()).toMatchObject({ text: 'Coffee', error: null })
  expect(await readRecords(worker)).toEqual([])
})

// Value: protects=a corrected time and category; fails_when=Undo and Shift+Command+Z bring back those from before the correction; no_claim=a correction after the Undo.
test('Shift+Command+Z keeps the time and the category that an agent gave the line', async () => {
  // Arrange
  const fixture = await createFixture('Tea')
  const { store, worker } = fixture
  await store.completeAt(0)
  const completionId = store.lastFinish()!.id
  await asAgent(fixture, {
    type: 'correctTime',
    commandId: randomUUID(),
    completionId,
    completedAt: 1_767_225_600_000,
  })
  await asAgent(fixture, {
    type: 'moveCompletion',
    commandId: randomUUID(),
    completionId,
    categoryId: CATEGORY_TWO,
  })
  await store.undo(completionId)

  // Act
  store.redoFinish()

  // Assert
  await vi.waitFor(async () =>
    expect(await readRecords(worker)).toMatchObject([
      {
        title: 'Tea',
        completedAt: 1_767_225_600_000,
        categoryId: '00000000-0000-4000-8000-000000000002',
      },
    ]),
  )
  expect(store.getSnapshot().text).toBe('- [x] Tea')
})

// Value: protects=words that an agent wrote; fails_when=Command+Enter waits for a save, the agent changes the row meanwhile, and the new words are finished; no_claim=a change after the line was finished.
test('Command+Enter that waits finishes nothing when an agent gave the row other words meanwhile', async () => {
  // Arrange
  const fixture = await createFixture('Tea\nRead')
  const { store, worker } = fixture
  const save = fixture.hold('save')
  store.edit('Tea\nReading', { start: 8, end: 8 })
  const saving = store.flush()
  await save.ready()
  const finishing = store.completeAt(0)

  // Act
  const { draft } = await worker.call('draft', { categoryId: CATEGORY_ONE })
  await asAgent(fixture, {
    type: 'save',
    commandId: randomUUID(),
    categoryId: CATEGORY_ONE,
    baseRevision: draft.revision,
    rows: draft.rows.map((row) =>
      row.text === 'Tea' ? { ...row, text: 'Coffee' } : row,
    ),
  })
  save.release()
  await saving

  // Assert
  await expect(finishing).resolves.toBe(false)
  expect(store.getSnapshot()).toMatchObject({
    text: 'Coffee\nReading',
    error: 'The line changed before it could be completed. Try again.',
  })
  expect(await readRecords(worker)).toEqual([])
})

// Value: protects=one line for one finished thing, and its record; fails_when=Undo adds the words of a line that was cut and pasted, or opens that row by its words; no_claim=what the writer does about it.
test.each([
  ['the same note', CATEGORY_ONE, 'Read\n- [x] Tea'],
  ['another note', CATEGORY_TWO, 'Destination writing\n- [x] Tea'],
])(
  'Undo changes nothing after the finished line was cut and pasted into %s',
  async (_where, categoryId, text) => {
    // Arrange
    const { store, worker } = await createFixture('Tea\nRead')
    await store.completeAt(0)
    const [record] = await readRecords(worker)
    store.edit('Read', { start: 0, end: 10 })
    await store.command({
      type: 'select',
      commandId: randomUUID(),
      categoryId,
    })
    const end = text.length - '\n- [x] Tea'.length
    store.edit(text, { start: end, end })
    await store.flush()

    // Act
    const noteId = await store.undo(record!.id)

    // Assert
    expect(noteId).toBeNull()
    expect(store.getSnapshot()).toMatchObject({
      text,
      error: 'That change could not be applied. Your writing is still saved.',
    })
    expect(await readRecords(worker)).toEqual([record])
  },
)

// Value: protects=a word that an input method still holds open; fails_when=the mark of the finished line is written above it, and Chromium ends the word in the middle; no_claim=what an input method sends, which was tried in Chromium.
test('the mark of a finished line waits for the end of a word that was started before it came', async () => {
  // Arrange
  const fixture = await createFixture('Tea')
  const { store, worker } = fixture
  const answer = fixture.hold('complete')
  const finishing = store.completeAt(3)
  await answer.ready()
  store.setComposing(true)
  store.edit('Tea\n', { start: 3, end: 3 })
  store.edit('Tea\nｋ', { start: 4, end: 4 })

  // Act
  answer.release()
  await finishing

  // Assert
  expect(store.getSnapshot().text).toBe('Tea\nｋ')

  // Act
  store.edit('Tea\n川', { start: 5, end: 5 })
  store.setComposing(false)

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Tea\n川')
  await store.flush()
  const { draft } = await worker.call('open', null)
  expect(draft.rows.map(({ text }) => text)).toEqual(['- [x] Tea', '川'])
  expect(await readRecords(worker)).toMatchObject([
    { title: 'Tea', lineId: draft.rows[0]!.id },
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

/** Finishes the first line of a note and asks for its Undo, whose answer waits until the test lets it go.
 * @example const { store, answer, undoing } = await undoWithLateAnswer('Call Ada')
 */
async function undoWithLateAnswer(text: string) {
  const fixture = await createFixture(text)
  const { store, host } = fixture
  await store.completeAt(0)
  const { id } = store.lastFinish()!
  const apply = host.command
  let answer = (): void => undefined
  const isAllowed = new Promise<void>((resolve) => {
    answer = resolve
  })
  const command = vi.fn(apply).mockImplementationOnce(async (...sent) => {
    const result = await apply(...sent)
    await isAllowed
    return result
  })
  host.command = command
  const undoing = store.undo(id)
  await vi.waitFor(() => expect(command).toHaveBeenCalledOnce())
  return { ...fixture, answer, undoing }
}

// Value: protects=a line that somebody takes back and goes on writing in at once; fails_when=the letters bring back its mark, and the line is struck without a record; no_claim=where the caret is, which finished-lines.test.ts has.
test.each([
  ['Call Ada', '- [x] Call dear Ada', 'Call dear Ada'],
  ['- [ ] Call Ada', '- [x] Call dear Ada', '- [ ] Call dear Ada'],
  ['  Call Ada', '- [x] Call dear Ada', '  Call dear Ada'],
  ['  - [ ] Call Ada', '  - [x] Call dear Ada', '  - [ ] Call dear Ada'],
])(
  'letters that come into %j before Undo has answered are in the open line',
  async (line, written, opened) => {
    // Arrange
    const { store, worker, answer, undoing } = await undoWithLateAnswer(
      `${line}\nLater`,
    )
    const place = written.indexOf('dear')

    // Act: letter by letter, as they are typed.
    for (let count = 1; count <= 'dear '.length; count++)
      store.edit(`${written.slice(0, place + count)}Ada\nLater`, {
        start: place + count - 1,
        end: place + count - 1,
      })
    answer()
    await undoing
    await store.flush()

    // Assert
    expect(store.getSnapshot().text).toBe(`${opened}\nLater`)
    const { draft } = await worker.call('draft', { categoryId: CATEGORY_ONE })
    expect(draft.rows.map(({ text }) => text)).toEqual([opened, 'Later'])
    expect(draft.rows.some(({ completionId }) => completionId)).toBe(false)
  },
)

// Value: protects=a word of an input method; fails_when=the answer to Undo takes the mark away in the middle of the word, and the browser ends it there; no_claim=the input methods of macOS.
test('the answer to Undo waits for the end of a word of an input method', async () => {
  // Arrange
  const { store, answer, undoing } = await undoWithLateAnswer('Call Ada')
  store.setComposing(true)
  store.edit('- [x] Call にAda', { start: 11, end: 11 })

  // Act
  answer()
  await undoing

  // Assert
  expect(store.getSnapshot().text).toBe('- [x] Call にAda')

  // Act
  store.edit('- [x] Call 日本Ada', { start: 11, end: 12 })
  store.setComposing(false)

  // Assert
  expect(store.getSnapshot().text).toBe('Call 日本Ada')
})

// Value: protects=the next line after a finished one; fails_when=an Undo leaves the note as if nothing had been finished, and the next thing goes into the struck line; no_claim=the new line itself, which the text field writes.
test('after Undo, writing at the end of another finished line still starts a new one', async () => {
  // Arrange
  const { store } = await createFixture('Tea\nBread')
  await store.completeAt(0)
  await store.completeAt('- [x] Tea\n'.length)
  const undoing = store.undo(store.lastFinish()!.id)
  const isAfterFinishMeanwhile = store.isAfterFinish()

  // Act
  await undoing

  // Assert
  expect(isAfterFinishMeanwhile).toBe(false)
  expect(store.isAfterFinish()).toBe(true)
  expect(store.getSnapshot().text).toBe('- [x] Tea\nBread')
})

// Value: protects=the time of a line whose long title was cut inside an emoji by an older version; fails_when=the title is asked before the row, so that an equal line above gets the time; no_claim=how new titles are cut, see liveEditorUtils.test.ts.
test('"Finish again" finds its own row when the title ends with half an emoji', async () => {
  // Arrange
  const words = `${'a'.repeat(254)}😀`
  const { store, worker } = await createFixture(`${words}\n${words}`)
  await store.completeAt(words.length + 1)
  const { completions } = await worker.call('undoHistory', {
    offset: 0,
    limit: 20,
  })
  const line = { ...completions[0]!, title: `${'a'.repeat(254)}\ud83d` }
  const noteId = await store.undo(line.id)

  // Act
  const result = await store.finishAgain(line, noteId!)

  // Assert
  expect(result).toBe('finished')
  expect(store.getSnapshot().text).toBe(`${words}\n- [x] ${words}`)
})

// Value: protects=an old line and its time; fails_when=new words in its row reach the record after it went into the archive, and "Finish again" gives the time to an equal line; no_claim=when lines are archived, see WorkspaceArchive.test.ts.
test('a line that was archived and then corrected keeps its words and its time', async () => {
  // Arrange
  const { store, worker } = await createFixture('Coffee\nTea')
  const line = {
    completionId: randomUUID(),
    completedAt: Date.now() - 72 * 60 * 60 * 1000,
    timezone: 'Asia/Tokyo',
  }
  await store.completeAt(7, line)
  await worker.call('archive', null)

  // Act: the words get replaced, and the caret goes to the first line.
  store.edit('Coffee\n- [x] Coffee', { start: 13, end: 16 })
  store.setSelection({ start: 0, end: 0, direction: 'none' })
  // The save waits for a pause in the typing and for the disk. On a slow machine that is more than the usual second.
  await vi.waitFor(() => expect(store.getSnapshot().save).toBe('saved'), {
    timeout: 4_000,
  })

  // Assert
  const { completions } = await worker.call('undoHistory', {
    offset: 0,
    limit: 20,
  })
  expect(completions).toMatchObject([
    { title: 'Tea', completedAt: line.completedAt },
  ])

  // Act
  const again = completions[0]!
  const note = await store.undo(again.id)
  await store.finishAgain(again, note!)

  // Assert
  expect(store.getSnapshot().text).toBe('Coffee\n- [x] Tea\n- [x] Coffee')
})
