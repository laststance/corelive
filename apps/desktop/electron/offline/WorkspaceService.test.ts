import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type {
  CompletionProjection,
  CompletionSyncOperation,
  CompletionSyncReceipt,
  EditorCategory,
} from '@corelive/desktop-contract/offline-workspace'
import {
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  type OfflineWorkspace,
  type WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { afterEach, describe, expect, test } from 'vitest'

import { AtomicWorkspaceFile } from './AtomicWorkspaceFile'
import { buildDeviceWorkspace, categoryUuid } from './deviceWorkspaceFixture'
import { checkpointIdentities, workspaceToday } from './workspaceCounts'
import { WorkspaceService } from './WorkspaceService'

const directories: string[] = []
const completionA = '00000000-0000-4000-8000-000000000001'
const completionB = '00000000-0000-4000-8000-000000000002'
const instant = Date.UTC(2026, 9, 21, 12)
const category1 = categoryUuid(1)
const category2 = categoryUuid(2)
const category3 = categoryUuid(3)
const accountId = 'account-a'

/**
 * Freezes the next derivable keeps the way one sync pass does.
 * @example const [first] = await freeze(service)
 */
async function freeze(service: WorkspaceService, limit = 100) {
  return service.markSentBatch(accountId, limit)
}

/** Marks a category as removed on the Dashboard while its writing is still on this Mac; only such a one can be moved.
 * @example await removeOnDashboard(file, category1)
 */
async function removeOnDashboard(
  file: AtomicWorkspaceFile<OfflineWorkspace>,
  categoryId: string,
): Promise<OfflineWorkspace> {
  return file.update((current) => ({
    ...current,
    revision: current.revision + 1,
    categories: current.categories.map((category) =>
      category.id === categoryId ? { ...category, removed: true } : category,
    ),
  }))
}

/** Creates a device workspace bound to a synthetic account with three categories in an isolated directory.
 * @example const fixture = await createWorkspace()
 */
async function createWorkspace(
  text = 'Original\nLater',
  clear = false,
  initial?: { workText?: string; categoryNames?: string[]; now?: number },
) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-commands-'))
  directories.push(directory)
  const options = {
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  }
  let now = initial?.now ?? instant
  const file = new AtomicWorkspaceFile(options)
  await file.initialize(
    buildDeviceWorkspace({
      categoryNames: initial?.categoryNames ?? [
        'General',
        'Category 2',
        'Category 3',
      ],
      notes: { 1: text, 2: initial?.workText ?? 'Target writing' },
      boundAccountId: accountId,
      settings: {
        liveEditorToastDurationMs: 5000,
        liveEditorClearOnComplete: clear,
        liveEditorClearDelayMs: 0,
      },
    }),
  )
  const service = new WorkspaceService(file, () => now)
  return {
    file,
    service,
    options,
    setNow: (value: number): void => {
      now = value
    },
  }
}

/** Captures the current occurrence and document revision as the editor does after flushing.
 * @example const command = completionCommand(await file.read())
 */
function completionCommand(
  state: OfflineWorkspace,
  id = completionA,
  index = 0,
): WorkspaceCommand {
  return {
    type: 'complete',
    commandId: randomUUID(),
    categoryId: category1,
    baseRevision: state.drafts[category1]!.revision,
    rowId: state.drafts[category1]!.rows[index]!.id,
    completionId: id,
    completedAt: instant,
    timezone: 'Asia/Tokyo',
  }
}

/** Builds a server-shaped category (numeric id) as the account API returns it.
 * @example serverCategory(2, { name: 'Work' })
 */
function serverCategory(
  id: number,
  overrides: Partial<EditorCategory> = {},
): EditorCategory {
  return {
    id,
    name: id === 1 ? 'General' : `Category ${id}`,
    color: 'blue',
    isDefault: id === 1,
    parentId: null,
    removed: false,
    ...overrides,
  }
}

/** Creates an unbound device workspace (no account attached yet) with three categories.
 * @example const fixture = await createUnboundWorkspace()
 */
async function createUnboundWorkspace(categoryNames?: string[]) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-reconcile-'))
  directories.push(directory)
  const file = new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  })
  await file.initialize(
    buildDeviceWorkspace({
      categoryNames: categoryNames ?? ['General', 'Category 2'],
      notes: { 1: 'General draft', 2: 'Work draft' },
    }),
  )
  let counter = 100
  const nextId = (): string => categoryUuid(counter++)
  return { file, service: new WorkspaceService(file, () => instant, nextId) }
}

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(async (path) => rm(path, { recursive: true })),
  )
})

describe('offline writing and completion transactions', () => {
  test.each([
    { label: 'empty', target: '', originalTarget: '', limit: 60000 },
    { label: 'small', target: 'Work', originalTarget: 'Work', limit: 60000 },
    {
      label: 'previously larger',
      target: 'Work',
      originalTarget: 'z'.repeat(70000),
      limit: 70000,
    },
  ])(
    'moving shortened writing through a $label destination retains its allowance after restart',
    async ({ target, originalTarget, limit }) => {
      // Arrange
      const fixture = await createWorkspace('a'.repeat(60000), false, {
        workText: originalTarget,
      })
      let state = await fixture.file.read()
      for (const [categoryId, text] of [
        [category1, 'a'.repeat(55000)],
        [category2, target],
      ] as const) {
        state = await fixture.service.execute({
          type: 'save',
          commandId: randomUUID(),
          categoryId,
          baseRevision: state.drafts[categoryId]!.revision,
          rows: [{ id: state.drafts[categoryId]!.rows[0]!.id, text }],
        })
      }

      // Act: the same retained allowance must survive both source retirements.
      for (const [sourceId, destinationId] of [
        [category1, category2],
        [category2, category3],
      ] as const) {
        await removeOnDashboard(fixture.file, sourceId)
        state = await fixture.service.execute({
          type: 'moveCategory',
          commandId: randomUUID(),
          sourceId,
          destinationId,
        })
        const reopened = await new AtomicWorkspaceFile(fixture.options).read()
        expect(reopened.drafts[destinationId]!.inputLimit).toBe(limit)
        expect(reopened.drafts[sourceId]).toBeUndefined()
        expect(
          reopened.drafts[destinationId]!.rows.map((row) => row.text),
        ).toEqual(
          target ? ['Work', '', 'a'.repeat(55000)] : ['a'.repeat(55000)],
        )
      }
      state = await fixture.service.execute({
        type: 'save',
        commandId: randomUUID(),
        categoryId: category3,
        baseRevision: state.drafts[category3]!.revision,
        rows: [{ id: randomUUID(), text: 'r'.repeat(limit) }],
      })

      // Assert: replacement within the retained absolute allowance works, additional growth does not.
      expect(
        (await new AtomicWorkspaceFile(fixture.options).read()).drafts[
          category3
        ]!.rows.map((row) => row.text),
      ).toEqual(['r'.repeat(limit)])
      await expect(
        fixture.service.execute({
          type: 'save',
          commandId: randomUUID(),
          categoryId: category3,
          baseRevision: state.drafts[category3]!.revision,
          rows: [{ id: randomUUID(), text: 'r'.repeat(limit + 1) }],
        }),
      ).rejects.toThrow('invalid-row')
      expect(await new AtomicWorkspaceFile(fixture.options).read()).toEqual(
        state,
      )
    },
  )

  // Regression: /ship CodeRabbit review on PR #222 2026-11-03 — Move writing and Restore writing accepted a hidden migration placeholder, so the writing vanished from the editor again
  test.each(['moveCategory', 'restoreRecovery'] as const)(
    '%s into a migration placeholder is refused and leaves the writing where it was',
    async (type) => {
      // Arrange
      const fixture = await createWorkspace()
      const copyId = randomUUID()
      const before = await fixture.file.update((current) => ({
        ...current,
        revision: current.revision + 1,
        categories: current.categories.map((category) =>
          category.id === category3
            ? { ...category, name: 'Earlier category', historical: true }
            : { ...category, removed: category.id === category2 },
        ),
        recoveryCopies: [
          {
            id: copyId,
            categoryId: category1,
            text: 'kept copy',
            reason: 'earlier-category',
            createdAt: instant,
          },
        ],
      }))
      const command: WorkspaceCommand =
        type === 'moveCategory'
          ? {
              type,
              commandId: randomUUID(),
              sourceId: category2,
              destinationId: category3,
            }
          : { type, commandId: randomUUID(), copyId, destinationId: category3 }

      // Act
      const attempt = fixture.service.execute(command)

      // Assert
      await expect(attempt).rejects.toThrow('category-unavailable')
      expect(await new AtomicWorkspaceFile(fixture.options).read()).toEqual(
        before,
      )
    },
  )

  test.each(['move', 'recovery'] as const)(
    '%s preserves both large documents and permits shortening and retyping after restart',
    async (mode) => {
      // Arrange
      const fixture = await createWorkspace('a'.repeat(30000), false, {
        workText: 'b'.repeat(30000),
      })
      let state = await fixture.file.read()
      if (mode === 'move') {
        await removeOnDashboard(fixture.file, category2)
        state = await fixture.service.execute({
          type: 'moveCategory',
          commandId: randomUUID(),
          sourceId: category2,
          destinationId: category1,
        })
      } else {
        // A recovery copy is what an earlier import or attach left behind for the user to restore.
        state = await fixture.file.update((current) => ({
          ...current,
          revision: current.revision + 1,
          recoveryCopies: [
            {
              id: randomUUID(),
              categoryId: category1,
              text: 'b'.repeat(30000),
              reason: 'legacy-changed',
              createdAt: instant,
            },
          ],
        }))
        const command = {
          type: 'restoreRecovery',
          commandId: randomUUID(),
          copyId: state.recoveryCopies[0]!.id,
          destinationId: category1,
        }
        state = await fixture.service.execute(command)
        // A new request for the same recovered copy must not append it again.
        state = await fixture.service.execute({
          ...command,
          commandId: randomUUID(),
        })
      }
      expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual([
        'a'.repeat(30000),
        '',
        'b'.repeat(30000),
      ])

      // Act: replace at the allowance, shorten it, and retype after reopening the file.
      for (const text of [
        'c'.repeat(30000),
        'c'.repeat(29999),
        'd'.repeat(30000),
      ]) {
        const reopened = new AtomicWorkspaceFile(fixture.options)
        state = await reopened.read()
        state = await new WorkspaceService(reopened).execute({
          type: 'save',
          commandId: randomUUID(),
          categoryId: category1,
          baseRevision: state.drafts[category1]!.revision,
          rows: state.drafts[category1]!.rows.map((row, index) =>
            index === 0 ? { ...row, text } : row,
          ),
        })
      }

      // Assert: capacity is retained, but submitted input cannot raise it.
      const durable = await new AtomicWorkspaceFile(fixture.options).read()
      expect(durable.drafts[category1]!.rows.map((row) => row.text)).toEqual([
        'd'.repeat(30000),
        '',
        'b'.repeat(30000),
      ])
      expect(durable.drafts[category1]!.inputLimit).toBe(60002)
      await expect(
        fixture.service.execute({
          type: 'save',
          commandId: randomUUID(),
          categoryId: category1,
          baseRevision: durable.drafts[category1]!.revision,
          inputLimit: 999999,
          rows: [{ id: randomUUID(), text: 'x'.repeat(60003) }],
        }),
      ).rejects.toThrow('invalid-row')
      expect(await new AtomicWorkspaceFile(fixture.options).read()).toEqual(
        durable,
      )
    },
  )

  test('completion at the ordinary limit keeps the full marker and accepts later editing', async () => {
    // Arrange
    const fixture = await createWorkspace(`Task\n${'x'.repeat(50995)}`)
    let state = await fixture.service.execute(
      completionCommand(await fixture.file.read()),
    )
    expect(state.drafts[category1]!.inputLimit).toBe(51006)

    // Act
    state = await fixture.service.execute({
      type: 'save',
      commandId: randomUUID(),
      categoryId: category1,
      baseRevision: state.drafts[category1]!.revision,
      rows: state.drafts[category1]!.rows.map((row, index) =>
        index === 1 ? { ...row, text: 'y'.repeat(50995) } : row,
      ),
    })

    // Assert
    expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      '- [x] Task',
      'y'.repeat(50995),
    ])
    expect(
      (await new AtomicWorkspaceFile(fixture.options).read()).drafts[category1],
    ).toEqual(state.drafts[category1])
  })

  // Value: protects=the order of a list that was finished from the bottom; fails_when=the last line comes back above the one before it; no_claim=none beyond protects.
  test('lines that were finished from the bottom come back in their order', async () => {
    // Arrange
    const fixture = await createWorkspace('P\nA\nB', true)
    const last = randomUUID()
    await fixture.service.execute(
      completionCommand(await fixture.file.read(), last, 2),
    )
    await fixture.service.clearDue()
    await fixture.service.execute(
      completionCommand(await fixture.file.read(), completionA, 1),
    )
    let state = await fixture.service.clearDue()

    // Act
    for (const completionId of [completionA, last])
      state = await fixture.service.execute({
        type: 'undo',
        commandId: randomUUID(),
        completionId,
      })

    // Assert
    expect(state.drafts[category1]!.rows.map(({ text }) => text)).toEqual([
      'P',
      'A',
      'B',
    ])
  })

  // Value: protects=a note without gaps; fails_when=a line that comes back into an empty note stands below an empty row; no_claim=a note with other rows, whose order the tests around cover.
  test('Undo puts a line back as the first row of a note that is empty', async () => {
    // Arrange
    const fixture = await createWorkspace('Task', true)
    await fixture.service.execute(completionCommand(await fixture.file.read()))
    const cleared = await fixture.service.clearDue()
    await fixture.service.execute({
      type: 'save',
      commandId: randomUUID(),
      categoryId: category1,
      baseRevision: cleared.drafts[category1]!.revision,
      rows: [{ id: randomUUID(), text: '' }],
    })

    // Act
    const state = await fixture.service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(state.drafts[category1]!.rows.map(({ text }) => text)).toEqual([
      'Task',
    ])
  })

  // Value: protects=the order of a list; fails_when=lines that come back one after another stand in reverse; no_claim=lines that were moved between their finish and Undo.
  test.each([
    ['above an open line', 'A\nB\nC\nD', ['A', 'B', 'C', 'D']],
    ['in a note that they leave empty', 'A\nB\nC', ['A', 'B', 'C']],
  ])(
    'lines that cleared away %s come back in their order, from the last to the first',
    async (_place, text, order) => {
      // Arrange
      const fixture = await createWorkspace(text, true)
      const ids = [completionA, randomUUID(), randomUUID()]
      for (const id of ids)
        await fixture.service.execute(
          completionCommand(await fixture.file.read(), id),
        )
      let state = await fixture.service.clearDue()

      // Act
      for (const id of [...ids].reverse())
        state = await fixture.service.execute({
          type: 'undo',
          commandId: randomUUID(),
          completionId: id,
        })

      // Assert
      expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual(
        order,
      )
    },
  )

  test('Undo restores captured writing beside a full draft without making subsequent edits unsavable', async () => {
    // Arrange
    const fixture = await createWorkspace('Task\nLater', true)
    await fixture.service.execute(completionCommand(await fixture.file.read()))
    let state = await fixture.service.clearDue()
    state = await fixture.service.execute({
      type: 'save',
      commandId: randomUUID(),
      categoryId: category1,
      baseRevision: state.drafts[category1]!.revision,
      rows: [
        { id: state.drafts[category1]!.rows[0]!.id, text: 'x'.repeat(51000) },
      ],
    })

    // Act
    state = await fixture.service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })
    expect(state.drafts[category1]!.inputLimit).toBe(51005)
    state = await fixture.service.execute({
      type: 'save',
      commandId: randomUUID(),
      categoryId: category1,
      baseRevision: state.drafts[category1]!.revision,
      rows: state.drafts[category1]!.rows.map((row) =>
        row.text === 'Task' ? { ...row, text: 'Edit' } : row,
      ),
    })

    // Assert
    expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'Edit',
      'x'.repeat(51000),
    ])
    expect(
      (await new AtomicWorkspaceFile(fixture.options).read()).drafts[category1],
    ).toEqual(state.drafts[category1])
  })

  test('ordinary drafts count surrogate pairs and row separators within the unchanged 51000 limit', async () => {
    // Arrange
    const fixture = await createWorkspace('Original')
    let state = await fixture.file.read()

    // Act
    state = await fixture.service.execute({
      type: 'save',
      commandId: randomUUID(),
      categoryId: category1,
      baseRevision: 0,
      rows: [{ id: randomUUID(), text: '😀'.repeat(25500) }],
    })
    await expect(
      fixture.service.execute({
        type: 'save',
        commandId: randomUUID(),
        categoryId: category1,
        baseRevision: state.drafts[category1]!.revision,
        rows: [
          ...state.drafts[category1]!.rows,
          { id: randomUUID(), text: '' },
        ],
      }),
    ).rejects.toThrow('invalid-row')

    // Assert
    expect(state.drafts[category1]!.inputLimit).toBe(51000)
    expect(await new AtomicWorkspaceFile(fixture.options).read()).toEqual(state)
  })

  test('an older oversized draft retains its original allowance before its first shortening save', async () => {
    // Arrange
    const fixture = await createWorkspace('a'.repeat(60000))
    const original = await fixture.file.read()
    expect(original.drafts[category1]!.inputLimit).toBeUndefined()

    // Act
    const state = await fixture.service.execute({
      type: 'save',
      commandId: randomUUID(),
      categoryId: category1,
      baseRevision: 0,
      rows: [{ id: randomUUID(), text: 'b'.repeat(55000) }],
    })

    // Assert
    expect(state.drafts[category1]!.inputLimit).toBe(60000)
    expect(
      (await new AtomicWorkspaceFile(fixture.options).read()).drafts[
        category1
      ]!.rows.map((row) => row.text),
    ).toEqual(['b'.repeat(55000)])
  })

  test('the General and Work midnight fixture survives lost replies, restart and queued Undo with original day totals', async () => {
    // Arrange: the approved acceptance fixture, with a synthetic remote receipt ledger.
    const firstTime = Date.parse('2026-10-21T14:59:59.000Z')
    const secondTime = Date.parse('2026-10-21T14:59:59.500Z')
    const thirdTime = Date.parse('2026-10-21T15:00:01.000Z')
    const undoTime = Date.parse('2026-10-21T15:00:02.000Z')
    const completionC = '00000000-0000-4000-8000-000000000004'
    const fixture = await createWorkspace(
      'Ship a small fix\nRead a page\nKeep General draft',
      true,
      {
        workText: 'Ship a small fix\nKeep Work draft',
        categoryNames: ['General', 'Work'],
        now: firstTime,
      },
    )
    const receipts = new Map<string, CompletionSyncReceipt>()
    const remote = new Map<string, CompletionProjection>()
    const deliver = (
      operation: CompletionSyncOperation,
    ): CompletionSyncReceipt => {
      // This fixture models transport response loss; PostgreSQL transaction tests cover the server implementation.
      const existing = receipts.get(operation.operationId)
      if (existing) return existing
      const projection: CompletionProjection = {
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
      remote.set(operation.completionId, projection)
      receipts.set(operation.operationId, receipt)
      return receipt
    }
    for (const [completionId, categoryId, completedAt] of [
      [completionA, category1, firstTime],
      [completionB, category2, secondTime],
      [completionC, category1, thirdTime],
    ] as const) {
      fixture.setNow(completedAt)
      const state = await fixture.file.read()
      const draft = state.drafts[categoryId]!
      await fixture.service.execute({
        type: 'complete',
        commandId: randomUUID(),
        completionId,
        categoryId,
        baseRevision: draft.revision,
        rowId: draft.rows[0]!.id,
        completedAt,
        timezone: 'Asia/Tokyo',
      })
    }

    // Act: restart offline, then lose all successful network responses before local receipt persistence.
    let service = new WorkspaceService(
      new AtomicWorkspaceFile(fixture.options),
      () => undoTime,
    )
    let state = await fixture.file.read()
    expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'Keep General draft',
    ])
    expect(state.drafts[category2]!.rows.map((row) => row.text)).toEqual([
      'Keep Work draft',
    ])
    expect(Object.values(state.outbox)).toEqual([])
    const creates = (await freeze(service)).map((entry) => entry.wire!)
    creates.forEach(deliver)
    service = new WorkspaceService(
      new AtomicWorkspaceFile(fixture.options),
      () => undoTime,
    )
    state = await service.acceptReceipts(accountId, creates.map(deliver))

    // Assert: equal titles remain separate, and replay retains both sides of local midnight.
    expect(
      [...remote.values()].filter((record) => !record.cancelled),
    ).toHaveLength(3)
    expect(
      [...remote.values()].map((record) => [
        record.title,
        record.categoryId,
        record.completedAt,
      ]),
    ).toEqual([
      ['Ship a small fix', 1, 1792594799000],
      ['Ship a small fix', 2, 1792594799500],
      ['Read a page', 1, 1792594801000],
    ])
    expect(workspaceToday(state, firstTime, 'Asia/Tokyo').total).toBe(2)
    expect(workspaceToday(state, thirdTime, 'Asia/Tokyo').total).toBe(1)

    // Act: eligible C1 Undo queues durably, survives another restart, then replays its cancellation.
    await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })
    service = new WorkspaceService(
      new AtomicWorkspaceFile(fixture.options),
      () => undoTime,
    )
    state = await fixture.file.read()
    expect(Object.values(state.outbox)).toEqual([])
    const sentCancellations = (await freeze(service)).map(
      (entry) => entry.wire!,
    )
    expect(sentCancellations.map((operation) => operation.kind)).toEqual([
      'cancel',
    ])
    state = await service.acceptReceipts(
      accountId,
      sentCancellations.map(deliver),
    )
    state = await service.acceptReceipts(
      accountId,
      sentCancellations.map(deliver),
    )

    // Assert
    expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'Ship a small fix',
      'Keep General draft',
    ])
    expect(state.drafts[category2]!.rows.map((row) => row.text)).toEqual([
      'Keep Work draft',
    ])
    expect(
      [...remote.values()].filter((record) => !record.cancelled),
    ).toHaveLength(2)
    expect(workspaceToday(state, firstTime, 'Asia/Tokyo').total).toBe(1)
    expect(workspaceToday(state, thirdTime, 'Asia/Tokyo').total).toBe(1)
    expect(Object.values(state.outbox)).toEqual([])
  })

  test('a lost delivery reply cannot double count an identity already included in the server checkpoint', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    let state = await service.execute(completionCommand(await file.read()))
    await freeze(service)
    state = await file.read()

    // Act
    state = await service.checkpoint(accountId, state.revision, {
      day: '2026-10-21',
      timezone: 'Asia/Tokyo',
      total: 10,
      fetchedAt: instant,
      identities: {
        [completionA]: {
          completionId: completionA,
          revision: 1,
          cancelled: false,
          categoryId: 1,
          title: 'Original',
          completedAt: instant,
        },
      },
    })
    const counted = workspaceToday(state, instant, 'Asia/Tokyo')
    state = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(counted).toMatchObject({
      total: 10,
      deviceTotal: 1,
      scope: 'account',
      stale: false,
    })
    expect(workspaceToday(state, instant, 'Asia/Tokyo')).toMatchObject({
      total: 9,
      deviceTotal: 0,
      scope: 'account',
    })
    expect(state.completions[completionA]).toBeDefined()
  })

  test('uncertain identities outside the checkpoint use device feedback and retain the last account total as stale', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    let state = await service.execute(completionCommand(await file.read()))
    state = await service.checkpoint(accountId, state.revision, {
      day: '2026-10-21',
      timezone: 'Asia/Tokyo',
      total: 10,
      fetchedAt: instant,
      identities: {},
    })
    expect(workspaceToday(state, instant, 'Asia/Tokyo')).toMatchObject({
      total: 11,
      scope: 'account',
    })

    // Act
    await freeze(service)
    state = await file.read()

    // Assert
    expect(workspaceToday(state, instant, 'Asia/Tokyo')).toMatchObject({
      total: 1,
      scope: 'device',
      stale: true,
      lastAccountTotal: 10,
    })
    expect(
      workspaceToday(state, instant + 86400000, 'Asia/Tokyo'),
    ).toMatchObject({ total: 0, scope: 'device', lastAccountTotal: null })
  })

  test('compaction waits for receipt, count reconciliation and Undo expiry, then preserves writing and identity evidence', async () => {
    // Arrange
    const { file, service, setNow, options } = await createWorkspace()
    let state = await service.execute(completionCommand(await file.read()))
    const operation = (await freeze(service))[0]!.operation
    state = await file.read()
    const projection = {
      completionId: completionA,
      revision: 1,
      cancelled: false,
      categoryId: 1,
      title: 'Original',
      completedAt: instant,
    }
    const checkpoint = {
      day: '2026-10-21',
      timezone: 'Asia/Tokyo',
      total: 1,
      fetchedAt: instant + 6000,
      identities: { [completionA]: projection },
    }
    state = await service.acceptReceipts(accountId, [
      {
        operationId: operation.operationId,
        completionId: completionA,
        revision: 1,
        status: 'applied',
        projection,
      },
    ])
    state = await service.checkpoint(accountId, state.revision, checkpoint)
    expect(state.completions[completionA]).toBeDefined()

    // Act
    setNow(instant + 6000)
    state = await service.checkpoint(accountId, state.revision, checkpoint)

    // Assert
    expect(state.completions[completionA]).toBeUndefined()
    expect(state.retiredCompletions[completionA]).toEqual({
      completedAt: instant,
      originalCompletedAt: instant,
      originalCategoryId: category1,
      categoryId: '00000000-0000-4000-8000-000000000001',
      timezone: 'Asia/Tokyo',
      cancelled: false,
      revision: 1,
      remoteRevision: 1,
      title: 'Original',
      rawText: 'Original',
    })
    expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      '- [x] Original',
      'Later',
    ])
    // A new UUID is what the renderer uses for another shortcut on this same row.
    const reopened = new WorkspaceService(
      new AtomicWorkspaceFile(options),
      () => instant + 6000,
    )
    await expect(
      reopened.execute(completionCommand(state, completionB)),
    ).rejects.toMatchObject({ reason: 'invalid-row' })
    expect(state.drafts[category1]!.rows[0]).toHaveProperty(
      'completionId',
      completionA,
    )
    expect(workspaceToday(state, instant + 6000, 'Asia/Tokyo')).toMatchObject({
      total: 1,
      deviceTotal: 1,
      scope: 'account',
    })
    await expect(
      service.execute(completionCommand(state, completionA, 1)),
    ).rejects.toMatchObject({ reason: 'invalid-row' })

    // Deliberately rewriting the occurrence releases its duplicate guard, including pasted checked text.
    // Clear mode is where a pasted `- [x]` row may complete; keep mode refuses it (see "keep mode leaves finished lines in place").
    state = await reopened.execute({
      type: 'preferences',
      commandId: randomUUID(),
      expectedRevision: state.preferences.revision,
      patch: { liveEditorClearOnComplete: true },
    })
    state = await reopened.execute({
      type: 'save',
      commandId: randomUUID(),
      categoryId: category1,
      baseRevision: state.drafts[category1]!.revision,
      rows: state.drafts[category1]!.rows.map((row, index) =>
        index === 0 ? { id: row.id, text: '- [x] A different task' } : row,
      ),
    })
    state = await reopened.execute(completionCommand(state, completionB))
    expect(state.completions[completionB]?.title).toBe('A different task')
    // The two keeps are derived uploads, so the outbox holds neither.
    expect(Object.values(state.outbox)).toEqual([])
  })

  test('more than 2000 old acknowledged records can reconcile in bounded batches without blocking forever', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    const state = await service.execute(completionCommand(await file.read()))
    const original = state.completions[completionA]!
    state.outbox = {}
    state.completions = {}
    for (let index = 0; index < 2001; index++) {
      const id = randomUUID()
      state.completions[id] = {
        ...original,
        id,
        undoUntil: instant - 1,
        remote: {
          completionId: id,
          revision: 1,
          cancelled: false,
          categoryId: category1,
          title: 'Original',
          completedAt: instant,
        },
      }
    }

    // Act
    const tracked = checkpointIdentities(state, instant)

    // Assert
    expect(tracked).toMatchObject({ complete: true, total: 2001 })
    expect(tracked.completionIds).toHaveLength(2000)
    expect(new Set(tracked.completionIds).size).toBe(2000)
  })

  test('due completion clearing after restart keeps writing that replaced the completed occurrence', async () => {
    // Arrange
    const { file, service, setNow } = await createWorkspace()
    await service.execute({
      type: 'preferences',
      commandId: randomUUID(),
      expectedRevision: 0,
      patch: { liveEditorClearOnComplete: true, liveEditorClearDelayMs: 1000 },
    })
    let state = await service.execute(completionCommand(await file.read()))
    const rows = state.drafts[category1]!.rows.map((row, index) =>
      index === 0 ? { ...row, text: 'Newer writing' } : row,
    )
    await service.execute({
      type: 'save',
      commandId: randomUUID(),
      categoryId: category1,
      baseRevision: state.drafts[category1]!.revision,
      rows,
    })

    // Act
    setNow(instant + 2000)
    state = await service.clearDue()

    // Assert
    expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'Newer writing',
      'Later',
    ])
    expect(state.completions[completionA]!.cleared).toBe(true)
  })
  test('completion acknowledgement atomically persists writing, outgoing identity and restart Undo', async () => {
    // Arrange
    const { file, service, options } = await createWorkspace(
      '  Original  \nLater',
      true,
    )
    const command = completionCommand(await file.read())

    // Act
    await service.execute(command)
    const restarted = new WorkspaceService(
      new AtomicWorkspaceFile(options),
      () => instant + 1000,
    )
    const state = await restarted.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      '  Original  ',
      'Later',
    ])
    expect(state.completions[completionA]).toMatchObject({
      title: 'Original',
      rawText: '  Original  ',
      cancelled: true,
      restored: true,
      completedAt: instant,
      originalCompletedAt: instant,
      undoUntil: instant + 5000,
    })
    // Cancelled before anything reached the dashboard: there is nothing to cancel there.
    expect(Object.values(state.outbox)).toEqual([])
    expect(await freeze(restarted)).toEqual([])
  })

  test('identical titles remain separate completions and replaying one command creates no third record', async () => {
    // Arrange
    const { file, service } = await createWorkspace('Same\nSame')
    const first = completionCommand(await file.read())

    // Act
    await service.execute(first)
    await service.execute(first)
    const state = await service.execute(
      completionCommand(await file.read(), completionB, 1),
    )

    // Assert
    expect(Object.keys(state.completions)).toEqual([completionA, completionB])
    expect(Object.values(state.completions).map((item) => item.title)).toEqual([
      'Same',
      'Same',
    ])
    expect(Object.values(state.outbox)).toEqual([])
    expect(await freeze(service)).toHaveLength(2)
  })

  test('recording a completed task preserves existing writing, completion history and in-flight uploads', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    await service.execute(completionCommand(await file.read()))
    expect(await freeze(service)).toHaveLength(1)
    const before = await file.read()

    // Act
    await service.execute({
      type: 'recordCompletedTask',
      commandId: randomUUID(),
      completionId: completionB,
      categoryId: category1,
      title: 'Delivered outside LiveEditor',
      completedAt: instant,
      timezone: 'Asia/Tokyo',
    })

    // Assert
    const saved = await file.read()
    expect(saved.drafts).toEqual(before.drafts)
    expect(saved.completions[completionA]).toEqual(
      before.completions[completionA],
    )
    expect(saved.completions[completionB]).toMatchObject({
      title: 'Delivered outside LiveEditor',
      revision: 1,
      cleared: true,
    })
    expect(saved.outbox).toEqual(before.outbox)
  })

  // Value: protects=asking again after a lost answer; fails_when=the task is recorded twice, or another task passes under the same id; no_claim=a completion already in the archive.
  test('recording the same completed task again keeps one completion, and another task under its id is refused', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    const record = async (title: string, categoryId = category1) =>
      service.execute({
        type: 'recordCompletedTask',
        commandId: randomUUID(),
        completionId: completionB,
        categoryId,
        title,
        completedAt: instant,
        timezone: 'Asia/Tokyo',
      })
    await record('Read about trees')
    const before = (await file.read()).completions
    expect(Object.keys(before)).toEqual([
      '00000000-0000-4000-8000-000000000002',
    ])
    expect(before[completionB]).toMatchObject({
      title: 'Read about trees',
      rawText: 'Read about trees',
      revision: 1,
    })

    // Act
    await record('Read about trees')

    // Assert
    await expect(record('Read about stones')).rejects.toThrow(
      'command-conflict',
    )
    await expect(record('Read about trees', category2)).rejects.toThrow(
      'command-conflict',
    )
    expect((await file.read()).completions).toEqual(before)
  })

  test('directly recording completed work leaves a newly synced draft unchanged at the same revision', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    const synced = await service.reconcileCategories({
      accountId,
      displayEmail: null,
      categories: [
        serverCategory(1),
        serverCategory(2),
        serverCategory(3),
        serverCategory(4, { name: 'New dashboard category' }),
      ],
      deletions: [],
    })
    const categoryId = synced.categories.find(
      ({ name }) => name === 'New dashboard category',
    )?.id
    if (!categoryId) throw new Error('Expected the newly synced category')
    const before = (await file.read()).drafts[categoryId]!
    expect(before).not.toHaveProperty('inputLimit')

    // Act
    await service.execute({
      type: 'recordCompletedTask',
      commandId: randomUUID(),
      completionId: completionA,
      categoryId,
      title: 'Completed before typing a note',
      completedAt: instant,
      timezone: 'Asia/Tokyo',
    })

    // Assert
    const saved = await file.read()
    expect(saved.drafts[categoryId]).toEqual(before)
    expect(saved.completions[completionA]).toMatchObject({
      categoryId,
      title: 'Completed before typing a note',
      lineIndex: 1,
      previousRowId: before.rows[0]!.id,
    })
  })

  test('reusing a command identity with different text fails without overwriting writing', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    const state = await file.read()
    const command = {
      type: 'save' as const,
      commandId: randomUUID(),
      categoryId: category1,
      baseRevision: 0,
      rows: state.drafts[category1]!.rows,
    }
    await service.execute(command)

    // Act / Assert
    await expect(
      service.execute({
        ...command,
        rows: [{ ...command.rows[0], text: 'Different' }],
      }),
    ).rejects.toMatchObject({ reason: 'command-conflict' })
    expect((await file.read()).drafts[category1]!.rows[0]!.text).toBe(
      'Original',
    )
  })

  test('a stale autosave cannot resurrect text cleared by completion', async () => {
    // Arrange
    const { file, service } = await createWorkspace('Original\nLater', true)
    const before = await file.read()
    await service.execute(completionCommand(before))

    // Act / Assert
    await expect(
      service.execute({
        type: 'save',
        commandId: randomUUID(),
        categoryId: category1,
        baseRevision: 0,
        rows: before.drafts[category1]!.rows,
      }),
    ).rejects.toMatchObject({ reason: 'revision-conflict' })
    expect(
      (await file.read()).drafts[category1]!.rows.map((row) => row.text),
    ).toEqual(['Later'])
  })

  test('Undo restores captured writing beside a later edit instead of replacing it', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    const completed = await service.execute(
      completionCommand(await file.read()),
    )
    const rows = completed.drafts[category1]!.rows.map((row, index) =>
      index === 0 ? { ...row, text: 'Newer writing' } : row,
    )
    await service.execute({
      type: 'save',
      commandId: randomUUID(),
      categoryId: category1,
      baseRevision: 1,
      rows,
    })

    // Act
    const restored = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })
    const repeated = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(restored.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'Original',
      'Newer writing',
      'Later',
    ])
    expect(repeated.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'Original',
      'Newer writing',
      'Later',
    ])
  })

  test.each([true, false])(
    'Undo follows surviving occurrences after earlier rows are inserted and the workspace restarts (clear: %s)',
    async (clear) => {
      // Arrange
      const { file, service, options } = await createWorkspace(
        'Before\nOriginal\nAfter',
        clear,
      )
      const completed = await service.execute(
        completionCommand(await file.read(), completionA, 1),
      )
      await service.execute({
        type: 'save',
        commandId: randomUUID(),
        categoryId: category1,
        baseRevision: completed.drafts[category1]!.revision,
        rows: [
          { id: randomUUID(), text: 'Inserted first' },
          ...completed.drafts[category1]!.rows.map((row) =>
            row.completionId ? { ...row, text: 'Newer writing' } : row,
          ),
          { id: randomUUID(), text: 'New tail' },
        ],
      })
      const restarted = new WorkspaceService(
        new AtomicWorkspaceFile(options),
        () => instant + 1000,
      )

      // Act
      const restored = await restarted.execute({
        type: 'undo',
        commandId: randomUUID(),
        completionId: completionA,
      })

      // Assert
      expect(restored.drafts[category1]!.rows.map((row) => row.text)).toEqual(
        clear
          ? ['Inserted first', 'Before', 'Original', 'After', 'New tail']
          : [
              'Inserted first',
              'Before',
              'Original',
              'Newer writing',
              'After',
              'New tail',
            ],
      )
    },
  )

  test('Undo uses the preceding occurrence when the following row was deleted', async () => {
    // Arrange
    const { file, service } = await createWorkspace(
      'Before\nOriginal\nAfter',
      true,
    )
    const completed = await service.execute(
      completionCommand(await file.read(), completionA, 1),
    )
    await service.execute({
      type: 'save',
      commandId: randomUUID(),
      categoryId: category1,
      baseRevision: completed.drafts[category1]!.revision,
      rows: [
        { id: randomUUID(), text: 'Inserted first' },
        { id: randomUUID(), text: 'Inserted second' },
        completed.drafts[category1]!.rows[0]!,
        { id: randomUUID(), text: 'Later writing' },
      ],
    })

    // Act
    const restored = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(restored.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'Inserted first',
      'Inserted second',
      'Before',
      'Original',
      'Later writing',
    ])
  })

  test('Undo appends captured writing when every original occurrence was replaced', async () => {
    // Arrange
    const { file, service } = await createWorkspace(
      'Before\nOriginal\nAfter',
      true,
    )
    const completed = await service.execute(
      completionCommand(await file.read(), completionA, 1),
    )
    await service.execute({
      type: 'save',
      commandId: randomUUID(),
      categoryId: category1,
      baseRevision: completed.drafts[category1]!.revision,
      rows: [
        'First replacement',
        'Second replacement',
        'Third replacement',
      ].map((text) => ({ id: randomUUID(), text })),
    })

    // Act
    const restored = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(restored.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'First replacement',
      'Second replacement',
      'Third replacement',
      'Original',
    ])
  })

  test('Undo follows cleared writing through category merge chains and a restart', async () => {
    // Arrange
    const { file, service, options } = await createWorkspace(
      'Before\nOriginal\nAfter',
      true,
    )
    await service.execute(completionCommand(await file.read(), completionA, 1))
    await removeOnDashboard(file, category1)
    await service.execute({
      type: 'moveCategory',
      commandId: randomUUID(),
      sourceId: category1,
      destinationId: category2,
    })
    await removeOnDashboard(file, category2)
    await service.execute({
      type: 'moveCategory',
      commandId: randomUUID(),
      sourceId: category2,
      destinationId: category3,
    })
    const restarted = new WorkspaceService(
      new AtomicWorkspaceFile(options),
      () => instant + 1000,
    )

    // Act
    const restored = await restarted.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(restored.drafts[category3]!.rows.map((row) => row.text)).toEqual([
      'Target writing',
      '',
      'Before',
      'Original',
      'After',
    ])
    expect(restored.drafts[category1]).toBeUndefined()
    expect(restored.drafts[category2]).toBeUndefined()
    expect(restored.completions[completionA]).toMatchObject({
      categoryId: category3,
      cancelled: true,
      restored: true,
    })
  })

  test('a completion can be undone long after its message and a restart', async () => {
    // Arrange
    const { file, service, options } = await createWorkspace()
    await service.execute(completionCommand(await file.read()))
    const restarted = new WorkspaceService(
      new AtomicWorkspaceFile(options),
      () => instant + 400 * 24 * 60 * 60 * 1000,
    )

    // Act
    await restarted.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect((await file.read()).completions[completionA]).toMatchObject({
      cancelled: true,
      restored: true,
    })
  })

  test('removed categories remain accessible and chained moves preserve both destination writing and Undo', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    let state = await service.execute(completionCommand(await file.read()))
    state = await service.reconcileCategories({
      accountId,
      displayEmail: null,
      categories: [serverCategory(2), serverCategory(3)],
      deletions: [{ sourceId: 1, destinationId: 2 }],
    })
    expect(
      state.categories.find((category) => category.id === category1)?.removed,
    ).toBe(true)
    await service.execute({
      type: 'moveCategory',
      commandId: randomUUID(),
      sourceId: category1,
      destinationId: category2,
    })
    await removeOnDashboard(file, category2)
    await service.execute({
      type: 'moveCategory',
      commandId: randomUUID(),
      sourceId: category2,
      destinationId: category3,
    })

    // Act
    state = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(state.drafts[category3]!.rows.map((row) => row.text)).toEqual([
      'Target writing',
      '',
      'Original',
      'Later',
    ])
    expect(state.drafts[category1]).toBeUndefined()
    expect(state.drafts[category2]).toBeUndefined()
    expect(state.completions[completionA]!.categoryId).toBe(category3)
    expect(state.selectedCategoryId).toBe(category3)
    // Undone before it was uploaded, so nothing is owed to the dashboard.
    expect(Object.values(state.outbox)).toEqual([])
  })

  test('a confirmed move waits for an uncertain create receipt without rewriting its bytes', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    await service.execute(completionCommand(await file.read()))
    const original = (await freeze(service))[0]!.operation
    await removeOnDashboard(file, category1)

    // Act
    const moved = await service.execute({
      type: 'moveCategory',
      commandId: randomUUID(),
      sourceId: category1,
      destinationId: category2,
    })
    const acknowledged = await service.acceptReceipts(accountId, [
      {
        operationId: original.operationId,
        completionId: completionA,
        revision: 1,
        status: 'applied',
        projection: {
          completionId: completionA,
          revision: 1,
          cancelled: false,
          title: 'Original',
          categoryId: 1,
          completedAt: instant,
        },
      },
    ])

    // Assert
    expect(moved.outbox[original.operationId]!.operation).toEqual(original)
    expect(Object.values(acknowledged.outbox)).toEqual([])
    expect(
      (await freeze(service)).map((entry) => [
        entry.operation.kind,
        entry.operation.revision,
        entry.operation.categoryId,
        entry.operation.expectedRemoteRevision,
      ]),
    ).toEqual([['relocate', 2, category2, 1]])
  })

  test('Undo during delivery survives a late create acknowledgement without resurrection', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    await service.execute(completionCommand(await file.read()))
    const original = (await freeze(service))[0]!.operation
    await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Act
    const state = await service.acceptReceipts(accountId, [
      {
        operationId: original.operationId,
        completionId: completionA,
        revision: 1,
        status: 'applied',
        projection: {
          completionId: completionA,
          revision: 1,
          cancelled: false,
          title: 'Original',
          categoryId: 1,
          completedAt: instant,
        },
      },
    ])

    // Assert
    expect(state.completions[completionA]!.cancelled).toBe(true)
    expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'Original',
      'Later',
    ])
    expect(Object.values(state.outbox)).toEqual([])
    expect(
      (await freeze(service)).map((entry) => entry.operation.kind),
    ).toEqual(['cancel'])
  })

  test('time correction preserves the original time and completion identity', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    await service.execute(completionCommand(await file.read()))

    // Act
    const state = await service.execute({
      type: 'correctTime',
      commandId: randomUUID(),
      completionId: completionA,
      completedAt: instant - 60000,
    })

    // Assert
    expect(Object.keys(state.completions)).toEqual([completionA])
    expect(state.completions[completionA]).toMatchObject({
      completedAt: instant - 60000,
      originalCompletedAt: instant,
      revision: 2,
    })
    expect(Object.values(state.outbox)).toEqual([])
    expect(
      (await freeze(service)).map((entry) => [
        entry.operation.kind,
        entry.operation.completedAt,
      ]),
    ).toEqual([['create', instant - 60000]])
  })

  test('preference patches do not fill defaults over unrelated saved settings', async () => {
    // Arrange
    const { service, file } = await createWorkspace()
    await service.execute({
      type: 'preferences',
      commandId: randomUUID(),
      expectedRevision: 0,
      patch: { liveEditorFontFamily: 'serif', liveEditorFontSize: 24 },
    })

    // Act
    const state = await service.execute({
      type: 'preferences',
      commandId: randomUUID(),
      expectedRevision: 1,
      patch: { showTodayEmber: true, liveEditorShowStatusBar: false },
    })

    // Assert
    expect(state.preferences.settings).toMatchObject({
      showTodayEmber: true,
      liveEditorShowStatusBar: false,
      liveEditorFontFamily: 'serif',
      liveEditorFontSize: 24,
    })
    expect(
      (await file.read()).preferences.settings.liveEditorShowStatusBar,
    ).toBe(false)
  })

  test('a receipt for an account the device is not attached to cannot mutate the current workspace', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    await service.execute(completionCommand(await file.read()))
    const operation = (await freeze(service))[0]!.operation

    // Act / Assert
    await expect(
      service.acceptReceipts('account-b', [
        {
          operationId: operation.operationId,
          completionId: completionA,
          revision: 1,
          status: 'applied',
          projection: {
            completionId: completionA,
            revision: 1,
            cancelled: false,
            categoryId: 1,
            title: 'Original',
            completedAt: instant,
          },
        },
      ]),
    ).rejects.toMatchObject({ reason: 'command-conflict' })
    expect(Object.values((await file.read()).outbox)).toHaveLength(1)
  })

  test('a terminal remote cancellation restores writing only after a choice and never replays a new keep', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    await service.execute(completionCommand(await file.read()))
    const operation = (await freeze(service))[0]!.operation

    // Act
    const conflicted = await service.acceptReceipts(accountId, [
      {
        operationId: operation.operationId,
        completionId: completionA,
        revision: 1,
        status: 'applied',
        projection: {
          completionId: completionA,
          revision: 2,
          cancelled: true,
          categoryId: 1,
          title: 'Original',
          completedAt: instant,
        },
      },
    ])
    const restored = await service.execute({
      type: 'resolveConflict',
      commandId: randomUUID(),
      completionId: completionA,
      choice: 'local',
      expectedRemoteRevision: 2,
      expectedLocalRevision: 1,
    })

    // Assert
    expect(Object.values(conflicted.outbox)[0]?.failure).toBe('conflict')
    expect(restored.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'Original',
      'Later',
    ])
    expect(restored.completions[completionA]).toMatchObject({
      cancelled: true,
      restored: true,
    })
    expect(Object.values(restored.outbox)).toEqual([])
  })

  test('an acknowledgement missing its identity projection cannot retire queued work', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    await service.execute(completionCommand(await file.read()))
    const operation = (await freeze(service))[0]!.operation

    // Act / Assert
    await expect(
      service.acceptReceipts(accountId, [
        {
          operationId: operation.operationId,
          completionId: completionA,
          revision: 1,
          status: 'applied',
          projection: null,
        },
      ]),
    ).rejects.toThrow()
    expect(Object.values((await file.read()).outbox)).toHaveLength(1)
  })
})

test('stale conflict confirmation cannot replace a newer server version the user never reviewed', async () => {
  // Arrange
  const { file, service } = await createWorkspace()
  await service.execute(completionCommand(await file.read()))
  const operation = (await freeze(service))[0]!.operation
  await service.acceptReceipts(accountId, [
    {
      operationId: operation.operationId,
      completionId: completionA,
      revision: 1,
      status: 'rejected',
      reason: 'conflict',
      projection: {
        completionId: completionA,
        revision: 3,
        cancelled: false,
        categoryId: 1,
        title: 'Newer server writing',
        completedAt: instant,
      },
    },
  ])

  // Act / Assert
  await expect(
    service.execute({
      type: 'resolveConflict',
      commandId: randomUUID(),
      completionId: completionA,
      choice: 'local',
      expectedRemoteRevision: 2,
      expectedLocalRevision: 1,
    }),
  ).rejects.toMatchObject({ reason: 'revision-conflict' })
  const state = await file.read()
  expect(state.completions[completionA]!.remote!.title).toBe(
    'Newer server writing',
  )
  expect(Object.values(state.outbox)[0]!.state).toBe('blocked')
  expect(state.recoveryCopies).toHaveLength(0)
})

test('retrying a rejected dependency queues one new operation while keeping the completion identity and original time', async () => {
  // Arrange
  const { file, service } = await createWorkspace()
  await service.execute(completionCommand(await file.read()))
  const operation = (await freeze(service))[0]!.operation
  await service.acceptReceipts(accountId, [
    {
      operationId: operation.operationId,
      completionId: completionA,
      revision: 1,
      status: 'rejected',
      reason: 'dependency',
      projection: null,
    },
  ])

  // Act
  const command = {
    type: 'retrySync' as const,
    commandId: randomUUID(),
    completionId: completionA,
  }
  await service.execute(command)
  const retried = await service.execute(command)

  // Assert
  // The rejected entry is superseded; the new operation is derived and frozen on the next send.
  expect(Object.values(retried.outbox)).toEqual([])
  const [resent] = await freeze(service)
  expect(resent).toMatchObject({
    state: 'sent',
    operation: {
      completionId: completionA,
      kind: 'create',
      revision: 2,
      originalCompletedAt: instant,
    },
  })
  expect(resent!.operation.operationId).not.toBe(operation.operationId)
})

describe('outgoing delivery uses frozen server-id payloads', () => {
  test('markSentBatch freezes the server-id payload once and a retry after the category binding is gone returns identical bytes', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    await service.execute(completionCommand(await file.read()))

    // Act
    const first = await freeze(service)
    const operationId = first[0]!.operation.operationId
    await file.update((current) => {
      const state = structuredClone(current)
      delete state.binding!.serverCategoryIds[category1]
      state.revision++
      return state
    })
    const retry = await freeze(service)

    // Assert
    expect(first).toHaveLength(1)
    expect(first[0]!.state).toBe('sent')
    expect(first[0]!.wire).toMatchObject({ operationId, categoryId: 1 })
    expect(first[0]!.operation.categoryId).toBe(category1)
    expect(JSON.stringify(retry[0]!.wire)).toBe(JSON.stringify(first[0]!.wire))
  })

  test('a completion whose category has no server id waits while another category still sends', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    let state = await service.execute(completionCommand(await file.read()))
    const secondCategoryDraft = state.drafts[category2]!
    state = await service.execute({
      type: 'complete',
      commandId: randomUUID(),
      categoryId: category2,
      baseRevision: secondCategoryDraft.revision,
      rowId: secondCategoryDraft.rows[0]!.id,
      completionId: completionB,
      completedAt: instant,
      timezone: 'Asia/Tokyo',
    })
    await file.update((current) => {
      const next = structuredClone(current)
      delete next.binding!.serverCategoryIds[category2]
      next.revision++
      return next
    })

    // Act
    const batch = await freeze(service)

    // Assert
    expect(batch.map((entry) => entry.operation.completionId)).toEqual([
      completionA,
    ])
    const after = await file.read()
    // B has no entry: it is still derivable once its category has a server id.
    expect(
      Object.values(after.outbox).some(
        (entry) => entry.operation.completionId === completionB,
      ),
    ).toBe(false)
    expect((await service.pendingWork(16)).sendable).toBe(0)
  })

  test('markSentBatch for an account other than the attached one sends nothing', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    await service.execute(completionCommand(await file.read()))

    // Act
    const batch = await service.markSentBatch('account-b', 16)

    // Assert
    expect(batch).toEqual([])
    expect(Object.values((await file.read()).outbox)).toEqual([])
  })

  test('a late receipt after the editor changed applies only to its own operation', async () => {
    // Arrange
    const { file, service } = await createWorkspace('First\nSecond')
    let state = await service.execute(completionCommand(await file.read()))
    state = await service.execute(
      completionCommand(await file.read(), completionB, 1),
    )
    const operationA = (await service.markSentBatch(accountId, 1))[0]!.operation
    expect(operationA.completionId).toBe(completionA)
    await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Act
    state = await service.acceptReceipts(accountId, [
      {
        operationId: operationA.operationId,
        completionId: completionA,
        revision: 1,
        status: 'applied',
        projection: {
          completionId: completionA,
          revision: 1,
          cancelled: false,
          categoryId: 1,
          title: 'First',
          completedAt: instant,
        },
      },
    ])

    // Assert
    expect(
      Object.values(state.outbox).filter(
        (entry) => entry.operation.completionId === completionB,
      ),
    ).toEqual([])
    expect(
      (await freeze(service)).map((e) => e.operation.completionId),
    ).toContain(completionB)
    expect(state.completions[completionA]!.cancelled).toBe(true)
  })

  test('checkpointing a receipted completion keeps its title and text on the Mac and in the export', async () => {
    // Arrange
    const { file, service, setNow } = await createWorkspace(
      'Distinct export title\nLater',
      true,
    )
    let state = await service.execute(completionCommand(await file.read()))
    const operation = (await freeze(service))[0]!.operation
    state = await service.clearDue()
    const projection = {
      completionId: completionA,
      revision: 1,
      cancelled: false,
      categoryId: 1,
      title: 'Distinct export title',
      completedAt: instant,
    }
    const checkpoint = {
      day: '2026-10-21',
      timezone: 'Asia/Tokyo',
      total: 1,
      fetchedAt: instant + 6000,
      identities: { [completionA]: projection },
    }
    state = await service.acceptReceipts(accountId, [
      {
        operationId: operation.operationId,
        completionId: completionA,
        revision: 1,
        status: 'applied',
        projection,
      },
    ])

    // Act
    setNow(instant + 6000)
    state = await service.checkpoint(accountId, state.revision, checkpoint)

    // Assert
    expect(state.completions[completionA]).toBeUndefined()
    expect(state.retiredCompletions[completionA]).toMatchObject({
      title: 'Distinct export title',
      rawText: 'Distinct export title',
    })
    expect(JSON.stringify(await file.read())).toContain('Distinct export title')
  })

  // Regression: /ship Step 11 rerun (Codex adversarial) 2026-11-03 — a checkpoint retired a keep
  // whose Undo had not reached the dashboard and recorded the dashboard's uncancelled state.
  test('a count checkpoint keeps an Undo the dashboard has not received yet', async () => {
    // Arrange
    const { file, service, setNow } = await createWorkspace()
    let state = await service.execute(completionCommand(await file.read()))
    const operation = (await freeze(service))[0]!.operation
    const projection = {
      completionId: completionA,
      revision: 1,
      cancelled: false,
      categoryId: 1,
      title: 'Original',
      completedAt: instant,
    }
    state = await service.acceptReceipts(accountId, [
      {
        operationId: operation.operationId,
        completionId: completionA,
        revision: 1,
        status: 'applied',
        projection,
      },
    ])
    state = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Act
    setNow(instant + 60 * 60_000)
    state = await service.checkpoint(accountId, state.revision, {
      day: '2026-10-21',
      timezone: 'Asia/Tokyo',
      total: 1,
      fetchedAt: instant + 60 * 60_000,
      identities: { [completionA]: projection },
    })

    // Assert
    expect(state.retiredCompletions[completionA]).toBeUndefined()
    expect(state.completions[completionA]).toMatchObject({
      cancelled: true,
      revision: 2,
    })
  })

  // Regression: /ship exception review (Claude adversarial) 2026-11-03 — a keep cancelled here and
  // already cancelled on the dashboard was never retired once checkpoints kept unsent changes.
  test('a count checkpoint retires an Undo the dashboard already holds as cancelled', async () => {
    // Arrange
    const { file, service, setNow } = await createWorkspace()
    let state = await service.execute(completionCommand(await file.read()))
    const operation = (await freeze(service))[0]!.operation
    const uploaded = {
      completionId: completionA,
      revision: 1,
      cancelled: false,
      categoryId: 1,
      title: 'Original',
      completedAt: instant,
    }
    state = await service.acceptReceipts(accountId, [
      {
        operationId: operation.operationId,
        completionId: completionA,
        revision: 1,
        status: 'applied',
        projection: uploaded,
      },
    ])
    state = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })
    const cancel = (await freeze(service))[0]!.operation
    const tombstone = { ...uploaded, revision: 1, cancelled: true }
    state = await service.acceptReceipts(accountId, [
      {
        operationId: cancel.operationId,
        completionId: completionA,
        revision: cancel.revision,
        status: 'applied',
        projection: tombstone,
      },
    ])

    // Act
    setNow(instant + 60 * 60_000)
    state = await service.checkpoint(accountId, state.revision, {
      day: '2026-10-21',
      timezone: 'Asia/Tokyo',
      total: 0,
      fetchedAt: instant + 60 * 60_000,
      identities: { [completionA]: tombstone },
    })

    // Assert
    expect(state.completions[completionA]).toBeUndefined()
    expect(state.retiredCompletions[completionA]).toMatchObject({
      cancelled: true,
    })
  })
})

describe('attaching the account categories to the device workspace', () => {
  test('the first reconcile binds the account, pairs the default category and adds a server-only category', async () => {
    // Arrange
    const { file, service } = await createUnboundWorkspace()

    // Act
    const state = await service.reconcileCategories({
      accountId,
      displayEmail: 'owner@example.com',
      categories: [
        serverCategory(1),
        serverCategory(2, { name: 'Category 2' }),
        serverCategory(3, { name: 'Ideas' }),
      ],
      deletions: [],
    })

    // Assert
    expect(state.binding).toMatchObject({
      accountId,
      displayEmail: 'owner@example.com',
      serverCategoryIds: {
        [category1]: 1,
        [category2]: 2,
        [categoryUuid(100)]: 3,
      },
    })
    expect(state.categories.map((category) => category.name)).toEqual([
      'General',
      'Category 2',
      'Ideas',
    ])
    expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'General draft',
    ])
    expect(
      state.drafts[categoryUuid(100)]!.rows.map((row) => row.text),
    ).toEqual([''])
    expect((await file.read()).binding?.accountId).toBe(accountId)
  })

  test('a server rename applies when the category is unchanged locally', async () => {
    // Arrange
    const { service } = await createUnboundWorkspace()
    await service.reconcileCategories({
      accountId,
      displayEmail: null,
      categories: [
        serverCategory(1),
        serverCategory(2, { name: 'Category 2' }),
      ],
      deletions: [],
    })

    // Act
    const state = await service.reconcileCategories({
      accountId,
      displayEmail: null,
      categories: [serverCategory(1), serverCategory(2, { name: 'Projects' })],
      deletions: [],
    })

    // Assert
    expect(
      state.categories.find((category) => category.id === category2)?.name,
    ).toBe('Projects')
  })

  test('when both sides renamed a category the dashboard name shows and this Mac name stays as a conflict row', async () => {
    // Arrange
    const { file, service } = await createUnboundWorkspace()
    await service.reconcileCategories({
      accountId,
      displayEmail: null,
      categories: [
        serverCategory(1),
        serverCategory(2, { name: 'Category 2' }),
      ],
      deletions: [],
    })
    await file.update((current) => {
      const next = structuredClone(current)
      next.categories.find((category) => category.id === category2)!.name =
        'My own name'
      next.revision++
      return next
    })

    // Act
    const state = await service.reconcileCategories({
      accountId,
      displayEmail: null,
      categories: [
        serverCategory(1),
        serverCategory(2, { name: 'Server name' }),
      ],
      deletions: [],
    })

    // Assert
    expect(
      state.categories.find((category) => category.id === category2)?.name,
    ).toBe('Server name')
    expect(state.binding?.declined[category2]?.name).toEqual({
      kind: 'conflict',
      localValue: 'My own name',
      serverValue: 'Server name',
    })
  })

  test('a bound category the server no longer lists keeps its writing until the user confirms a move', async () => {
    // Arrange
    const { service } = await createUnboundWorkspace()
    await service.reconcileCategories({
      accountId,
      displayEmail: null,
      categories: [
        serverCategory(1),
        serverCategory(2, { name: 'Category 2' }),
      ],
      deletions: [],
    })

    // Act
    const removed = await service.reconcileCategories({
      accountId,
      displayEmail: null,
      categories: [serverCategory(1)],
      deletions: [{ sourceId: 2, destinationId: 1 }],
    })
    const confirmed = await service.execute({
      type: 'moveCategory',
      commandId: randomUUID(),
      sourceId: category2,
      destinationId: category1,
    })

    // Assert
    expect(
      removed.categories.find((category) => category.id === category2)?.removed,
    ).toBe(true)
    expect(removed.drafts[category2]!.rows.map((row) => row.text)).toEqual([
      'Work draft',
    ])
    expect(removed.binding!.deletionReceipts).toEqual({
      [category2]: category1,
    })
    expect(confirmed.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'General draft',
      '',
      'Work draft',
    ])
    expect(confirmed.drafts[category2]).toBeUndefined()
  })

  test('reconciling a different account than the bound one is refused and changes nothing', async () => {
    // Arrange
    const { file, service } = await createUnboundWorkspace()
    await service.reconcileCategories({
      accountId,
      displayEmail: null,
      categories: [
        serverCategory(1),
        serverCategory(2, { name: 'Category 2' }),
      ],
      deletions: [],
    })
    const before = await file.read()

    // Act / Assert
    await expect(
      service.reconcileCategories({
        accountId: 'account-b',
        displayEmail: null,
        categories: [serverCategory(9, { name: 'Other' })],
        deletions: [],
      }),
    ).rejects.toMatchObject({ reason: 'command-conflict' })
    expect(await file.read()).toEqual(before)
  })
})

describe('keep mode leaves finished lines in place', () => {
  test('completing a typed finished line in keep mode is refused as finished-line and records nothing', async () => {
    // Arrange
    const fixture = await createWorkspace('- [x] Typed done\nLater', false)
    const state = await fixture.file.read()

    // Act
    const completing = fixture.service.execute(completionCommand(state))

    // Assert
    await expect(completing).rejects.toMatchObject({ reason: 'finished-line' })
    const after = await fixture.file.read()
    expect(Object.keys(after.completions)).toEqual([])
    expect(after.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      '- [x] Typed done',
      'Later',
    ])
  })

  test('clear mode still records and clears a typed finished line', async () => {
    // Arrange
    const fixture = await createWorkspace('- [x] Typed done\nLater', true)

    // Act
    const state = await fixture.service.execute(
      completionCommand(await fixture.file.read()),
    )

    // Assert
    expect(Object.keys(state.completions)).toEqual([completionA])
    expect(state.completions[completionA]!.title).toBe('Typed done')
    expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      'Later',
    ])
  })

  test('a stale revision is still reported as a revision conflict before the finished-line refusal', async () => {
    // Arrange
    const fixture = await createWorkspace('- [x] Typed done\nLater', false)
    const state = await fixture.file.read()
    const command = completionCommand(state)
    if (command.type !== 'complete')
      throw new Error('Expected a complete command')

    // Act
    const completing = fixture.service.execute({
      ...command,
      baseRevision: command.baseRevision + 1,
    })

    // Assert
    await expect(completing).rejects.toMatchObject({
      reason: 'revision-conflict',
    })
  })

  test('completing an unfinished line in keep mode still records it and leaves it struck in place', async () => {
    // Arrange
    const fixture = await createWorkspace('- [ ] Write notes\nLater', false)

    // Act
    const state = await fixture.service.execute(
      completionCommand(await fixture.file.read()),
    )

    // Assert
    expect(Object.keys(state.completions)).toEqual([completionA])
    expect(state.drafts[category1]!.rows.map((row) => row.text)).toEqual([
      '- [x] Write notes',
      'Later',
    ])
  })
})

describe('durable task-addition receipts', () => {
  test('a fresh owner can confirm an original addition only in its saving account and cannot reuse its UUID for different writing', async () => {
    // Arrange
    const { file, service, options } = await createWorkspace()
    const operationId = '00000000-0000-4000-8000-000000000201'
    const request = {
      operationId,
      accountId,
      categoryId: category2,
      title: 'Send the invoice',
    }
    // Act
    await service.appendTask(request)
    const reopened = new WorkspaceService(new AtomicWorkspaceFile(options))
    const original = await reopened.findTaskAddition({ operationId, accountId })
    const other = await reopened.findTaskAddition({
      operationId,
      accountId: 'account-b',
    })
    const detached = await reopened.findTaskAddition({
      operationId,
      accountId: null,
    })
    // Assert
    const state = await file.read()
    const rows = state.drafts[category2]?.rows
    expect(rows?.map((row) => row.text)).toEqual([
      'Target writing',
      '- [ ] Send the invoice',
    ])
    expect(original).toEqual({
      accountId: 'account-a',
      deviceId: state.deviceId,
      categoryId: '00000000-0000-4000-8000-000000000002',
      categoryPath: 'Category 2',
      rowId: rows?.[1]?.id,
      title: 'Send the invoice',
    })
    expect(other).toBeNull()
    expect(detached).toBeNull()
    if (!original) throw new Error('Expected the durable receipt')
    original.title = 'Changed by the lookup caller'
    await expect(
      reopened.findTaskAddition({ operationId, accountId }),
    ).resolves.toMatchObject({ title: 'Send the invoice' })
    await expect(
      reopened.appendTask({ ...request, title: 'Different task' }),
    ).rejects.toMatchObject({ reason: 'command-conflict' })
    expect(await file.read()).toEqual(state)
  })

  test('an interrupted task addition is only confirmed after the directory barrier succeeds without another write', async () => {
    // Arrange
    const { options } = await createWorkspace()
    const writer = new WorkspaceService(
      new AtomicWorkspaceFile({
        ...options,
        onStage(stage) {
          if (stage === 'replaced') throw new Error('Interrupted after rename')
        },
      }),
    )
    const request = {
      operationId: '00000000-0000-4000-8000-000000000204',
      accountId,
      categoryId: category2,
      title: 'Keep the original addition',
    }
    await expect(writer.appendTask(request)).rejects.toThrow(
      'Interrupted after rename',
    )
    let barrierAvailable = false
    let writeAttempts = 0
    const file = new AtomicWorkspaceFile({
      ...options,
      onStage(stage) {
        if (stage === 'before-write') writeAttempts++
        if (stage === 'directory-flushed' && !barrierAvailable)
          throw new Error('Directory barrier failed')
      },
    })
    const reopened = new WorkspaceService(file)
    const lookup = {
      operationId: request.operationId,
      accountId,
      original: { title: request.title, categoryId: category2 },
    }
    const primary = await readFile(file.path)
    const recovery = await readFile(file.recoveryPath)

    // Act / Assert
    await expect(reopened.findTaskAddition(lookup)).rejects.toThrow(
      'Directory barrier failed',
    )
    expect(writeAttempts).toBe(0)
    barrierAvailable = true
    await expect(reopened.findTaskAddition(lookup)).resolves.toMatchObject({
      title: 'Keep the original addition',
      categoryId: '00000000-0000-4000-8000-000000000002',
    })
    expect(writeAttempts).toBe(0)
    expect(await readFile(file.path)).toEqual(primary)
    expect(await readFile(file.recoveryPath)).toEqual(recovery)
    expect(
      (await file.read()).drafts[category2]?.rows.map((row) => row.text),
    ).toEqual(['Target writing', '- [ ] Keep the original addition'])
  })

  test.each(['current', 'legacy'] as const)(
    'a %s task receipt still prevents duplicate writing after 2,000 ordinary commands and a restart',
    async (format) => {
      // Arrange
      const { file, service, options } = await createWorkspace()
      const operationId = '00000000-0000-4000-8000-000000000205'
      const request = {
        operationId,
        accountId,
        categoryId: category2,
        title: 'Keep exactly one task',
      }
      await service.appendTask(request)
      await file.update((state) => {
        const next = structuredClone(state)
        if (format === 'legacy') {
          const receipt =
            next.taskAdditionReceipts[operationId] ??
            next.commandReceipts[operationId]
          if (!receipt) throw new Error('Missing saved task receipt')
          next.commandReceipts[operationId] = {
            ...receipt,
            revision: 1,
          }
          delete next.taskAdditionReceipts[operationId]
        }
        // Seed the receipts from the earlier commits; a real command advances the pruning window.
        for (let index = 1; index < 2_000; index++) {
          next.revision++
          next.commandReceipts[randomUUID()] = {
            digest: 'ordinary-command-' + index,
            revision: next.revision,
          }
        }
        return next
      })
      await service.execute({
        type: 'select',
        commandId: randomUUID(),
        categoryId: category1,
      })
      const reopened = new WorkspaceService(new AtomicWorkspaceFile(options))

      // Act
      const receipt = await reopened.findTaskAddition({
        operationId,
        accountId,
      })
      await reopened.appendTask(request)

      // Assert
      expect(receipt).toMatchObject({
        accountId: 'account-a',
        categoryId: '00000000-0000-4000-8000-000000000002',
        title: 'Keep exactly one task',
      })
      const persisted = await file.read()
      expect(persisted.revision).toBe(2_001)
      expect(persisted.drafts[category2]?.rows.map((row) => row.text)).toEqual([
        'Target writing',
        '- [ ] Keep exactly one task',
      ])
      await expect(
        reopened.execute({
          type: 'select',
          commandId: operationId,
          categoryId: category1,
        }),
      ).rejects.toMatchObject({ reason: 'command-conflict' })
    },
  )

  test('looking up an absent or legacy command receipt leaves the saved writing and workspace revision intact', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    const legacy = '00000000-0000-4000-8000-000000000202'
    const expired = '00000000-0000-4000-8000-000000000203'
    await service.appendTask({
      operationId: expired,
      title: 'Keep this writing',
      categoryId: category1,
      accountId,
    })
    await file.update((state) => {
      const next = structuredClone(state)
      delete next.commandReceipts[expired]
      delete next.taskAdditionReceipts[expired]
      next.commandReceipts[legacy] = {
        digest: 'old-command-digest',
        revision: next.revision,
      }
      return next
    })
    const before = await file.read()
    // Act
    const missing = await service.findTaskAddition({
      operationId: expired,
      accountId,
    })
    const older = await service.findTaskAddition({
      operationId: legacy,
      accountId,
    })
    // Assert
    expect(missing).toBeNull()
    expect(older).toBeNull()
    expect(await file.read()).toEqual(before)
  })

  test('deleting the selected target before an agent commits cannot divert a new task or completion into another category', async () => {
    // Arrange
    const { file, service } = await createWorkspace()
    const selected = await service.execute({
      type: 'select',
      commandId: randomUUID(),
      categoryId: category2,
    })
    expect(selected.selectedCategoryId).toBe(category2)
    await service.execute({
      type: 'categoryDelete',
      commandId: randomUUID(),
      categoryId: category2,
      destinationId: category1,
    })
    const before = await file.read()
    expect(before.selectedCategoryId).toBe(category1)

    // Act
    const results = await Promise.allSettled([
      service.appendTask({
        operationId: randomUUID(),
        title: 'Stay in the original selection',
        selectedAtStart: category2,
        accountId,
      }),
      service.appendTask({
        operationId: randomUUID(),
        title: 'Stay in Work',
        categoryId: category2,
        accountId,
      }),
      service.execute({
        type: 'recordCompletedTask',
        commandId: randomUUID(),
        completionId: completionA,
        categoryId: category2,
        title: 'Completed in Work',
        completedAt: instant,
        timezone: 'Asia/Tokyo',
      }),
    ])

    // Assert
    expect(results).toEqual([
      {
        status: 'rejected',
        reason: expect.objectContaining({ reason: 'category-unavailable' }),
      },
      {
        status: 'rejected',
        reason: expect.objectContaining({ reason: 'category-unavailable' }),
      },
      {
        status: 'rejected',
        reason: expect.objectContaining({ reason: 'category-unavailable' }),
      },
    ])
    expect(await file.read()).toEqual(before)
  })
})

/** Saves the first note with a change of its rows, as the editor does. */
async function saveRows(
  service: WorkspaceService,
  state: OfflineWorkspace,
  change: (
    rows: OfflineWorkspace['drafts'][string]['rows'],
  ) => OfflineWorkspace['drafts'][string]['rows'],
): Promise<OfflineWorkspace> {
  const { revision, rows } = state.drafts[category1]!
  return service.execute({
    type: 'save',
    commandId: randomUUID(),
    categoryId: category1,
    baseRevision: revision,
    rows: change(rows),
  })
}

// Value: protects=one record for one finished line, with the writer's own words; fails_when=a typo stays in Details and in the
// year, the time moves, or a record takes words that are not those of its line; no_claim=when the editor asks, see NativeEditor.first-line.test.tsx.
describe('a finished line with corrected words', () => {
  /** Finishes "Pay teh rent" in a note of two lines. */
  async function finishedLine(clear = false) {
    const fixture = await createWorkspace('Pay teh rent\nLater', clear)
    const state = await fixture.service.execute(
      completionCommand(await fixture.file.read()),
    )
    return { ...fixture, state }
  }

  test('gives them to its record, and keeps the time and the day', async () => {
    // Arrange
    const { service, state } = await finishedLine()
    const saved = await saveRows(service, state, ([finished, later]) => [
      {
        id: randomUUID(),
        text: '- [x] Pay the rent  ',
        completionId: finished!.completionId,
      },
      { id: randomUUID(), text: 'A line typed in the same moment' },
      later!,
    ])
    expect(saved.completions[completionA]?.title).toBe('Pay teh rent')

    // Act
    const corrected = await service.execute({
      type: 'correctWords',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(corrected.completions[completionA]).toMatchObject({
      title: 'Pay the rent',
      completedAt: instant,
      originalCompletedAt: instant,
      timezone: 'Asia/Tokyo',
      revision: 2,
    })

    // Act
    const opened = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert: one line, with every character that is in the note
    expect(opened.drafts[category1]!.rows.map(({ text }) => text)).toEqual([
      'Pay the rent  ',
      'A line typed in the same moment',
      'Later',
    ])
  })

  test('opens with its new words also before the record has them', async () => {
    // Arrange
    const { service, state } = await finishedLine()
    await saveRows(service, state, ([finished, later]) => [
      { ...finished!, id: randomUUID(), text: '- [x] Pay the rent' },
      later!,
    ])

    // Act
    const opened = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(opened.drafts[category1]!.rows.map(({ text }) => text)).toEqual([
      'Pay the rent',
      'Later',
    ])
  })

  test('keeps its box when it was finished from a "- [ ] " row', async () => {
    // Arrange
    const { file, service } = await createWorkspace('  - [ ] Buy mlik')
    const state = await service.execute(completionCommand(await file.read()))
    await saveRows(service, state, ([finished]) => [
      { ...finished!, id: randomUUID(), text: '  - [x] Buy milk' },
    ])
    await service.execute({
      type: 'correctWords',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Act
    const opened = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(opened.drafts[category1]!.rows.map(({ text }) => text)).toEqual([
      '  - [ ] Buy milk',
    ])
  })

  test('sends them to the dashboard as a change of the same record', async () => {
    // Arrange
    const { file, service, state } = await finishedLine()
    const [created] = await freeze(service)
    await service.acceptReceipts(accountId, [
      {
        operationId: created!.operation.operationId,
        completionId: completionA,
        revision: 1,
        status: 'applied',
        projection: {
          completionId: completionA,
          revision: 1,
          cancelled: false,
          categoryId: 1,
          title: 'Pay teh rent',
          completedAt: instant,
        },
      },
    ])
    await saveRows(service, state, ([finished, later]) => [
      { ...finished!, id: randomUUID(), text: '- [x] Pay the rent' },
      later!,
    ])

    // Act
    await service.execute({
      type: 'correctWords',
      commandId: randomUUID(),
      completionId: completionA,
    })
    const [sent] = await freeze(service)

    // Assert
    expect(sent!.operation).toMatchObject({
      completionId: completionA,
      title: 'Pay the rent',
      completedAt: instant,
      revision: 2,
      expectedRemoteRevision: 1,
    })
    expect((await file.read()).completions[completionA]?.title).toBe(
      'Pay the rent',
    )
  })

  test.each([
    [
      'a second row that claims the same record',
      (rows: OfflineWorkspace['drafts'][string]['rows']) => [
        ...rows,
        {
          id: randomUUID(),
          text: '- [x] Other words',
          completionId: completionA,
        },
      ],
    ],
    [
      'an open row',
      ([finished, later]: OfflineWorkspace['drafts'][string]['rows']) => [
        { ...finished!, id: randomUUID(), text: 'Other words' },
        later!,
      ],
    ],
  ])('does not take the words of %s', async (_what, change) => {
    // Arrange
    const { service, state } = await finishedLine()

    // Act
    const saved = await saveRows(service, state, change)

    // Assert
    expect(
      saved.drafts[category1]!.rows.find(({ text }) =>
        text.endsWith('Other words'),
      ),
    ).not.toHaveProperty('completionId')
    expect(saved.completions[completionA]?.title).toBe('Pay teh rent')
  })

  test('a record whose line is not in a note any more is refused and keeps its words', async () => {
    // Arrange
    const { file, service, state } = await finishedLine()
    await saveRows(service, state, ([, later]) => [later!])

    // Act
    const correcting = service.execute({
      type: 'correctWords',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    await expect(correcting).rejects.toMatchObject({
      reason: 'record-unavailable',
    })
    expect((await file.read()).completions[completionA]?.title).toBe(
      'Pay teh rent',
    )
  })

  // Value: protects=every character of the note; fails_when=the spaces around the words go away with a correction; no_claim=none beyond protects.
  test('opens with the spaces that stood around its words, also after two corrections', async () => {
    // Arrange
    const { file, service } = await createWorkspace('  Pay teh rent  \nLater')
    let state = await service.execute(completionCommand(await file.read()))

    // Act
    for (const words of ['Pay the rent', 'Pay the rents']) {
      await saveRows(service, state, ([finished, later]) => [
        { ...finished!, id: randomUUID(), text: `- [x] ${words}` },
        later!,
      ])
      state = await service.execute({
        type: 'correctWords',
        commandId: randomUUID(),
        completionId: completionA,
      })
    }
    const opened = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(opened.drafts[category1]!.rows[0]!.text).toBe('  Pay the rents  ')
  })

  // Value: protects=what was written at first; fails_when=a plain line whose words looked like a box for a while opens with a box; no_claim=a line that CoreLive Dashboard renamed meanwhile.
  test('opens without a box when its words only looked like one for a while', async () => {
    // Arrange
    const fixture = await finishedLine()
    let { state } = fixture
    for (const text of ['- [x] - [ ] Pay the rent', '- [x] Pay the rent']) {
      await saveRows(fixture.service, state, ([finished, later]) => [
        { ...finished!, id: randomUUID(), text },
        later!,
      ])
      state = await fixture.service.execute({
        type: 'correctWords',
        commandId: randomUUID(),
        completionId: completionA,
      })
    }

    // Act
    const opened = await fixture.service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(opened.drafts[category1]!.rows[0]!.text).toBe('Pay the rent')
  })

  test('opens without a space that was typed before its words and deleted again', async () => {
    // Arrange
    const fixture = await finishedLine()
    let { state } = fixture
    for (const text of ['- [x]  Pay teh rent', '- [x] Pay teh rent']) {
      await saveRows(fixture.service, state, ([finished, later]) => [
        { ...finished!, id: randomUUID(), text },
        later!,
      ])
      state = await fixture.service.execute({
        type: 'correctWords',
        commandId: randomUUID(),
        completionId: completionA,
      })
    }

    // Act
    const opened = await fixture.service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(opened.drafts[category1]!.rows[0]!.text).toBe('Pay teh rent')
  })

  // Value: protects=the last copy of the words; fails_when=Undo leaves an empty line and takes the record away; no_claim=the check mark in the note, which opens nothing without words.
  test('gets its words back from Undo when only the check mark was left', async () => {
    // Arrange
    const { service, state } = await finishedLine()
    await saveRows(service, state, ([finished, later]) => [
      { ...finished!, id: randomUUID(), text: '- [x] ' },
      later!,
    ])

    // Act
    const opened = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(opened.drafts[category1]!.rows.map(({ text }) => text)).toEqual([
      'Pay teh rent',
      'Later',
    ])
  })

  // Value: protects=the choice between two versions; fails_when=words of the note that were not chosen come back into the record later; no_claim=the dialog.
  test('does not bring its words into the record after the version of the dashboard was chosen', async () => {
    // Arrange
    const { file, service } = await createWorkspace('Tea\nLater')
    const state = await service.execute(completionCommand(await file.read()))
    const { operation } = (await freeze(service))[0]!
    await service.acceptReceipts(accountId, [
      {
        operationId: operation.operationId,
        completionId: completionA,
        revision: 1,
        status: 'rejected',
        reason: 'conflict',
        projection: {
          completionId: completionA,
          revision: 3,
          cancelled: false,
          categoryId: 1,
          title: 'Coffee',
          completedAt: instant,
        },
      },
    ])
    await saveRows(service, state, ([finished, later]) => [
      { ...finished!, id: randomUUID(), text: '- [x] Teas' },
      later!,
    ])

    // Act
    await service.execute({
      type: 'resolveConflict',
      commandId: randomUUID(),
      completionId: completionA,
      choice: 'server',
      expectedRemoteRevision: 3,
      expectedLocalRevision: 1,
    })
    // LiveEditor still means to send the words that it had.
    await service.execute({
      type: 'correctWords',
      commandId: randomUUID(),
      completionId: completionA,
    })
    await service.correctLeftLines()

    // Assert
    const { completions, drafts, outbox } = await file.read()
    expect(completions[completionA]!.title).toBe('Coffee')
    expect(Object.values(outbox)).toEqual([])
    expect(drafts[category1]!.rows[0]!.text).toBe('- [x] Teas')
  })

  // Value: protects=a check mark that tells the truth; fails_when=the note shows a line as finished that was opened on CoreLive Dashboard; no_claim=the dialog that asks.
  test('opens in the note when the version of the dashboard is chosen, where it was opened', async () => {
    // Arrange
    const { file, service } = await createWorkspace('Tea\nLater')
    await service.execute(completionCommand(await file.read()))
    const { operation } = (await freeze(service))[0]!
    await service.acceptReceipts(accountId, [
      {
        operationId: operation.operationId,
        completionId: completionA,
        revision: 1,
        status: 'rejected',
        reason: 'conflict',
        projection: {
          completionId: completionA,
          revision: 3,
          cancelled: true,
          categoryId: 1,
          title: 'Tea',
          completedAt: instant,
        },
      },
    ])

    // Act
    await service.execute({
      type: 'resolveConflict',
      commandId: randomUUID(),
      completionId: completionA,
      choice: 'server',
      expectedRemoteRevision: 3,
      expectedLocalRevision: 1,
    })

    // Assert
    const { completions, drafts } = await file.read()
    expect(completions[completionA]!.cancelled).toBe(true)
    expect(drafts[category1]!.rows.map(({ text }) => text)).toEqual([
      'Tea',
      'Later',
    ])
    expect(drafts[category1]!.rows[0]!.completionId).toBeUndefined()
  })

  // Value: protects=the choice between two versions; fails_when=words that look like a box count as new at the next start, and go to CoreLive Dashboard; no_claim=the dialog.
  test('keeps the name from the dashboard when its own words look like a box', async () => {
    // Arrange
    const { file, service } = await createWorkspace('Tea\nLater')
    const state = await service.execute(completionCommand(await file.read()))
    const { operation } = (await freeze(service))[0]!
    await service.acceptReceipts(accountId, [
      {
        operationId: operation.operationId,
        completionId: completionA,
        revision: 1,
        status: 'rejected',
        reason: 'conflict',
        projection: {
          completionId: completionA,
          revision: 3,
          cancelled: false,
          categoryId: 1,
          title: 'Coffee',
          completedAt: instant,
        },
      },
    ])
    await saveRows(service, state, ([finished, later]) => [
      { ...finished!, id: randomUUID(), text: '- [x] - [ ] Tea' },
      later!,
    ])

    // Act
    await service.execute({
      type: 'resolveConflict',
      commandId: randomUUID(),
      completionId: completionA,
      choice: 'server',
      expectedRemoteRevision: 3,
      expectedLocalRevision: 1,
    })
    // LiveEditor still means to send the words that it had.
    await service.execute({
      type: 'correctWords',
      commandId: randomUUID(),
      completionId: completionA,
    })
    await service.correctLeftLines()

    // Assert
    const { completions, drafts, outbox } = await file.read()
    expect(completions[completionA]!.title).toBe('Coffee')
    expect(Object.values(outbox)).toEqual([])
    expect(drafts[category1]!.rows[0]!.text).toBe('- [x] - [ ] Tea')
  })

  test('opens as it was written when its new words look like a box', async () => {
    // Arrange
    const { service, state } = await finishedLine()
    await saveRows(service, state, ([finished, later]) => [
      { ...finished!, id: randomUUID(), text: '- [x] - [ ] Pay the rent' },
      later!,
    ])
    await service.execute({
      type: 'correctWords',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Act
    const opened = await service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(opened.drafts[category1]!.rows[0]!.text).toBe('- [ ] Pay the rent')
  })

  // Value: protects=text of a category for notes, which never leaves this Mac; fails_when=a changed "- [x] " row there still reaches the record and the account; no_claim=the switch itself.
  test('stays out of the record in a category that became one for notes', async () => {
    // Arrange
    const { service, state } = await finishedLine()
    await service.execute({
      type: 'categorySetNotesOnly',
      commandId: randomUUID(),
      categoryId: category1,
      notesOnly: true,
    })

    // Act
    const saved = await saveRows(service, state, ([finished, later]) => [
      { ...finished!, id: randomUUID(), text: '- [x] Pay teh rent, privately' },
      later!,
    ])
    const correcting = service.execute({
      type: 'correctWords',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    await expect(correcting).rejects.toMatchObject({
      reason: 'record-unavailable',
    })
    expect(saved.drafts[category1]!.rows[0]).not.toHaveProperty('completionId')
    const [sent] = await freeze(service)
    expect(sent!.operation).toMatchObject({ title: 'Pay teh rent' })
  })

  // Value: protects=corrected writing from a clear that was planned before the writer chose to keep finished lines; fails_when=the row goes away after the delay; no_claim=the delay itself.
  test('stays in the note when it waited to be cleared before', async () => {
    // Arrange
    const { file, service, setNow } = await createWorkspace(
      'Pay teh rent\nLater',
      true,
    )
    const setSettings = async (patch: object): Promise<OfflineWorkspace> =>
      service.execute({
        type: 'preferences',
        commandId: randomUUID(),
        expectedRevision: (await file.read()).preferences.revision,
        patch,
      })
    await setSettings({ liveEditorClearDelayMs: 1000 })
    await service.execute(completionCommand(await file.read()))
    const state = await setSettings({ liveEditorClearOnComplete: false })
    await saveRows(service, state, ([finished, later]) => [
      { ...finished!, id: randomUUID(), text: '- [x] Pay the rent' },
      later!,
    ])
    await service.execute({
      type: 'correctWords',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Act
    setNow(instant + 2000)
    await service.clearDue()

    // Assert
    expect(
      (await file.read()).drafts[category1]!.rows.map(({ text }) => text),
    ).toEqual(['- [x] Pay the rent', 'Later'])
  })

  // Value: protects=one record for a line that goes away and returns, as after Command+Z; fails_when=a save in between cuts them apart, or another line takes the record; no_claim=what the editor names, see line-marks.test.ts.
  test.each([
    ['with its words', '- [x] Pay teh rent', false, completionA],
    // The editor knows which line it was, also when it was corrected before the next save.
    ['with corrected words', '- [x] Pay the rent', false, completionA],
    ['after it was opened in Details', '- [x] Pay teh rent', true, undefined],
  ])(
    'finds its record again when it returns %s',
    async (_how, text, isOpened, expected) => {
      // Arrange
      const { service, state } = await finishedLine()
      let gone = await saveRows(service, state, ([, later]) => [later!])
      if (isOpened)
        gone = await service.execute({
          type: 'undo',
          commandId: randomUUID(),
          completionId: completionA,
        })

      // Act
      const saved = await saveRows(service, gone, (rows) => [
        ...rows,
        { id: randomUUID(), text, completionId: completionA },
      ])

      // Assert
      expect(saved.drafts[category1]!.rows.at(-1)?.completionId).toBe(expected)
    },
  )

  // Value: protects=a name that somebody gave on CoreLive Dashboard; fails_when=cutting a line and pasting it back takes the name away; no_claim=lines with new words.
  test('a line that comes back with its old words leaves the name from the dashboard alone', async () => {
    // Arrange
    const { file, service } = await finishedLine()
    await file.update((current) => {
      const changed = structuredClone(current)
      changed.completions[completionA]!.title = 'Pay the rent for May'
      return changed
    })

    // Act
    const answered = await service.execute({
      type: 'correctWords',
      commandId: randomUUID(),
      completionId: completionA,
    })

    // Assert
    expect(answered.completions[completionA]?.title).toBe(
      'Pay the rent for May',
    )
  })

  // Value: protects=a correction from a crash; fails_when=the note and Details differ for good, or a name from CoreLive Dashboard is lost; no_claim=that the worker asks at its start.
  test('reaches the record at the next start when the app ended too early, and a name from the dashboard stays', async () => {
    // Arrange
    const { file, service } = await createWorkspace('Pay teh rent\nCall Ada')
    await service.execute(completionCommand(await file.read()))
    const state = await service.execute(
      completionCommand(await file.read(), completionB, 1),
    )
    await saveRows(service, state, ([rent, call]) => [
      { ...rent!, id: randomUUID(), text: '- [x] Pay the rent' },
      call!,
    ])
    await file.update((current) => {
      const changed = structuredClone(current)
      changed.completions[completionB]!.title = 'Call Ada about lunch'
      return changed
    })

    // Act
    await service.correctLeftLines()

    // Assert
    const { completions } = await file.read()
    expect(completions[completionA]?.title).toBe('Pay the rent')
    expect(completions[completionB]?.title).toBe('Call Ada about lunch')
  })
})
