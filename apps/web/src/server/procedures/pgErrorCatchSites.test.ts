// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { call } from '@orpc/server'
import { count, eq } from 'drizzle-orm'
import { afterEach, expect, test, vi } from 'vitest'

import { db } from '@/db'
import {
  categoryTable,
  completedTable,
  todoTable,
  userTable,
} from '@/db/schema'
import { settleBehindHeldTransaction } from '@/test/heldTransaction'

import { DEFAULT_CATEGORY_SEED } from '../schemas/category'

import { createCategory, listCategories, updateCategory } from './category'
import { describeIfDb } from './describeIfDb'

/**
 * Real-database coverage for the places that turn a PostgreSQL constraint
 * violation into a friendly outcome. drizzle-orm wraps every driver error in
 * `DrizzleQueryError` (the SQLSTATE sits in `.cause`), so each catch site that
 * tests a code silently stops matching if the `.cause` walk in `isPgError`
 * breaks; the create races that use `ON CONFLICT DO NOTHING` instead are pinned
 * to the same outcomes. Every test triggers the REAL constraint and asserts the
 * outcome users see today.
 *
 * The races are made deterministic (not timing-dependent) by parking a second
 * transaction on the contested row, letting the procedure block behind it, then
 * committing so the procedure's statement fails (or does nothing) for real.
 */
vi.setConfig({ testTimeout: 30_000 })

/**
 * Builds the direct-call options every authenticated procedure needs.
 * @param clerkId - Clerk user id placed in the Bearer header.
 * @returns oRPC call options carrying the auth header.
 * @example
 * await call(listCategories, undefined, authContext('user_1'))
 */
function authContext(clerkId: string) {
  return {
    context: {
      headers: new Headers({ Authorization: `Bearer ${clerkId}` }),
    },
  }
}

// Every clerk id a test touches, so afterEach can delete the user and all
// FK-dependent rows in a safe order.
const createdClerkIds = new Set<string>()

/**
 * Reserves a unique Clerk id for one test and registers it for teardown.
 * @returns A clerk id no other test uses.
 * @example
 * const clerkId = freshClerkId() // => 'test_catch_3f2c…'
 */
function freshClerkId(): string {
  const clerkId = `test_catch_${randomUUID()}`
  createdClerkIds.add(clerkId)
  return clerkId
}

/**
 * Counts one user's categories.
 * @param userId - Owner whose categories to count.
 * @returns The number of category rows.
 * @example
 * await countCategories(1) // => 1
 */
async function countCategories(userId: number): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(categoryTable)
    .where(eq(categoryTable.userId, userId))
  return row?.value ?? 0
}

afterEach(async () => {
  for (const clerkId of createdClerkIds) {
    const [user] = await db
      .select()
      .from(userTable)
      .where(eq(userTable.clerkId, clerkId))
    if (!user) continue
    // FK-safe teardown: children before the user.
    await db.delete(completedTable).where(eq(completedTable.userId, user.id))
    await db.delete(todoTable).where(eq(todoTable.userId, user.id))
    await db.delete(categoryTable).where(eq(categoryTable.userId, user.id))
    await db.delete(userTable).where(eq(userTable.id, user.id))
  }
  createdClerkIds.clear()
})

describeIfDb('constraint-violation catch sites (real PostgreSQL)', () => {
  test('answers CONFLICT "already exists" when a category name is created twice', async () => {
    // Arrange
    const clerkId = freshClerkId()
    await call(
      createCategory,
      { name: 'Focus', color: 'blue' },
      authContext(clerkId),
    )

    // Act
    const duplicate = call(
      createCategory,
      { name: 'Focus', color: 'green' },
      authContext(clerkId),
    )

    // Assert
    await expect(duplicate).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'A main category named "Focus" already exists.',
    })
  })

  test('answers CONFLICT when a category is renamed onto a name the user already has', async () => {
    // Arrange
    const clerkId = freshClerkId()
    await call(
      createCategory,
      { name: 'Focus', color: 'blue' },
      authContext(clerkId),
    )
    const other = await call(
      createCategory,
      { name: 'Errands', color: 'green' },
      authContext(clerkId),
    )

    // Act
    const rename = call(
      updateCategory,
      { id: other.id, data: { name: 'Focus' } },
      authContext(clerkId),
    )

    // Assert
    await expect(rename).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'A main category named "Focus" already exists.',
    })
  })

  test('treats a default category committed by someone else mid-seed as success instead of failing the read', async () => {
    // Arrange — a user with zero categories, and a second transaction (the Clerk webhook's
    // role) that has inserted "General" but not committed yet.
    const clerkId = freshClerkId()
    const [user] = await db.insert(userTable).values({ clerkId }).returning()

    // Act — the read sees no categories, then the seed insert parks on the (name, userId) unique index.
    const settled = await settleBehindHeldTransaction({
      holdLocks: async (tx) => {
        await tx
          .insert(categoryTable)
          .values({ ...DEFAULT_CATEGORY_SEED, userId: user!.id })
      },
      startCall: async () =>
        call(listCategories, undefined, authContext(clerkId)),
    })

    // Assert — the unique violation is a no-op and the re-read returns the winner's row.
    expect(settled).not.toHaveProperty('error')
    expect(
      'value' in settled &&
        settled.value.categories.map((category) => category.name),
    ).toEqual(['General'])
    expect(await countCategories(user!.id)).toBe(1)
  })
})
