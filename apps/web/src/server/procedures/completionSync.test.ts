// @vitest-environment node
import { randomUUID } from 'node:crypto'

import type { CompletionSyncOperation } from '@corelive/desktop-contract/offline-workspace'
import { call } from '@orpc/server'
import { and, eq } from 'drizzle-orm'
import { afterEach, expect, test, vi } from 'vitest'

import { db } from '@/db'
import {
  categoryTable,
  completedTable,
  syncReceiptTable,
  completionSyncStateTable,
  userTable,
} from '@/db/schema'

import { createCategory, deleteCategory } from './category'
import { restoreCategory } from './categoryRestore'
import {
  syncApply,
  syncBootstrap,
  syncCheckpoint,
  syncReceipts,
} from './completionSync'
import { describeIfDb } from './describeIfDb'

vi.setConfig({ testTimeout: 30000 })
const owners: string[] = []
const recordedAt = Date.parse('2026-09-01T15:30:00.000Z')

/** Creates a synthetic authenticated account through the same bootstrap procedure as desktop.
 * @example const account = await createAccount()
 */
async function createAccount() {
  const clerkId = `test_offline_${randomUUID()}`
  owners.push(clerkId)
  const context = {
    context: { headers: new Headers({ Authorization: `Bearer ${clerkId}` }) },
  }
  const bootstrap = await call(syncBootstrap, undefined, context)
  const [user] = await db
    .select()
    .from(userTable)
    .where(eq(userTable.clerkId, clerkId))
  if (!user) throw new Error('Missing synthetic account')
  return {
    context,
    userId: user.id,
    categoryId: bootstrap.categories[0]!.id,
    clerkId,
  }
}

/** Creates independent completion/operation UUIDs even when the title is identical.
 * @example const operation = createOperation(account.categoryId)
 */
function createOperation(categoryId: number): CompletionSyncOperation {
  return {
    operationId: randomUUID(),
    completionId: randomUUID(),
    deviceId: randomUUID(),
    revision: 1,
    expectedRemoteRevision: 0,
    kind: 'create',
    categoryId,
    title: 'Repeated work',
    completedAt: recordedAt,
    originalCompletedAt: recordedAt,
    timezone: 'Asia/Tokyo',
  }
}

afterEach(async () => {
  for (const clerkId of owners.splice(0)) {
    const [user] = await db
      .select()
      .from(userTable)
      .where(eq(userTable.clerkId, clerkId))
    if (!user) continue
    // The new evidence tables cascade from User; visible records/categories retain their existing restrictions.
    await db.delete(completedTable).where(eq(completedTable.userId, user.id))
    await db.delete(categoryTable).where(eq(categoryTable.userId, user.id))
    await db.delete(userTable).where(eq(userTable.id, user.id))
  }
})

describeIfDb('offline completion synchronization', () => {
  test('lost replies and concurrent replay create one record while equal titles stay distinct', async () => {
    // Arrange
    const account = await createAccount()
    const operation = createOperation(account.categoryId)
    const equalTitle = createOperation(account.categoryId)

    // Act
    const [first, replay] = await Promise.all([
      call(syncApply, { operations: [operation] }, account.context),
      call(syncApply, { operations: [operation] }, account.context),
    ])
    await call(syncApply, { operations: [equalTitle] }, account.context)
    const records = await db
      .select()
      .from(completedTable)
      .where(eq(completedTable.userId, account.userId))
    const lookup = await call(
      syncReceipts,
      { operationIds: [operation.operationId] },
      account.context,
    )

    // Assert
    expect(first).toEqual(replay)
    expect(lookup).toEqual(first)
    expect(records).toHaveLength(2)
    expect(records.map((row) => row.title)).toEqual([
      'Repeated work',
      'Repeated work',
    ])
    expect(records.map((row) => row.completedAt?.toISOString())).toEqual([
      '2026-09-01T15:30:00.000Z',
      '2026-09-01T15:30:00.000Z',
    ])
  })

  test('cancel before create leaves a terminal tombstone that late creates cannot resurrect', async () => {
    // Arrange
    const account = await createAccount()
    const create = createOperation(account.categoryId)
    const cancel = {
      ...create,
      operationId: randomUUID(),
      revision: 2,
      kind: 'cancel' as const,
    }

    // Act
    await call(
      syncApply,
      { operations: [cancel, create, create] },
      account.context,
    )
    const records = await db
      .select()
      .from(completedTable)
      .where(eq(completedTable.userId, account.userId))
    const [state] = await db
      .select()
      .from(completionSyncStateTable)
      .where(eq(completionSyncStateTable.userId, account.userId))

    // Assert
    expect(records).toEqual([])
    expect(state).toMatchObject({
      completionId: create.completionId,
      cancelled: true,
      revision: 2,
      completedId: null,
    })
  })

  test('eligible local Undo can arrive long after the legacy server delete window', async () => {
    // Arrange
    const account = await createAccount()
    const create = createOperation(account.categoryId)
    await call(syncApply, { operations: [create] }, account.context)
    await db
      .update(completedTable)
      .set({ createdAt: new Date('2026-01-01T00:00:00Z') })
      .where(eq(completedTable.userId, account.userId))

    // Act
    const result = await call(
      syncApply,
      {
        operations: [
          {
            ...create,
            operationId: randomUUID(),
            revision: 2,
            expectedRemoteRevision: 1,
            kind: 'cancel',
          },
        ],
      },
      account.context,
    )

    // Assert
    expect(result.receipts[0]).toMatchObject({
      status: 'applied',
      projection: { cancelled: true },
    })
    expect(
      await db
        .select()
        .from(completedTable)
        .where(eq(completedTable.userId, account.userId)),
    ).toEqual([])
  })

  test('one invalid timestamp does not stop unrelated completion delivery', async () => {
    // Arrange
    const account = await createAccount()
    const valid = createOperation(account.categoryId)
    const invalid = {
      ...createOperation(account.categoryId),
      completedAt: Date.now() + 3600000,
    }

    // Act
    const result = await call(
      syncApply,
      { operations: [invalid, valid] },
      account.context,
    )

    // Assert
    expect(
      result.receipts.map((receipt) => [receipt.status, receipt.reason]),
    ).toEqual([
      ['rejected', 'invalid-time'],
      ['applied', undefined],
    ])
    expect(
      await db
        .select()
        .from(completedTable)
        .where(eq(completedTable.userId, account.userId)),
    ).toHaveLength(1)
  })

  test('correcting a rejected future time preserves one identity and its original timestamp', async () => {
    // Arrange
    const account = await createAccount()
    const future = Date.now() + 3600000
    const invalid = {
      ...createOperation(account.categoryId),
      completedAt: future,
      originalCompletedAt: future,
    }
    await call(syncApply, { operations: [invalid] }, account.context)

    // Act
    const correction = {
      ...invalid,
      operationId: randomUUID(),
      revision: 2,
      completedAt: recordedAt,
    }
    await call(syncApply, { operations: [correction] }, account.context)
    const [state] = await db
      .select()
      .from(completionSyncStateTable)
      .where(eq(completionSyncStateTable.userId, account.userId))

    // Assert
    expect(state?.completionId).toBe(invalid.completionId)
    expect(state?.completedAt.toISOString()).toBe('2026-09-01T15:30:00.000Z')
    expect(state?.originalCompletedAt.getTime()).toBe(future)
    expect(
      await db
        .select()
        .from(completedTable)
        .where(eq(completedTable.userId, account.userId)),
    ).toHaveLength(1)
  })

  test('receipt identity reuse with different bytes is rejected without changing the first result', async () => {
    // Arrange
    const account = await createAccount()
    const original = createOperation(account.categoryId)
    const first = await call(
      syncApply,
      { operations: [original] },
      account.context,
    )

    // Act
    const changed = await call(
      syncApply,
      { operations: [{ ...original, title: 'Other text' }] },
      account.context,
    )
    const lookup = await call(
      syncReceipts,
      { operationIds: [original.operationId] },
      account.context,
    )

    // Assert
    expect(changed.receipts[0]).toMatchObject({
      status: 'rejected',
      reason: 'conflict',
    })
    expect(lookup).toEqual(first)
    expect(
      (
        await db
          .select()
          .from(completedTable)
          .where(eq(completedTable.userId, account.userId))
      )[0]?.title,
    ).toBe('Repeated work')
  })

  test('account ownership isolates category writes, cancellations and receipt reads', async () => {
    // Arrange
    const first = await createAccount()
    const other = await createAccount()
    const operation = createOperation(first.categoryId)
    await call(syncApply, { operations: [operation] }, first.context)

    // Act
    const foreign = await call(
      syncApply,
      { operations: [operation] },
      other.context,
    )
    await call(
      syncApply,
      {
        operations: [
          {
            ...operation,
            operationId: randomUUID(),
            kind: 'cancel',
            revision: 2,
          },
        ],
      },
      other.context,
    )
    const lookup = await call(
      syncReceipts,
      { operationIds: [operation.operationId] },
      other.context,
    )

    // Assert
    expect(foreign.receipts[0]).toMatchObject({
      status: 'rejected',
      reason: 'category-removed',
    })
    expect(lookup.receipts[0]?.status).toBe('rejected')
    expect(
      await db
        .select()
        .from(completedTable)
        .where(eq(completedTable.userId, first.userId)),
    ).toHaveLength(1)
  })

  // Regression: a Mac that deleted a category
  // relocated its records to the same destination the server's delete chose, and every one conflicted.
  test('a stale move to where a category delete already put the record is accepted instead of conflicting', async () => {
    // Arrange
    const account = await createAccount()
    const category = await call(
      createCategory,
      { name: 'Temporary' },
      account.context,
    )
    const operation = createOperation(category.id)
    await call(syncApply, { operations: [operation] }, account.context)
    await call(
      deleteCategory,
      { id: category.id, targetCategoryId: account.categoryId },
      account.context,
    )

    // Act
    const result = await call(
      syncApply,
      {
        operations: [
          {
            ...operation,
            operationId: randomUUID(),
            kind: 'relocate',
            revision: 2,
            expectedRemoteRevision: 1,
            categoryId: account.categoryId,
          },
        ],
      },
      account.context,
    )

    // Assert
    expect(result.receipts[0]).toMatchObject({
      status: 'applied',
      projection: { revision: 2, categoryId: account.categoryId },
    })
  })

  // Regression: accepting a stale move behind
  // a newer dashboard revision handed back a projection that hid an Undo made while the move was sent.
  test('a stale move that matches the dashboard but is behind a newer dashboard edit still requires a decision', async () => {
    // Arrange
    const account = await createAccount()
    const category = await call(
      createCategory,
      { name: 'Temporary' },
      account.context,
    )
    const operation = createOperation(category.id)
    await call(syncApply, { operations: [operation] }, account.context)
    await call(
      deleteCategory,
      { id: category.id, targetCategoryId: account.categoryId },
      account.context,
    )
    await call(
      syncApply,
      {
        operations: [
          {
            ...operation,
            operationId: randomUUID(),
            kind: 'correctTime',
            revision: 3,
            expectedRemoteRevision: 2,
            categoryId: account.categoryId,
          },
        ],
      },
      account.context,
    )

    // Act
    const result = await call(
      syncApply,
      {
        operations: [
          {
            ...operation,
            operationId: randomUUID(),
            kind: 'relocate',
            revision: 2,
            expectedRemoteRevision: 1,
            categoryId: account.categoryId,
          },
        ],
      },
      account.context,
    )

    // Assert
    expect(result.receipts[0]).toMatchObject({
      status: 'rejected',
      reason: 'conflict',
      projection: { revision: 3, categoryId: account.categoryId },
    })
  })

  test('deleting a category advances the remote revision so a stale move elsewhere still requires a decision', async () => {
    // Arrange
    const account = await createAccount()
    const category = await call(
      createCategory,
      { name: 'Temporary' },
      account.context,
    )
    const elsewhere = await call(
      createCategory,
      { name: 'Elsewhere' },
      account.context,
    )
    const operation = createOperation(category.id)
    await call(syncApply, { operations: [operation] }, account.context)
    await call(
      deleteCategory,
      { id: category.id, targetCategoryId: account.categoryId },
      account.context,
    )

    // Act
    const result = await call(
      syncApply,
      {
        operations: [
          {
            ...operation,
            operationId: randomUUID(),
            kind: 'relocate',
            revision: 2,
            expectedRemoteRevision: 1,
            categoryId: elsewhere.id,
          },
        ],
      },
      account.context,
    )

    // Assert
    expect(result.receipts[0]).toMatchObject({
      status: 'rejected',
      reason: 'conflict',
      projection: { revision: 2, categoryId: account.categoryId },
    })
  })

  test.for<[string, { categoryId?: 'elsewhere'; completedAt?: number }]>([
    ['moved', { categoryId: 'elsewhere' }],
    ['corrected', { completedAt: recordedAt - 3_600_000 }],
  ])(
    'a late Undo keeps a line that another Mac has %s meanwhile, and asks (#364)',
    async ([, change]) => {
      // Arrange
      const account = await createAccount()
      const elsewhere = await call(
        createCategory,
        { name: 'Elsewhere' },
        account.context,
      )
      const create = createOperation(account.categoryId)
      const edit: CompletionSyncOperation = {
        ...create,
        operationId: randomUUID(),
        revision: 2,
        expectedRemoteRevision: 1,
        kind: change.categoryId ? 'relocate' : 'correctTime',
        categoryId: change.categoryId ? elsewhere.id : create.categoryId,
        completedAt: change.completedAt ?? create.completedAt,
      }
      await call(syncApply, { operations: [create, edit] }, account.context)

      // Act
      const { receipts } = await call(
        syncApply,
        {
          operations: [
            {
              ...create,
              operationId: randomUUID(),
              kind: 'cancel',
              revision: 2,
              expectedRemoteRevision: 1,
            },
          ],
        },
        account.context,
      )

      // Assert
      expect(receipts).toMatchObject([
        {
          status: 'rejected',
          reason: 'conflict',
          projection: {
            cancelled: false,
            revision: 2,
            categoryId: edit.categoryId,
            completedAt: edit.completedAt,
          },
        },
      ])
      expect(
        await db
          .select({ title: completedTable.title })
          .from(completedTable)
          .where(eq(completedTable.userId, account.userId)),
      ).toEqual([{ title: 'Repeated work' }])
    },
  )

  test('a late Undo takes the line back when only the deletion of its category has moved it, also twice (#364)', async () => {
    // Arrange: the line goes from one category to the next, and then to the first one.
    const account = await createAccount()
    const [first, second] = [
      await call(createCategory, { name: 'First' }, account.context),
      await call(createCategory, { name: 'Second' }, account.context),
    ]
    const create = createOperation(first.id)
    await call(syncApply, { operations: [create] }, account.context)
    for (const [id, targetCategoryId] of [
      [first.id, second.id],
      [second.id, account.categoryId],
    ] as const)
      await call(deleteCategory, { id, targetCategoryId }, account.context)

    // Act
    const { receipts } = await call(
      syncApply,
      {
        operations: [
          {
            ...create,
            operationId: randomUUID(),
            kind: 'cancel',
            revision: 2,
            expectedRemoteRevision: 1,
          },
        ],
      },
      account.context,
    )

    // Assert
    expect(receipts).toMatchObject([
      { status: 'applied', projection: { cancelled: true } },
    ])
  })

  test('an Undo takes the line back when this Mac has deleted its category and moved it, and nobody else did anything (#364)', async () => {
    // Arrange: the deletion has moved the line on the website too, and that is newer than what the Mac knows.
    const account = await createAccount()
    const [work, books] = [
      await call(createCategory, { name: 'Work' }, account.context),
      await call(createCategory, { name: 'Books' }, account.context),
    ]
    const create = createOperation(work.id)
    await call(syncApply, { operations: [create] }, account.context)
    await call(
      deleteCategory,
      { id: work.id, targetCategoryId: books.id },
      account.context,
    )

    // Act: the line went to General here, and was undone.
    const { receipts } = await call(
      syncApply,
      {
        operations: [
          {
            ...create,
            operationId: randomUUID(),
            kind: 'cancel',
            revision: 4,
            expectedRemoteRevision: 1,
            categoryId: account.categoryId,
          },
        ],
      },
      account.context,
    )

    // Assert
    expect(receipts).toMatchObject([
      { status: 'applied', projection: { cancelled: true } },
    ])
  })

  test('an Undo takes the line back when its category was deleted and brought back (#364)', async () => {
    // Arrange
    const account = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, account.context)
    const create = createOperation(work.id)
    await call(syncApply, { operations: [create] }, account.context)
    const { deleted } = await call(
      deleteCategory,
      { id: work.id, targetCategoryId: account.categoryId },
      account.context,
    )
    await call(restoreCategory, deleted, account.context)

    // Act
    const { receipts } = await call(
      syncApply,
      {
        operations: [
          {
            ...create,
            operationId: randomUUID(),
            kind: 'cancel',
            revision: 2,
            expectedRemoteRevision: 1,
          },
        ],
      },
      account.context,
    )

    // Assert
    expect(receipts).toMatchObject([
      { status: 'applied', projection: { cancelled: true } },
    ])
  })

  test('a late Undo asks also when the line was moved by hand to where the deletion of its category leads (#364)', async () => {
    // Arrange: another Mac moves the line from Work to Books. Then Work is deleted into Books.
    const account = await createAccount()
    const [work, books] = [
      await call(createCategory, { name: 'Work' }, account.context),
      await call(createCategory, { name: 'Books' }, account.context),
    ]
    const create = createOperation(work.id)
    await call(
      syncApply,
      {
        operations: [
          create,
          {
            ...create,
            operationId: randomUUID(),
            kind: 'relocate',
            revision: 2,
            expectedRemoteRevision: 1,
            categoryId: books.id,
          },
        ],
      },
      account.context,
    )
    await call(
      deleteCategory,
      { id: work.id, targetCategoryId: books.id },
      account.context,
    )

    // Act
    const { receipts } = await call(
      syncApply,
      {
        operations: [
          {
            ...create,
            operationId: randomUUID(),
            kind: 'cancel',
            revision: 2,
            expectedRemoteRevision: 1,
          },
        ],
      },
      account.context,
    )

    // Assert
    expect(receipts).toMatchObject([{ status: 'rejected', reason: 'conflict' }])
  })

  test('an Undo takes the line back when the answer to its finish got lost (#364)', async () => {
    // Arrange: the Mac does not know that the website has the line.
    const account = await createAccount()
    const create = createOperation(account.categoryId)
    await call(syncApply, { operations: [create] }, account.context)

    // Act
    const { receipts } = await call(
      syncApply,
      {
        operations: [
          {
            ...create,
            operationId: randomUUID(),
            kind: 'cancel',
            revision: 2,
            expectedRemoteRevision: 0,
          },
        ],
      },
      account.context,
    )

    // Assert
    expect(receipts).toMatchObject([
      { status: 'applied', projection: { cancelled: true } },
    ])
  })

  test('an Undo takes the line back when this Mac has moved it, before it knew that the finish had arrived (#364)', async () => {
    // Arrange
    const account = await createAccount()
    const elsewhere = await call(
      createCategory,
      { name: 'Elsewhere' },
      account.context,
    )
    const create = createOperation(account.categoryId)

    // Act: the finish goes up again with the Undo.
    const { receipts } = await call(
      syncApply,
      {
        operations: [
          create,
          {
            ...create,
            operationId: randomUUID(),
            kind: 'cancel',
            revision: 3,
            expectedRemoteRevision: 0,
            categoryId: elsewhere.id,
          },
        ],
      },
      account.context,
    )

    // Assert
    expect(receipts).toMatchObject([
      { status: 'applied' },
      { status: 'applied', projection: { cancelled: true } },
    ])
  })

  test('an Undo takes the line back after moves that only this Mac has made, when one of them goes up again with it (#364)', async () => {
    // Arrange: the move to Home broke off. Then the line went to Garden, and was undone.
    const account = await createAccount()
    const [home, garden] = [
      await call(createCategory, { name: 'Home' }, account.context),
      await call(createCategory, { name: 'Garden' }, account.context),
    ]
    const create = createOperation(account.categoryId)
    await call(syncApply, { operations: [create] }, account.context)
    const later = { ...create, expectedRemoteRevision: 1 }

    // Act
    const { receipts } = await call(
      syncApply,
      {
        operations: [
          {
            ...later,
            operationId: randomUUID(),
            kind: 'relocate',
            revision: 2,
            categoryId: home.id,
          },
          {
            ...later,
            operationId: randomUUID(),
            kind: 'cancel',
            revision: 4,
            categoryId: garden.id,
          },
        ],
      },
      account.context,
    )

    // Assert
    expect(receipts).toMatchObject([
      { status: 'applied', projection: { revision: 2 } },
      { status: 'applied', projection: { cancelled: true } },
    ])
  })

  test('a sync identity cannot adopt or cancel a legacy imported completion', async () => {
    // Arrange
    const account = await createAccount()
    const operation = createOperation(account.categoryId)
    await db.insert(completedTable).values({
      userId: account.userId,
      categoryId: account.categoryId,
      title: 'Legacy keep',
      completedAt: new Date(recordedAt),
      localCompletionId: operation.completionId,
    })

    // Act
    const result = await call(
      syncApply,
      {
        operations: [
          operation,
          {
            ...operation,
            operationId: randomUUID(),
            revision: 2,
            kind: 'cancel',
          },
        ],
      },
      account.context,
    )

    // Assert
    expect(result.receipts[0]).toMatchObject({
      status: 'rejected',
      reason: 'conflict',
    })
    expect(
      (
        await db
          .select()
          .from(completedTable)
          .where(eq(completedTable.userId, account.userId))
      )[0]?.title,
    ).toBe('Legacy keep')
  })

  test('checkpoint covers the same local day and requested contribution identities without duplicate count', async () => {
    // Arrange
    const account = await createAccount()
    const operation = createOperation(account.categoryId)
    const absent = randomUUID()
    await call(syncApply, { operations: [operation] }, account.context)

    // Act
    const checkpoint = await call(
      syncCheckpoint,
      {
        day: '2026-09-02',
        timezone: 'Asia/Tokyo',
        completionIds: [operation.completionId, absent],
      },
      account.context,
    )
    const utc = await call(
      syncCheckpoint,
      { day: '2026-09-02', timezone: 'UTC', completionIds: [] },
      account.context,
    )

    // Assert
    expect(checkpoint.total).toBe(1)
    expect(checkpoint.identities[operation.completionId]).toMatchObject({
      cancelled: false,
      completedAt: recordedAt,
      revision: 1,
    })
    expect(checkpoint.identities[absent]).toBeNull()
    expect(utc.total).toBe(0)
    expect(utc.identities).toEqual({})
  })

  test('deleting an account cleans up its durable receipts and tombstones', async () => {
    // Arrange
    const account = await createAccount()
    const operation = createOperation(account.categoryId)
    await call(
      syncApply,
      { operations: [{ ...operation, kind: 'cancel' }] },
      account.context,
    )

    // Act
    await db
      .delete(categoryTable)
      .where(eq(categoryTable.userId, account.userId))
    await db.delete(userTable).where(eq(userTable.id, account.userId))

    // Assert
    expect(
      await db
        .select()
        .from(completionSyncStateTable)
        .where(eq(completionSyncStateTable.userId, account.userId)),
    ).toEqual([])
    expect(
      await db
        .select()
        .from(syncReceiptTable)
        .where(
          and(
            eq(syncReceiptTable.userId, account.userId),
            eq(syncReceiptTable.operationId, operation.operationId),
          ),
        ),
    ).toEqual([])
  })
})
