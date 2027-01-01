// @vitest-environment node
import { randomUUID } from 'node:crypto'

import type { CompletionSyncOperation } from '@corelive/desktop-contract/offline-workspace'
import { call } from '@orpc/server'
import { and, eq, isNotNull } from 'drizzle-orm'
import { afterEach, expect, test, vi } from 'vitest'
import { z } from 'zod'

import { db } from '@/db'
import { categoryTable, completedTable, userTable } from '@/db/schema'
import { DeletedCategorySchema } from '@/server/schemas/category'

import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from './category'
import { restoreCategory } from './categoryRestore'
import { syncApply, syncBootstrap } from './completionSync'
import { describeIfDb } from './describeIfDb'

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
    expect(result).toMatchObject({ name: 'Work', lineCount: 2 })
    expect(await readSidebar(options)).toEqual(before)
  })

  test('a category comes back also when one of its subcategories has its name', async () => {
    // Arrange: the deletion put the subcategory to the top level, where the name was free then.
    const { options } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)
    await call(createCategory, { name: 'Work', parentId: work.id }, options)
    const before = await readSidebar(options)
    const { deleted } = await call(deleteCategory, { id: work.id }, options)

    // Act
    await call(restoreCategory, deleted, options)

    // Assert
    expect(await readSidebar(options)).toEqual(before)
  })

  // Value: protects=an edit of one Mac is never overwritten by another one without a word; fails_when=Undo gives a line a revision that it had before, so a stale Mac passes the check; no_claim=what the Mac shows the person, which its own tests have.
  test('after Undo, a Mac with an old copy cannot write over the edit of another Mac', async () => {
    // Arrange: both Macs know the line. Mac A also heard of the deletion, which gave the line revision 2.
    const { options, generalId } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)
    const line = finishLine(work.id, 'Send the invoice')
    await call(syncApply, { operations: [line] }, options)
    const { deleted } = await call(deleteCategory, { id: work.id }, options)
    const { lines } = await call(restoreCategory, deleted, options)
    const renameOnMacB = {
      ...line,
      kind: 'correctTime' as const,
      title: 'Send the invoice to Ada',
    }

    // Act: Mac B renames the line. When the server says that its copy is old, it sends the edit again on top.
    const first = await call(
      syncApply,
      {
        operations: [
          {
            ...renameOnMacB,
            operationId: randomUUID(),
            revision: 2,
            expectedRemoteRevision: 1,
          },
        ],
      },
      options,
    )
    const known = first.receipts[0]!.projection!.revision
    if (first.receipts[0]!.status === 'rejected')
      await call(
        syncApply,
        {
          operations: [
            {
              ...renameOnMacB,
              operationId: randomUUID(),
              revision: known + 1,
              expectedRemoteRevision: known,
            },
          ],
        },
        options,
      )
    // Mac A still has the old title, and changes the time.
    const fromMacA = await call(
      syncApply,
      {
        operations: [
          {
            ...line,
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

    // Assert: a revision never comes twice, so no Mac can take one state for another.
    expect(deleted.lines.map(([, revision]) => revision)).toEqual([2])
    expect(lines.map(([, revision]) => revision)).toEqual([3])
    expect(fromMacA.receipts[0]).toMatchObject({
      status: 'rejected',
      reason: 'conflict',
      projection: { title: 'Send the invoice to Ada', categoryId: work.id },
    })
  })

  // Value: protects=a Mac that did not hear of the deletion and the Undo hears of both with its next edit; fails_when=the edit is taken on top of a state that the Mac does not know, or the answer does not say what is there now; no_claim=that the Mac sends the edit again by itself, which WorkspaceService.test.ts has.
  test('the next edit of a Mac that did not hear of the deletion is refused once, and works on top of the new state', async () => {
    // Arrange
    const { options } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)
    const line = finishLine(work.id, 'Send the invoice')
    await call(syncApply, { operations: [line] }, options)
    const { deleted } = await call(deleteCategory, { id: work.id }, options)
    await call(restoreCategory, deleted, options)
    const edit = {
      ...line,
      kind: 'correctTime' as const,
      completedAt: finishedAt - 60_000,
    }

    // Act
    const refused = await call(
      syncApply,
      {
        operations: [
          {
            ...edit,
            operationId: randomUUID(),
            revision: 2,
            expectedRemoteRevision: 1,
          },
        ],
      },
      options,
    )
    const sentAgain = await call(
      syncApply,
      {
        operations: [
          {
            ...edit,
            operationId: randomUUID(),
            revision: 4,
            expectedRemoteRevision: 3,
          },
        ],
      },
      options,
    )

    // Assert: the line is in its category with its words, two steps further.
    expect(refused.receipts[0]).toMatchObject({
      status: 'rejected',
      reason: 'conflict',
      projection: {
        revision: 3,
        categoryId: work.id,
        title: 'Send the invoice',
        completedAt: finishedAt,
      },
    })
    expect(sentAgain.receipts[0]).toMatchObject({ status: 'applied' })
  })

  // Value: protects=two ways to the same place are no conflict; fails_when=a Mac that moves the line back itself is asked although Undo did the same; no_claim=a Mac that only knows the line from before the deletion.
  test('a Mac that heard of the deletion and moves the line back itself is not asked, because Undo did the same', async () => {
    // Arrange
    const { options } = await createAccount()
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
            revision: 3,
            expectedRemoteRevision: 2,
          },
        ],
      },
      options,
    )

    // Assert
    expect(receipts[0]).toMatchObject({
      status: 'applied',
      projection: { revision: 3, categoryId: work.id },
    })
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
    expect(result).toMatchObject({ name: 'Work', lineCount: 1 })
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
      message: 'Work is not deleted any more',
    })
    expect(await readSidebar(options)).toHaveLength(2)
  })

  test('a category whose name is taken by now comes back under the next free one', async () => {
    // Arrange
    const { options } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)
    const { deleted } = await call(deleteCategory, { id: work.id }, options)
    await call(createCategory, { name: 'Work' }, options)
    await call(createCategory, { name: 'Work 2' }, options)

    // Act
    const result = await call(restoreCategory, deleted, options)

    // Assert
    expect(result).toEqual({ name: 'Work 3', lineCount: 0, lines: [] })
    expect((await readSidebar(options)).map(({ name }) => name)).toEqual([
      'General',
      'Work 3',
      'Work',
      'Work 2',
    ])
  })

  // Value: protects=an Undo takes back the deletion that it stands beside; fails_when=an old one, whose answer was lost, brings the category back after a second deletion and takes the way back of that one away; no_claim=the button in the browser.
  test('an old Undo does not take back a later deletion of the same category', async () => {
    // Arrange: deleted, back, renamed, and deleted again into the same category.
    const { options } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)
    const first = await call(deleteCategory, { id: work.id }, options)
    await call(restoreCategory, first.deleted, options)
    await call(updateCategory, { id: work.id, data: { name: 'Jobs' } }, options)
    const second = await call(deleteCategory, { id: work.id }, options)

    // Act
    const oldUndo = call(restoreCategory, first.deleted, options)

    // Assert
    await expect(oldUndo).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await readSidebar(options)).toHaveLength(1)
    expect(await call(restoreCategory, second.deleted, options)).toEqual({
      name: 'Jobs',
      lineCount: 0,
      lines: [],
    })
  })

  // Value: protects=the second Undo finds the lines that the first one has put back; fails_when=Work comes back empty and its line stays in Home; no_claim=how the browser learns the number, which categoryNotice.test.ts has.
  test('a line that two deletions have moved comes back to its first category', async () => {
    // Arrange: Work goes into Home, and Home goes into General.
    const { options } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)
    const home = await call(createCategory, { name: 'Home' }, options)
    await call(
      syncApply,
      { operations: [finishLine(work.id, 'Send the invoice')] },
      options,
    )
    const first = await call(
      deleteCategory,
      { id: work.id, targetCategoryId: home.id },
      options,
    )
    const second = await call(deleteCategory, { id: home.id }, options)

    // Act
    const { lines } = await call(restoreCategory, second.deleted, options)
    await call(restoreCategory, { ...first.deleted, lines }, options)

    // Assert
    expect(lines).toEqual([[first.deleted.lines[0]![0], 4]])
    expect(
      (await readSidebar(options)).map(({ name, completionCount }) => [
        name,
        completionCount,
      ]),
    ).toEqual([
      ['General', 0],
      ['Work', 1],
      ['Home', 0],
    ])
  })

  // Value: protects=an Undo changes only what its change has made; fails_when=it deletes a category that got a line or another name meanwhile, or writes over a newer name; no_claim=what the page says then.
  test('the Undo of a new category and of a changed one stop when somebody has gone on with it', async () => {
    // Arrange: a Mac has put a line into Work, and has given Garden, which is still empty, another name.
    const { options } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)
    const garden = await call(createCategory, { name: 'Garden' }, options)
    await call(
      syncApply,
      { operations: [finishLine(work.id, 'Send the invoice')] },
      options,
    )
    await call(
      updateCategory,
      { id: garden.id, data: { name: 'Yard' } },
      options,
    )

    // Act
    const undos = await Promise.allSettled([
      call(
        deleteCategory,
        { id: work.id, expected: { name: 'Work' } },
        options,
      ),
      call(
        deleteCategory,
        { id: garden.id, expected: { name: 'Garden' } },
        options,
      ),
      call(
        updateCategory,
        {
          id: garden.id,
          data: { name: 'Plants' },
          expected: { name: 'Garden' },
        },
        options,
      ),
    ])

    // Assert
    const late = {
      status: 'rejected',
      reason: {
        code: 'CONFLICT',
        data: { reason: 'CATEGORY_CHANGED_SINCE' },
      },
    }
    expect(undos).toMatchObject([late, late, late])
    expect(
      (await readSidebar(options)).map(({ name, completionCount }) => [
        name,
        completionCount,
      ]),
    ).toEqual([
      ['General', 0],
      ['Work', 1],
      ['Yard', 0],
    ])
  })

  // Value: protects=a category made by mistake goes away with one press, also with an accent typed in two parts; fails_when=the name is compared as it was typed and not as it was saved; no_claim=the message about it.
  test('the Undo of a new category takes it away while it is as the creation made it', async () => {
    // Arrange: "Café" with the accent as a letter of its own, like a name that is copied from a file.
    const { options } = await createAccount()
    const cafe = await call(createCategory, { name: 'Cafe\u0301' }, options)

    // Act
    await call(
      deleteCategory,
      { id: cafe.id, expected: { name: 'Cafe\u0301', color: cafe.color } },
      options,
    )

    // Assert
    expect((await readSidebar(options)).map(({ name }) => name)).toEqual([
      'General',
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

  // Value: protects=the way back of a deletion while the website changes its version; fails_when=the server from before migration 0011 refuses the Undo, and the browser throws it away; no_claim=any older server.
  test('the server of the version before also takes what a deletion gives to its Undo', async () => {
    // Arrange: until then an Undo had to name the skills of the category.
    const earlierInput = DeletedCategorySchema.extend({
      skillIds: z.array(z.number().int().positive()),
    })
    const { options } = await createAccount()
    const work = await call(createCategory, { name: 'Work' }, options)

    // Act
    const { deleted } = await call(deleteCategory, { id: work.id }, options)

    // Assert
    expect(earlierInput.safeParse(deleted)).toMatchObject({
      success: true,
      data: { name: 'Work', skillIds: [] },
    })
    expect(await call(restoreCategory, deleted, options)).toMatchObject({
      name: 'Work',
    })
  })
})
