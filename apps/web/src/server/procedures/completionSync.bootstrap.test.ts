// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { call } from '@orpc/server'
import { eq } from 'drizzle-orm'
import { afterEach, expect, test, vi } from 'vitest'

import { db } from '@/db'
import { categoryTable, userTable } from '@/db/schema'
import { authMiddleware } from '@/server/middleware/auth'

import type * as CategoryModule from './category'
import { createCategory, deleteCategory } from './category'
import { restoreCategory } from './categoryRestore'
import { syncBootstrap } from './completionSync'
import { describeIfDb } from './describeIfDb'

vi.setConfig({ testTimeout: 30_000 })

/** Runs in the middle of the answer to a Mac. */
const { afterList } = vi.hoisted(() => ({
  afterList: { current: async (): Promise<unknown> => undefined },
}))
vi.mock('./category', async (importOriginal) => {
  const original = await importOriginal<typeof CategoryModule>()
  return {
    ...original,
    listCategories: authMiddleware.handler(async ({ context }) => {
      const answer = await call(original.listCategories, undefined, { context })
      await afterList.current()
      return answer
    }),
  }
})

const owners: string[] = []
afterEach(async () => {
  afterList.current = async () => undefined
  for (const clerkId of owners.splice(0)) {
    const [user] = await db
      .select()
      .from(userTable)
      .where(eq(userTable.clerkId, clerkId))
    if (!user) continue
    await db.delete(categoryTable).where(eq(categoryTable.userId, user.id))
    await db.delete(userTable).where(eq(userTable.id, user.id))
  }
})

/** Makes an account with Work and Reading. */
async function createAccount() {
  const clerkId = `test_bootstrap_${randomUUID()}`
  owners.push(clerkId)
  const options = {
    context: { headers: new Headers({ Authorization: `Bearer ${clerkId}` }) },
  }
  await call(syncBootstrap, undefined, options)
  const work = await call(createCategory, { name: 'Work' }, options)
  const reading = await call(createCategory, { name: 'Reading' }, options)
  return { options, work, reading }
}

/** Says in which of the two lists a category is; it has to be in exactly one. */
const findWork = (
  answer: Awaited<ReturnType<typeof readBootstrap>>,
  workId: number,
): string[] => [
  ...(answer.categories.some(({ id }) => id === workId) ? ['there'] : []),
  ...(answer.deletions.some(({ sourceId }) => sourceId === workId)
    ? ['deleted']
    : []),
]

/** Asks like a Mac. */
const readBootstrap = async (
  options: Awaited<ReturnType<typeof createAccount>>['options'],
) => call(syncBootstrap, undefined, options)

// Value: protects=a Mac always learns where the lines of a category are; fails_when=a category is in neither list, and the Mac puts its lines into General; no_claim=what the Mac does with the answer, which categoryMerge.test.ts has.
describeIfDb('the answer to a Mac while the categories change', () => {
  test('a deletion that is undone right now still has its destination, or the category is there', async () => {
    // Arrange: Undo comes in the middle of the answer.
    const { options, work, reading } = await createAccount()
    const { deleted } = await call(
      deleteCategory,
      { id: work.id, targetCategoryId: reading.id },
      options,
    )
    afterList.current = async () => call(restoreCategory, deleted, options)

    // Act
    const answer = await readBootstrap(options)

    // Assert
    expect(findWork(answer, work.id)).toEqual(['there'])
  })

  test('a category that is deleted right now is there, or has its destination', async () => {
    // Arrange
    const { options, work, reading } = await createAccount()
    afterList.current = async () =>
      call(
        deleteCategory,
        { id: work.id, targetCategoryId: reading.id },
        options,
      )

    // Act
    const answer = await readBootstrap(options)

    // Assert
    expect(findWork(answer, work.id)).toEqual(['deleted'])
  })
})
