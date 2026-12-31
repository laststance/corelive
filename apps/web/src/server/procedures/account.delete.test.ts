// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { ClerkAPIResponseError } from '@clerk/nextjs/errors'
import type { SyncOutcome } from '@corelive/desktop-contract/category-sync'
import { call } from '@orpc/server'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { db } from '@/db'
import {
  categoryDeletionTable,
  categoryTable,
  completedTable,
  completionSyncStateTable,
  dashboardAppearanceTable,
  deletedAccountTable,
  nodeAssignmentTable,
  nodeEdgeTable,
  skillNodeTable,
  skillTreeTable,
  syncReceiptTable,
  todoTable,
  userTable,
} from '@/db/schema'
import { deleteAccountData } from '@/server/deletedAccount/deleteAccountData'

import { deleteAccount, wasDeleted, whoami } from './account'
import { describeIfDb } from './describeIfDb'

const { deleteUser, getUser } = vi.hoisted(() => ({
  deleteUser: vi.fn(),
  getUser: vi.fn(),
}))
vi.mock('@clerk/nextjs/server', () => ({
  clerkClient: async () => ({ users: { deleteUser, getUser } }),
}))

const clerkIds: string[] = []

/** Signs in as an account that no other test uses, and cleans it up afterwards. */
function signInAsNewAccount() {
  const clerkId = `test_delete_${randomUUID()}`
  clerkIds.push(clerkId)
  return {
    clerkId,
    context: {
      context: { headers: new Headers({ Authorization: `Bearer ${clerkId}` }) },
    },
  }
}

/** Fills every table that can hold something of an account, nested categories and skills included. */
async function useAccount(clerkId: string): Promise<number> {
  const one = <Row>(rows: Row[]): Row => rows[0]!
  const now = new Date('2026-12-31T08:00:00Z')
  const { id: userId } = one(
    await db.insert(userTable).values({ clerkId, name: 'Ada' }).returning(),
  )
  const { id: categoryId } = one(
    await db.insert(categoryTable).values({ name: 'Work', userId }).returning(),
  )
  const { id: subcategoryId } = one(
    await db
      .insert(categoryTable)
      .values({ name: 'Website', userId, parentId: categoryId })
      .returning(),
  )
  const { id: todoId } = one(
    await db
      .insert(todoTable)
      .values({ text: 'Fix the lamp', userId, categoryId: subcategoryId })
      .returning(),
  )
  const { id: completedId } = one(
    await db
      .insert(completedTable)
      .values({
        title: 'Send the invoice',
        userId,
        categoryId: subcategoryId,
        completedAt: now,
        localCompletionId: 'line-1',
      })
      .returning(),
  )
  await db.insert(completionSyncStateTable).values({
    userId,
    completionId: 'line-1',
    revision: 1,
    completedId,
    categoryId: subcategoryId,
    title: 'Send the invoice',
    completedAt: now,
    originalCompletedAt: now,
    timezone: 'Asia/Tokyo',
    deviceId: 'mac-1',
  })
  await db.insert(syncReceiptTable).values({
    userId,
    operationId: 'operation-1',
    payloadDigest: 'digest',
    outcome: {
      operationId: 'operation-1',
      status: 'applied',
    } as unknown as SyncOutcome,
  })
  await db.insert(dashboardAppearanceTable).values({ userId, theme: 'dark' })
  await db.insert(categoryDeletionTable).values({
    userId,
    sourceId: categoryId + 1_000_000,
    destinationId: categoryId,
  })
  const { id: skillTreeId } = one(
    await db
      .insert(skillTreeTable)
      .values({ userId, name: 'My skills' })
      .returning(),
  )
  const nodes = await db
    .insert(skillNodeTable)
    .values([
      { skillTreeId, name: 'Repair', x: 0, y: 0 },
      { skillTreeId, name: 'Write', x: 1, y: 0 },
    ])
    .returning()
  await db.insert(nodeEdgeTable).values({
    skillTreeId,
    fromNodeId: nodes[0]!.id,
    toNodeId: nodes[1]!.id,
  })
  await db
    .insert(nodeAssignmentTable)
    .values({ nodeId: nodes[0]!.id, todoId, todoText: 'Fix the lamp' })
  return userId
}

/** Counts what is left of an account in every table that names its owner, whichever tables exist. */
async function countRows(userId: number): Promise<Record<string, number>> {
  const { rows } = await db.execute<{ table_name: string }>(
    sql`SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'userId' ORDER BY table_name`,
  )
  const counts: Record<string, number> = {}
  for (const { table_name: name } of rows) {
    const { rows: found } = await db.execute<{ count: string }>(
      sql`SELECT count(*) AS count FROM ${sql.identifier(name)} WHERE "userId" = ${userId}`,
    )
    counts[name] = Number(found[0]?.count)
  }
  return counts
}

beforeEach(() => {
  deleteUser.mockResolvedValue({})
})

afterEach(async () => {
  deleteUser.mockReset()
  getUser.mockReset()
  for (const clerkId of clerkIds.splice(0)) {
    await deleteAccountData(clerkId)
    await db
      .delete(deletedAccountTable)
      .where(eq(deletedAccountTable.clerkId, clerkId))
  }
})

describeIfDb('account.delete', () => {
  test('one confirmation removes the account from every table and leaves the other accounts alone', async () => {
    // Arrange
    const ada = signInAsNewAccount()
    const grace = signInAsNewAccount()
    const adaId = await useAccount(ada.clerkId)
    const graceId = await useAccount(grace.clerkId)
    const graceBefore = await countRows(graceId)
    expect(Object.values(await countRows(adaId)).every(Boolean)).toBe(true)

    // Act
    const result = await call(
      deleteAccount,
      { confirmation: 'delete', expectedAccountId: ada.clerkId },
      ada.context,
    )

    // Assert
    expect(result).toEqual({ isSignInDeleted: true })
    expect(await countRows(adaId)).toEqual({
      Category: 0,
      CategoryDeletion: 0,
      Completed: 0,
      CompletionSyncReceipt: 0,
      CompletionSyncState: 0,
      DashboardAppearance: 0,
      SkillTree: 0,
      Todo: 0,
    })
    expect(
      await db.select().from(userTable).where(eq(userTable.id, adaId)),
    ).toEqual([])
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith(ada.clerkId)
    expect(await countRows(graceId)).toEqual(graceBefore)
  })

  test('a Mac that is still signed in cannot bring the account back', async () => {
    // Arrange
    const ada = signInAsNewAccount()
    await useAccount(ada.clerkId)
    await call(
      deleteAccount,
      { confirmation: 'delete', expectedAccountId: ada.clerkId },
      ada.context,
    )

    // Act
    const nextRequest = call(whoami, undefined, ada.context)

    // Assert
    await expect(nextRequest).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      data: { isAccountDeleted: true },
    })
    expect(
      await db
        .select()
        .from(userTable)
        .where(eq(userTable.clerkId, ada.clerkId)),
    ).toEqual([])
  })

  test('when Clerk fails, the person learns it and a second press finishes the deletion', async () => {
    // Arrange
    const ada = signInAsNewAccount()
    const adaId = await useAccount(ada.clerkId)
    deleteUser.mockRejectedValueOnce(new Error('Clerk unavailable'))

    // Act
    const first = await call(
      deleteAccount,
      { confirmation: 'delete', expectedAccountId: ada.clerkId },
      ada.context,
    )
    const second = await call(
      deleteAccount,
      { confirmation: 'delete', expectedAccountId: ada.clerkId },
      ada.context,
    )

    // Assert
    expect(first).toEqual({ isSignInDeleted: false })
    expect((await countRows(adaId)).Completed).toBe(0)
    expect(second).toEqual({ isSignInDeleted: true })
  })

  test('a deletion that stopped half-way is finished by the next request with the same sign-in', async () => {
    // Arrange: the data is gone, and the server stopped before it reached Clerk
    const ada = signInAsNewAccount()
    await useAccount(ada.clerkId)
    await deleteAccountData(ada.clerkId)

    // Act
    const nextRequest = call(whoami, undefined, ada.context)

    // Assert
    await expect(nextRequest).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith(ada.clerkId)
  })

  test('a sign-in that Clerk has deleted already counts as deleted', async () => {
    // Arrange
    const ada = signInAsNewAccount()
    deleteUser.mockRejectedValue(
      new ClerkAPIResponseError('Not Found', { data: [], status: 404 }),
    )

    // Act
    const result = await call(
      deleteAccount,
      { confirmation: 'delete', expectedAccountId: ada.clerkId },
      ada.context,
    )

    // Assert
    expect(result).toEqual({ isSignInDeleted: true })
  })

  test.each([
    ['another word', { confirmation: 'Delete' }],
    ['nothing', {}],
  ])('%s instead of the confirmation deletes nothing', async (_name, input) => {
    // Arrange
    const ada = signInAsNewAccount()
    const adaId = await useAccount(ada.clerkId)
    const before = await countRows(adaId)

    // Act
    const attempt = call(
      deleteAccount,
      { expectedAccountId: ada.clerkId, ...input } as never,
      ada.context,
    )

    // Assert
    await expect(attempt).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(await countRows(adaId)).toEqual(before)
    expect(deleteUser).not.toHaveBeenCalled()
  })

  test('an account that signed in after the question was asked is not deleted', async () => {
    // Arrange: Ada confirmed in one tab, and Grace signed in from another tab of the browser
    const ada = signInAsNewAccount()
    const grace = signInAsNewAccount()
    const graceId = await useAccount(grace.clerkId)
    const before = await countRows(graceId)

    // Act
    const attempt = call(
      deleteAccount,
      { confirmation: 'delete', expectedAccountId: ada.clerkId },
      grace.context,
    )

    // Assert
    await expect(attempt).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(await countRows(graceId)).toEqual(before)
    expect(deleteUser).not.toHaveBeenCalled()
  })

  test('a request without a sign-in deletes nothing', async () => {
    // Arrange / Act
    const attempt = call(
      deleteAccount,
      { confirmation: 'delete', expectedAccountId: 'user_ada' },
      { context: { headers: new Headers() } },
    )

    // Assert
    await expect(attempt).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    expect(deleteUser).not.toHaveBeenCalled()
  })

  test('a first request that runs at the same moment never leaves an account behind', async () => {
    // Arrange
    const accounts = Array.from({ length: 12 }, signInAsNewAccount)

    // Act
    await Promise.all(
      accounts.flatMap(({ context, clerkId }) => [
        call(whoami, undefined, context).catch(() => null),
        deleteAccountData(clerkId),
      ]),
    )

    // Assert
    for (const { clerkId } of accounts) {
      expect(
        await db.select().from(userTable).where(eq(userTable.clerkId, clerkId)),
      ).toEqual([])
    }
  })
})

describeIfDb('account.wasDeleted', () => {
  // Value: protects=a Mac that was off during the deletion, or whose sign-in is gone, learns the truth; fails_when=the answer needs a sign-in, is wrong, or creates an account; no_claim=how the Mac uses the answer.
  test('tells anybody who has the ID whether the account was deleted, without a sign-in', async () => {
    // Arrange
    const ada = signInAsNewAccount()
    const grace = signInAsNewAccount()
    const unknown = signInAsNewAccount()
    await useAccount(ada.clerkId)
    await useAccount(grace.clerkId)
    await call(
      deleteAccount,
      { confirmation: 'delete', expectedAccountId: ada.clerkId },
      ada.context,
    )
    const nobody = { context: { headers: new Headers() } }

    // Act
    const answers = [
      await call(wasDeleted, { accountId: ada.clerkId }, nobody),
      await call(wasDeleted, { accountId: grace.clerkId }, nobody),
      await call(wasDeleted, { accountId: unknown.clerkId }, nobody),
    ]

    // Assert
    expect(answers).toEqual([
      { isDeleted: true },
      { isDeleted: false },
      { isDeleted: false },
    ])
    expect(
      await db
        .select()
        .from(userTable)
        .where(eq(userTable.clerkId, unknown.clerkId)),
    ).toEqual([])
  })

  // Value: protects=the database from questions that no Mac asks; fails_when=an empty or endless ID reaches it; no_claim=none beyond protects.
  test.each([
    ['an empty ID', ''],
    ['an endless ID', 'u'.repeat(65)],
  ])('%s is refused', async (_name, accountId) => {
    // Act
    const attempt = call(
      wasDeleted,
      { accountId },
      { context: { headers: new Headers() } },
    )

    // Assert
    await expect(attempt).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })
})
