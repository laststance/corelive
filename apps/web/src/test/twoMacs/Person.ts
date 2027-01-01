/**
 * A person with one account for the tests of two Macs: what they do on the website, and what it shows.
 *
 * Test support. Everything runs against the real procedures and the PostgreSQL of `DATABASE_URL`.
 *
 * @module test/twoMacs/Person
 */
import { randomUUID } from 'node:crypto'

import { call } from '@orpc/server'
import { RPCHandler } from '@orpc/server/fetch'
import { asc, eq } from 'drizzle-orm'

import { db } from '@/db'
import { categoryTable, completedTable, userTable } from '@/db/schema'
import { createCategory } from '@/server/procedures/category'
import { router } from '@/server/router'

/** What the Journal shows of a finished line. */
interface WebsiteLine {
  id: string | null
  title: string
  category: string
  completedAt: number | undefined
}

export class Person {
  readonly clerkId = `test_two_macs_${randomUUID()}`
  private readonly handler = new RPCHandler(router)

  /** Answers a request of a Mac as the route of the website does after it has checked the session.
   * @example const answer = await person.answer(request)
   */
  async answer(request: Request): Promise<Response> {
    const { response } = await this.handler.handle(request, {
      prefix: '/api/orpc',
      context: { headers: request.headers },
    })
    if (!response) throw new Error('The request did not match a procedure')
    return response
  }

  private async userId(): Promise<number> {
    const [user] = await db
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.clerkId, this.clerkId))
    if (!user) throw new Error('The person has not opened CoreLive yet')
    return user.id
  }

  /** Makes a category on the website. */
  async createCategory(name: string): Promise<void> {
    await call(
      createCategory,
      { name },
      {
        context: {
          headers: new Headers({ Authorization: `Bearer ${this.clerkId}` }),
        },
      },
    )
  }

  async categories(): Promise<string[]> {
    const rows = await db
      .select({ name: categoryTable.name })
      .from(categoryTable)
      .where(eq(categoryTable.userId, await this.userId()))
      .orderBy(asc(categoryTable.id))
    return rows.map((row) => row.name)
  }

  async lines(): Promise<WebsiteLine[]> {
    const rows = await db
      .select({
        id: completedTable.localCompletionId,
        title: completedTable.title,
        category: categoryTable.name,
        completedAt: completedTable.completedAt,
      })
      .from(completedTable)
      .innerJoin(categoryTable, eq(categoryTable.id, completedTable.categoryId))
      .where(eq(completedTable.userId, await this.userId()))
      .orderBy(asc(completedTable.id))
    return rows.map((row) => ({
      ...row,
      completedAt: row.completedAt?.getTime(),
    }))
  }

  /** Lets the categories be an hour old. */
  async ageCategories(): Promise<void> {
    await db
      .update(categoryTable)
      .set({ createdAt: new Date(Date.now() - 60 * 60_000) })
      .where(eq(categoryTable.userId, await this.userId()))
  }

  /** Deletes the account with everything in it. */
  async leave(): Promise<void> {
    const [user] = await db
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.clerkId, this.clerkId))
    if (!user) return
    await db.delete(completedTable).where(eq(completedTable.userId, user.id))
    await db.delete(categoryTable).where(eq(categoryTable.userId, user.id))
    await db.delete(userTable).where(eq(userTable.id, user.id))
  }
}
