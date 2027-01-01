import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { CompletionSyncTransport } from '@corelive/desktop-contract/offline-sync'
import type {
  CompletionProjection,
  CompletionSyncOperation,
  CompletionSyncReceipt,
} from '@corelive/desktop-contract/offline-workspace'
import { afterEach, expect, test, vi } from 'vitest'

import {
  categoryUuid,
  initializeDeviceWorkspace,
} from './deviceWorkspaceFixture'
import { SyncLoop, type SyncAccountContext } from './SyncLoop'
import { WorkspaceWorkerClient } from './WorkspaceWorkerClient'

type OfflineSyncStatus = 'idle' | 'syncing' | 'offline' | 'sign-in-required'

const cleanups: (() => Promise<void>)[] = []

/** Combines the real durable worker with an in-memory remote receipt ledger and controlled delivery.
 * @example const fixture = await createFixture()
 */
async function createFixture(options: { settleTimeoutMs?: number } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-sync-loop-'))
  const initial = await initializeDeviceWorkspace(directory, {
    boundAccountId: 'account-a',
    notes: { 1: 'One completion' },
  })
  const worker = new WorkspaceWorkerClient({
    directory,
    ownerId: 'device',
    script: new URL('./workspace-worker.ts', import.meta.url),
    execArgv: ['--import', 'tsx'],
  })
  const category = {
    id: 1,
    name: 'General',
    color: 'blue',
    isDefault: true,
    parentId: null,
    removed: false,
  } as const
  const completionId = randomUUID()
  await worker.call('command', {
    type: 'complete',
    commandId: randomUUID(),
    categoryId: categoryUuid(1),
    baseRevision: 0,
    rowId: initial.drafts[categoryUuid(1)]!.rows[0]!.id,
    completionId,
    completedAt: Date.now(),
    timezone: 'UTC',
  })
  const receipts = new Map<string, CompletionSyncReceipt>()
  const projections = new Map<string, CompletionProjection>()
  const commit: CompletionSyncTransport['apply'] = async ({ operations }) => ({
    receipts: operations.map((operation) => {
      const projection = {
        completionId: operation.completionId,
        revision: operation.revision,
        cancelled: operation.kind === 'cancel',
        categoryId: operation.categoryId,
        title: operation.title,
        completedAt: operation.completedAt,
      }
      const receipt: CompletionSyncReceipt = {
        operationId: operation.operationId,
        completionId: operation.completionId,
        revision: operation.revision,
        status: 'applied',
        projection,
      }
      receipts.set(operation.operationId, receipt)
      projections.set(operation.completionId, projection)
      return receipt
    }),
  })
  const transport = {
    whoami: vi.fn<CompletionSyncTransport['whoami']>(async () => ({
      clerkId: 'account-a',
      email: null,
    })),
    bootstrap: vi.fn<CompletionSyncTransport['bootstrap']>(async () => ({
      accountId: 'account-a',
      categories: [category],
      deletions: [],
    })),
    apply: vi.fn(commit),
    receipts: vi.fn<CompletionSyncTransport['receipts']>(
      async ({ operationIds }) => ({
        receipts: operationIds.flatMap((id) =>
          receipts.has(id) ? [receipts.get(id)!] : [],
        ),
      }),
    ),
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
        total: [...projections.values()].filter(
          (projection) => !projection.cancelled,
        ).length,
        fetchedAt: Date.now(),
        identities: Object.fromEntries(
          completionIds.map((id) => [id, projections.get(id) ?? null]),
        ),
      }),
    ),
  }
  let context: SyncAccountContext | null = {
    ownerId: 'account-a',
    generation: 1,
    worker,
  }
  const statusWaiters = new Map<OfflineSyncStatus, () => void>()
  const onStatus = vi.fn((status: OfflineSyncStatus): void => {
    statusWaiters.get(status)?.()
    statusWaiters.delete(status)
  })
  // Disk-backed passes signal completion; polling latency is not the sync contract.
  const nextStatus = async (status: OfflineSyncStatus): Promise<void> =>
    new Promise((resolve) => statusWaiters.set(status, resolve))
  const onView = vi.fn()
  const loop = new SyncLoop({
    context: () => context,
    broker: {
      acquire: async (expectedAccountId, generation) => ({
        status: 'ready',
        credential: {
          status: 'ready',
          requestId: randomUUID(),
          expectedAccountId,
          generation,
          accountId: 'account-a',
          token: 'test-token',
        },
      }),
    },
    transport: () => transport,
    onView,
    onStatus,
    random: () => 0,
    settleTimeoutMs: options.settleTimeoutMs,
  })
  cleanups.push(async () => {
    await loop.stop()
    await worker.close()
    await rm(directory, { recursive: true })
  })
  return {
    loop,
    worker,
    transport,
    commit,
    completionId,
    onStatus,
    onView,
    nextStatus,
    leaveAccount: (): void => {
      context = null
      void loop.stop()
    },
  }
}

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

test('a response lost after server commit is resolved by receipt lookup without creating a second completion', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.transport.apply.mockImplementationOnce(async (input) => {
    await fixture.commit(input)
    throw new Error('Reply lost')
  })

  // Act
  const offline = fixture.nextStatus('offline')
  fixture.loop.wake()
  await offline
  expect(fixture.onStatus).toHaveBeenLastCalledWith('offline', 1)
  expect(
    (await fixture.worker.call('pending', { limit: 16 })).uncertain[0]?.state,
  ).toBe('sent')
  const idle = fixture.nextStatus('idle')
  fixture.loop.wake()
  await idle
  expect(fixture.onStatus).toHaveBeenLastCalledWith('idle', 1)

  // Assert
  expect(fixture.transport.apply).toHaveBeenCalledOnce()
  expect(fixture.transport.receipts).toHaveBeenCalledOnce()
  const view = await fixture.worker.call('open', null)
  expect(view.pendingCount).toBe(0)
  expect(view.today).toMatchObject({ total: 1, scope: 'account' })
})

test('Undo while a create is in flight preserves the original request and follows it with the cancellation', async () => {
  // Arrange
  const fixture = await createFixture()
  let deliver!: () => void
  fixture.transport.apply.mockImplementationOnce(
    async (input) =>
      new Promise((resolve) => {
        deliver = (): void => {
          void fixture.commit(input).then(resolve)
        }
      }),
  )

  // Act
  fixture.loop.wake()
  await vi.waitFor(() => expect(fixture.transport.apply).toHaveBeenCalledOnce())
  await fixture.worker.call('command', {
    type: 'undo',
    commandId: randomUUID(),
    completionId: fixture.completionId,
  })
  const idle = fixture.nextStatus('idle')
  deliver()
  await idle
  expect(fixture.onStatus).toHaveBeenLastCalledWith('idle', 1)

  // Assert
  expect(
    fixture.transport.apply.mock.calls.map(([input]) =>
      input.operations.map((operation) => [operation.kind, operation.revision]),
    ),
  ).toEqual([[['create', 1]], [['cancel', 2]]])
  const view = await fixture.worker.call('open', null)
  expect(view.draft.rows.map((row) => row.text)).toEqual(['One completion'])
  expect(view.pendingCount).toBe(0)
  expect(view.today.total).toBe(0)
})

// Value: protects=steady words about the connection; fails_when=each new try says that the Mac is connected, until it fails again; no_claim=how long the tries are apart.
test('after a pass that did not reach the Dashboard, only an answer counts as a connection', async () => {
  // Arrange
  const fixture = await createFixture()
  const answer = fixture.transport.bootstrap.getMockImplementation()!
  fixture.transport.bootstrap.mockRejectedValue(new Error('fetch failed'))
  const offline = fixture.nextStatus('offline')
  fixture.loop.wake()
  await offline
  fixture.onStatus.mockClear()

  // Act
  const offlineAgain = fixture.nextStatus('offline')
  fixture.loop.wake()
  await offlineAgain

  // Assert
  expect(fixture.onStatus.mock.calls).toEqual([['offline', 1]])

  // Act
  fixture.transport.bootstrap.mockImplementation(answer)
  const idle = fixture.nextStatus('idle')
  fixture.loop.wake()
  await idle

  // Assert
  expect(fixture.onStatus.mock.calls).toEqual([
    ['offline', 1],
    ['syncing', 1],
    ['idle', 1],
  ])
})

// Value: protects=somebody who has just signed in again; fails_when="Your session ended" stays until a slow Dashboard answers; no_claim=the sign-in itself.
test('after a new sign-in the loop says at once that it syncs', async () => {
  // Arrange
  const fixture = await createFixture()
  const answer = fixture.transport.bootstrap.getMockImplementation()!
  fixture.transport.bootstrap.mockRejectedValue(
    Object.assign(new Error('Unauthorized'), { status: 401 }),
  )
  const ended = fixture.nextStatus('sign-in-required')
  fixture.loop.wake()
  await ended
  let respond!: () => void
  const slow = new Promise<void>((resolve) => {
    respond = resolve
  })
  fixture.transport.bootstrap.mockImplementation(async (signal) => {
    await slow
    return answer(signal)
  })

  // Act
  const syncing = fixture.nextStatus('syncing')
  fixture.loop.wake()
  await syncing

  // Assert
  expect(fixture.onStatus).toHaveBeenLastCalledWith('syncing', 1)
  const idle = fixture.nextStatus('idle')
  respond()
  await idle
})

test('authentication rejection pauses synchronization while the durable local writing remains openable', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.transport.bootstrap.mockRejectedValue(
    Object.assign(new Error('Unauthorized'), { status: 401 }),
  )

  // Act
  const signInRequired = fixture.nextStatus('sign-in-required')
  fixture.loop.wake()
  await signInRequired
  expect(fixture.onStatus).toHaveBeenLastCalledWith('sign-in-required', 1)

  // Assert
  expect(fixture.transport.apply).not.toHaveBeenCalled()
  const view = await fixture.worker.call('open', null)
  expect(view.draft.rows.map((row) => row.text)).toEqual([
    '- [x] One completion',
  ])
  expect(view.pendingCount).toBe(1)
})

test('a receipt that arrives after the account detached retires its own operation without publishing to the editor', async () => {
  // Arrange
  const fixture = await createFixture()
  const delivery = new Promise<() => Promise<void>>((dispatched) => {
    fixture.transport.apply.mockImplementationOnce(
      async (input) =>
        new Promise((acknowledge) => {
          dispatched(async () => acknowledge(await fixture.commit(input)))
        }),
    )
  })
  fixture.loop.wake()
  const deliver = await delivery
  expect(fixture.transport.apply).toHaveBeenCalledOnce()
  fixture.onView.mockClear()

  // Act
  fixture.leaveAccount()
  await deliver()
  await vi.waitFor(async () =>
    expect(await fixture.worker.call('pending', { limit: 16 })).toEqual({
      uncertain: [],
      sendable: 0,
    }),
  )

  // Assert
  expect(fixture.onView).not.toHaveBeenCalled()
})

test('stop returns as soon as an in-flight request settles after aborting it', async () => {
  // Arrange: a settle bound far past the test timeout, so only the abort can let stop return
  const fixture = await createFixture({ settleTimeoutMs: 60_000 })
  fixture.transport.apply.mockImplementationOnce(
    async (_input, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('aborted')))
      }),
  )
  fixture.loop.wake()
  await vi.waitFor(() => expect(fixture.transport.apply).toHaveBeenCalledOnce())

  // Act
  await fixture.loop.stop()

  // Assert
  expect(fixture.transport.apply.mock.calls[0]?.[1]?.aborted).toBe(true)
  expect(
    (await fixture.worker.call('pending', { limit: 16 })).uncertain[0]?.state,
  ).toBe('sent')
})

test('stop gives up on a request that never settles after the bound and keeps the operation uncertain for the bound account', async () => {
  // Arrange
  const fixture = await createFixture({ settleTimeoutMs: 50 })
  fixture.transport.apply.mockImplementationOnce(
    async () => new Promise<never>(() => undefined),
  )
  fixture.loop.wake()
  await vi.waitFor(() => expect(fixture.transport.apply).toHaveBeenCalledOnce())

  // Act
  await fixture.loop.stop()

  // Assert
  expect(
    (await fixture.worker.call('pending', { limit: 16 })).uncertain[0]?.state,
  ).toBe('sent')
})

// Generated by /ship Step 7 coverage audit.
// Value: protects=untrusted apply receipt sets never retire durable pending completions;
// fails_when=missing, foreign, or duplicate acknowledgement sets are accepted;
// why_new=existing loop tests cover lost replies and account switches, not invalid receipt sets;
// seam=none; no_claim=real server acceptance (transport fake; storage worker real).
test.each(['missing', 'foreign', 'duplicate'] as const)(
  '%s synchronization acknowledgements keep the exact completion pending for receipt recovery',
  async (kind) => {
    // Arrange
    const fixture = await createFixture()
    let offered: CompletionSyncOperation | undefined
    fixture.transport.apply.mockImplementationOnce(async (input) => {
      offered = input.operations[0]
      const response = await fixture.commit(input)
      const receipt = response.receipts[0]!
      if (kind === 'missing') return { receipts: [] }
      if (kind === 'foreign')
        return {
          receipts: [
            { ...receipt, operationId: '00000000-0000-4000-8000-000000000099' },
          ],
        }
      return { receipts: [receipt, receipt] }
    })

    // Act
    const offline = fixture.nextStatus('offline')
    fixture.loop.wake()
    await offline
    expect(fixture.onStatus).toHaveBeenLastCalledWith('offline', 1)

    // Assert
    const { uncertain: pending } = await fixture.worker.call('pending', {
      limit: 16,
    })
    expect(pending).toHaveLength(1)
    // The exact bytes that left the process stay frozen for the retry (EA3).
    expect(pending[0]?.wire).toEqual(offered)
    expect(pending[0]?.state).toBe('sent')
    expect(fixture.transport.checkpoint).not.toHaveBeenCalled()
    expect((await fixture.worker.call('open', null)).draft.rows[0]?.text).toBe(
      '- [x] One completion',
    )

    const idle = fixture.nextStatus('idle')
    fixture.loop.wake()
    await idle
    expect(fixture.onStatus).toHaveBeenLastCalledWith('idle', 1)
    expect(fixture.transport.apply).toHaveBeenCalledOnce()
    expect(fixture.transport.receipts).toHaveBeenCalledOnce()
    expect((await fixture.worker.call('open', null)).pendingCount).toBe(0)
  },
)

// Generated by /ship Step 7 coverage audit.
// Value: protects=a checkpoint from another day cannot replace honest device-only completion feedback;
// fails_when=the loop accepts a mismatched checkpoint day and publishes its account total;
// why_new=workspace count tests assume an accepted checkpoint and do not exercise the transport boundary;
// seam=none; no_claim=real server acceptance (transport fake; storage worker real).
test('a checkpoint for another day is rejected while saved writing and its acknowledged completion remain', async () => {
  // Arrange
  const fixture = await createFixture()
  fixture.transport.checkpoint.mockImplementationOnce(
    async ({ timezone, completionIds }) => ({
      day: '2000-01-01',
      timezone,
      total: 999,
      fetchedAt: Date.now(),
      identities: Object.fromEntries(completionIds.map((id) => [id, null])),
    }),
  )

  // Act
  const offline = fixture.nextStatus('offline')
  fixture.loop.wake()
  await offline
  expect(fixture.onStatus).toHaveBeenLastCalledWith('offline', 1)

  // Assert
  const view = await fixture.worker.call('open', null)
  expect(view.pendingCount).toBe(0)
  expect(view.today).toMatchObject({ total: 1, scope: 'device', stale: true })
  expect(view.today.lastAccountTotal).toBeNull()
  expect(view.draft.rows[0]?.text).toBe('- [x] One completion')
})
