// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { call } from '@orpc/server'
import { eq } from 'drizzle-orm'
import { afterEach, expect, test, vi } from 'vitest'

import { db } from '@/db'
import { categoryTable, userTable } from '@/db/schema'

import { createCategory, deleteCategory } from './category'
import { restoreCategory } from './categoryRestore'
import { syncBootstrap } from './completionSync'
import { describeIfDb } from './describeIfDb'

vi.setConfig({ testTimeout: 60_000 })

/** What happens between two questions of one answer to the database, and after which of them. */
const gap = {
  position: 0,
  happen: async (): Promise<unknown> => undefined,
}
const ask = db.$client.query.bind(db.$client) as (
  ...question: unknown[]
) => Promise<unknown>

/** Lets something happen after one question of the answer, whichever way the answer is built.
 * @returns How many questions the answer has asked.
 */
async function answerWithGap(
  options: Awaited<ReturnType<typeof createAccount>>['options'],
) {
  let questions = 0
  /** What happens in the gap asks the database too, and that does not count. */
  let hasHappened = false
  const spy = vi
    .spyOn(db.$client, 'query')
    .mockImplementation(async (...question: unknown[]) => {
      const reply = await ask(...question)
      if (hasHappened) return reply
      questions += 1
      if (questions === gap.position) {
        hasHappened = true
        await gap.happen()
      }
      return reply
    })
  try {
    return { answer: await call(syncBootstrap, undefined, options), questions }
  } finally {
    spy.mockRestore()
  }
}

const owners: string[] = []
afterEach(async () => {
  gap.position = 0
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

/** Says where a Mac finds the lines of a category: in it, or in the one that they went to. It has to be exactly one. */
function findLines(
  {
    categories,
    deletions,
  }: Awaited<ReturnType<typeof answerWithGap>>['answer'],
  categoryId: number,
): string[] {
  const nameOf = (id: number): string | undefined =>
    categories.find((category) => category.id === id)?.name
  return [
    ...categories
      .filter(({ id }) => id === categoryId)
      .map(({ name }) => `in ${name}`),
    ...deletions.map(
      ({ sourceId, destinationId }) =>
        `${sourceId === categoryId ? 'moved' : 'something else moved'} to ${nameOf(destinationId)}`,
    ),
  ]
}

// Value: protects=a Mac always learns where the lines of a category are; fails_when=the answer is read in parts, and a category is in both lists or in neither; no_claim=what the Mac does with the answer, which the Mac app tests in apps/desktop/electron/offline/categorySync.test.ts.
describeIfDb('the answer to a Mac while the categories change', () => {
  test('whenever Undo comes, Work is there or has its destination', async () => {
    // Arrange
    const { options, work, reading } = await createAccount()
    const { questions } = await answerWithGap(options)
    const found: string[][] = []

    // Act: Undo after the first question, after the second one, and so on.
    for (let position = 1; position <= questions; position += 1) {
      const { deleted } = await call(
        deleteCategory,
        { id: work.id, targetCategoryId: reading.id },
        options,
      )
      gap.position = position
      gap.happen = async () => call(restoreCategory, deleted, options)
      found.push(findLines((await answerWithGap(options)).answer, work.id))
    }

    // Assert: after the last question the Undo is too late for this answer.
    expect(found.at(-1)).toEqual(['moved to Reading'])
    expect(new Set(found.slice(0, -1).flat())).toEqual(new Set(['in Work']))
    expect(found.every((places) => places.length === 1)).toBe(true)
  })

  test('whenever Work is deleted, it is there or has its destination', async () => {
    // Arrange
    const { options, work, reading } = await createAccount()
    const { questions } = await answerWithGap(options)
    const found: string[][] = []

    // Act
    for (let position = 1; position <= questions; position += 1) {
      let undo = async (): Promise<unknown> => undefined
      gap.position = position
      gap.happen = async (): Promise<void> => {
        const { deleted } = await call(
          deleteCategory,
          { id: work.id, targetCategoryId: reading.id },
          options,
        )
        undo = async () => call(restoreCategory, deleted, options)
      }
      found.push(findLines((await answerWithGap(options)).answer, work.id))
      await undo()
    }

    // Assert
    expect(found.at(-1)).toEqual(['in Work'])
    expect(new Set(found.slice(0, -1).flat())).toEqual(
      new Set(['moved to Reading']),
    )
    expect(found.every((places) => places.length === 1)).toBe(true)
  })
})
