// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { call } from '@orpc/server'
import { eq } from 'drizzle-orm'
import { afterEach, expect, test, vi } from 'vitest'

import { db } from '@/db'
import {
  categoryTable,
  completedTable,
  todoTable,
  userTable,
} from '@/db/schema'
import { createCategory, listCategories } from '@/server/procedures/category'
import {
  getDayDetail,
  getHeatmap,
  getJournal,
} from '@/server/procedures/completed'
import { syncApply } from '@/server/procedures/completionSync'
import { describeIfDb } from '@/server/procedures/describeIfDb'

import { gatherExp, type ExpCategory } from './gatherExp'

vi.setConfig({ testTimeout: 60_000 })

// Value: protects=the numbers of EXP+ are the ones of the sidebar, the Journal and the Dashboard; fails_when=an old web
// task, an archived line, a subcategory or the edge of a day counts differently in one of them; no_claim=the drawing.

const owners: string[] = []

/** Makes an account with Work, and Client site inside it. */
async function createAccount() {
  const clerkId = `test_exp_${randomUUID()}`
  owners.push(clerkId)
  const options = {
    context: { headers: new Headers({ Authorization: `Bearer ${clerkId}` }) },
  }
  const { categories } = await call(listCategories, undefined, options)
  const general = categories[0]!
  const work = await call(createCategory, { name: 'Work' }, options)
  const site = await call(
    createCategory,
    { name: 'Client site', parentId: work.id },
    options,
  )
  return {
    options,
    userId: general.userId,
    ids: { general: general.id, work: work.id, site: site.id },
  }
}

type Account = Awaited<ReturnType<typeof createAccount>>

/** What EXP+ shows for an account on a day. */
async function readExp({ options }: Account, date: string, timezone: string) {
  const [{ categories }, day] = await Promise.all([
    call(listCategories, undefined, options),
    call(getDayDetail, { date, timezone }, options),
  ])
  const groups = gatherExp(categories, day.categories)
  const flatten = (exp: ExpCategory): [string, number, number][] => [
    [exp.path, exp.total, exp.today],
    ...exp.subcategories.flatMap(flatten),
  ]
  return { categories, groups, rows: groups.flatMap(flatten) }
}

const sum = (numbers: number[]): number =>
  numbers.reduce((total, number) => total + number, 0)

afterEach(async () => {
  for (const clerkId of owners.splice(0)) {
    const [user] = await db
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.clerkId, clerkId))
    if (!user) continue
    await db.delete(completedTable).where(eq(completedTable.userId, user.id))
    await db.delete(todoTable).where(eq(todoTable.userId, user.id))
    await db.delete(categoryTable).where(eq(categoryTable.userId, user.id))
    await db.delete(userTable).where(eq(userTable.id, user.id))
  }
})

describeIfDb('the numbers of EXP+ (real PostgreSQL)', () => {
  test('the page, the sidebar and the Journal have the same sum, with subcategories, old web tasks and archived lines', async () => {
    // Arrange
    const account = await createAccount()
    const { userId, ids, options } = account
    const finishedAt = new Date('2026-12-30T03:00:00.000Z')
    await db.insert(todoTable).values([
      {
        userId,
        categoryId: ids.work,
        text: 'Old task',
        completed: true,
        completedAt: finishedAt,
      },
      // An old task without a day of its own; the Journal takes the day of its last change.
      {
        userId,
        categoryId: ids.site,
        text: 'Older task',
        completed: true,
        updatedAt: finishedAt,
      },
      { userId, categoryId: ids.site, text: 'Open task', completed: false },
    ])
    await db.insert(completedTable).values([
      {
        userId,
        categoryId: ids.general,
        title: 'Call the bank',
        completedAt: finishedAt,
      },
      {
        userId,
        categoryId: ids.site,
        title: 'Fix the menu',
        completedAt: finishedAt,
      },
      {
        userId,
        categoryId: ids.site,
        title: 'Archived line',
        completedAt: finishedAt,
        archived: true,
      },
    ])
    await call(
      syncApply,
      {
        operations: [
          {
            operationId: randomUUID(),
            completionId: randomUUID(),
            deviceId: randomUUID(),
            revision: 1,
            expectedRemoteRevision: 0,
            kind: 'create',
            categoryId: ids.work,
            title: 'Line from a Mac',
            completedAt: finishedAt.getTime(),
            originalCompletedAt: finishedAt.getTime(),
            timezone: 'Asia/Tokyo',
          },
        ],
      },
      options,
    )

    // Act
    const exp = await readExp(account, '2026-12-30', 'Asia/Tokyo')
    const journal = await call(getJournal, { limit: 100, offset: 0 }, options)
    const work = await call(
      getJournal,
      { limit: 100, offset: 0, categoryId: ids.work },
      options,
    )

    // Assert
    expect(exp.rows).toEqual([
      ['General', 1, 1],
      ['Work', 4, 4],
      ['Work / Client site', 2, 2],
    ])
    expect(sum(exp.groups.map(({ total }) => total))).toBe(5)
    expect(
      sum(exp.categories.map(({ completionCount }) => completionCount)),
    ).toBe(5)
    expect(journal.total).toBe(5)
    // The list that a press on Work opens.
    expect(work.total).toBe(4)
  })

  test.each([
    {
      timezone: 'Asia/Tokyo',
      lateOnTheDayBefore: '2026-12-29T14:59:59.999Z',
      first: '2026-12-29T15:00:00.000Z',
      last: '2026-12-30T14:59:00.000Z',
      next: '2026-12-30T15:00:00.000Z',
    },
    {
      timezone: 'America/Los_Angeles',
      lateOnTheDayBefore: '2026-12-30T07:59:59.999Z',
      first: '2026-12-30T08:00:00.000Z',
      last: '2026-12-31T07:59:00.000Z',
      next: '2026-12-31T08:00:00.000Z',
    },
  ])(
    'a line at 23:59 counts for its day and one at 00:00 for the next, in $timezone, like on the Dashboard',
    async ({ timezone, lateOnTheDayBefore, first, last, next }) => {
      // Arrange
      const account = await createAccount()
      const { userId, ids, options } = account
      await db.insert(completedTable).values(
        [lateOnTheDayBefore, first, last, next].map((at) => ({
          userId,
          categoryId: ids.site,
          title: at,
          completedAt: new Date(at),
        })),
      )

      // Act
      const exp = await readExp(account, '2026-12-30', timezone)
      const year = await call(
        getHeatmap,
        { days: 365, timezone, through: '2026-12-30' },
        options,
      )

      // Assert
      expect(exp.rows).toEqual([
        ['General', 0, 0],
        ['Work', 4, 2],
        ['Work / Client site', 4, 2],
      ])
      expect(year.data.find(({ date }) => date === '2026-12-30')?.count).toBe(2)
    },
  )
})
