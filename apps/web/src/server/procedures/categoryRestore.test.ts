// @vitest-environment node
import { randomUUID } from 'node:crypto'

import type { CompletionSyncOperation } from '@corelive/desktop-contract/offline-workspace'
import { call } from '@orpc/server'
import { and, eq, isNotNull } from 'drizzle-orm'
import { afterEach, expect, test, vi } from 'vitest'

import { db } from '@/db'
import {
  categoryTable,
  completedTable,
  skillNodeTable,
  userTable,
} from '@/db/schema'

import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from './category'
import { restoreCategory } from './categoryRestore'
import { syncApply, syncBootstrap } from './completionSync'
import { describeIfDb } from './describeIfDb'
import { getMyTree } from './skillTree'

vi.setConfig({ testTimeout: 30_000 })
const owners: string[] = []
const finishedAt = Date.parse('2026-09-01T15:30:00.000Z')

/** Makes an account the way a Mac does, with its General category. */
async function createAccount() {
  const clerkId = `test_restore_${randomUUID()}`
  owners.push(clerkId)
  const options = {
    context: { headers: new Headers({ Authorization: `Bearer ${clerkId}` }) },
  }
  const { categories } = await call(syncBootstrap, undefined, options)
  return { options, generalId: categories[0]!.id }
}

/** A line that a Mac finished; the next edit of it has revision 2. */
function finishLine(
  categoryId: number,
  title: string,
): CompletionSyncOperation {
  return {
    operationId: randomUUID(),
    completionId: randomUUID(),
    deviceId: randomUUID(),
    revision: 1,
    expectedRemoteRevision: 0,
    kind: 'create',
    categoryId,
    title,
    completedAt: finishedAt,
    originalCompletedAt: finishedAt,
    timezone: 'Asia/Tokyo',
  }
}

/** Reads what the sidebar shows: names, parents and how many lines stand directly in each category. */
async function readSidebar(
  options: Awaited<ReturnType<typeof createAccount>>['options'],
) {
  const { categories } = await call(listCategories, undefined, options)
  return categories.map(({ id, name, color, parentId, completionCount }) => ({
    id,
    name,
    color,
    parentId,
    completionCount,
  }))
}

afterEach(async () => {
  for (const clerkId of owners.splice(0)) {
    const [user] = await db
      .select()
      .from(userTable)
      .where(eq(userTable.clerkId, clerkId))
    if (!user) continue
    await db.delete(completedTable).where(eq(completedTable.userId, user.id))
    await db
      .delete(categoryTable)
      .where(
        and(
          eq(categoryTable.userId, user.id),
          isNotNull(categoryTable.parentId),
        ),
      )
    await db.delete(categoryTable).where(eq(categoryTable.userId, user.id))
    await db.delete(userTable).where(eq(userTable.id, user.id))
  }
})

describeIfDb('the way back for a deleted category', () => {
  test('a deleted category comes back to its place with its color, its subcategories and its lines', async () => {
    // Arrange
    const { options, generalId } = await createAccount()
    const work = await call(
      createCategory,
      { name: 'Work', color: 'rose' },
      options,
    )
    await call(createCategory, { name: 'Client', parentId: work.id }, options)
    await call(createCategory, { name: 'Home' }, options)
    await call(
      syncApply,
      {
        operations: [
          finishLine(work.id, 'Send the invoice'),
          finishLine(work.id, 'Call the printer'),
          finishLine(generalId, 'Water the plants'),
        ],
      },
      options,
    )
    const before = await readSidebar(options)

    // Act
    const { deleted } = await call(deleteCategory, { id: work.id }, options)
    const result = await call(restoreCategory, deleted, options)

    // Assert
    expect(result).toEqual({ lineCount: 2 })
    expect(await readSidebar(options)).toEqual(before)
  })

  test('a Mac that did not hear of the deletion can change a line afterwards without a question', async () => {
    // Arrange
    const { options, generalId } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)
    const line = finishLine(work.id, 'Send the invoice')
    await call(syncApply, { operations: [line] }, options)
    const { deleted } = await call(deleteCategory, { id: work.id }, options)
    await call(restoreCategory, deleted, options)

    // Act
    const { receipts } = await call(
      syncApply,
      {
        operations: [
          {
            ...line,
            operationId: randomUUID(),
            kind: 'relocate',
            categoryId: generalId,
            revision: 2,
            expectedRemoteRevision: 1,
          },
        ],
      },
      options,
    )

    // Assert
    expect(receipts[0]).toMatchObject({ status: 'applied' })
  })

  test('a line that a Mac has changed since the deletion stays where the Mac has put it', async () => {
    // Arrange
    const { options, generalId } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)
    const moved = finishLine(work.id, 'Send the invoice')
    const other = finishLine(work.id, 'Call the printer')
    await call(syncApply, { operations: [moved, other] }, options)
    const { deleted } = await call(deleteCategory, { id: work.id }, options)
    await call(
      syncApply,
      {
        operations: [
          {
            ...moved,
            operationId: randomUUID(),
            kind: 'correctTime',
            categoryId: generalId,
            completedAt: finishedAt - 60_000,
            revision: 3,
            expectedRemoteRevision: 2,
          },
        ],
      },
      options,
    )

    // Act
    const result = await call(restoreCategory, deleted, options)

    // Assert
    expect(result).toEqual({ lineCount: 1 })
    expect(await readSidebar(options)).toEqual([
      expect.objectContaining({ name: 'General', completionCount: 1 }),
      expect.objectContaining({ name: 'Work', completionCount: 1 }),
    ])
  })

  test('a second Undo changes nothing and says that the category is not deleted any more', async () => {
    // Arrange
    const { options } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)
    const { deleted } = await call(deleteCategory, { id: work.id }, options)
    await call(restoreCategory, deleted, options)

    // Act
    const secondUndo = call(restoreCategory, deleted, options)

    // Assert
    await expect(secondUndo).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Work is not deleted any more.',
    })
    expect(await readSidebar(options)).toHaveLength(2)
  })

  test('a name that another category has taken since is refused, and a later Undo still works', async () => {
    // Arrange
    const { options } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)
    const { deleted } = await call(deleteCategory, { id: work.id }, options)
    const other = await call(createCategory, { name: 'Work' }, options)

    // Act
    const refused = call(restoreCategory, deleted, options)

    // Assert
    await expect(refused).rejects.toMatchObject({
      code: 'CONFLICT',
      message:
        'Another category is called Work by now. Rename it, then press Undo again.',
    })
    await call(
      updateCategory,
      { id: other.id, data: { name: 'Jobs' } },
      options,
    )
    await call(restoreCategory, deleted, options)
    expect((await readSidebar(options)).map(({ name }) => name)).toEqual([
      'General',
      'Work',
      'Jobs',
    ])
  })

  test('a person cannot bring back a category of somebody else', async () => {
    // Arrange
    const owner = await createAccount()
    const stranger = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, owner.options)
    const { deleted } = await call(
      deleteCategory,
      { id: work.id },
      owner.options,
    )

    // Act
    const attempt = call(restoreCategory, deleted, stranger.options)

    // Assert
    await expect(attempt).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await readSidebar(stranger.options)).toHaveLength(1)
    expect(await readSidebar(owner.options)).toHaveLength(1)
  })

  test('a skill that started from the category knows it again', async () => {
    // Arrange
    const { options } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)
    // The first look makes the tree, with one skill for each category.
    const tree = await call(getMyTree, undefined, options)
    const skill = tree.nodes.find(({ name }) => name === 'Work')!
    const { deleted } = await call(deleteCategory, { id: work.id }, options)

    // Act
    await call(restoreCategory, deleted, options)

    // Assert
    const [row] = await db
      .select({ categoryId: skillNodeTable.categoryId })
      .from(skillNodeTable)
      .where(eq(skillNodeTable.id, skill.id))
    expect(row).toEqual({ categoryId: work.id })
  })
})
