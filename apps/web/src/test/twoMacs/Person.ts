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
import { asc, eq, sql } from 'drizzle-orm'

import { db } from '@/db'
import { requireRow } from '@/db/requireRow'
import { categoryTable, completedTable, userTable } from '@/db/schema'
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from '@/server/procedures/category'
import { restoreCategory } from '@/server/procedures/categoryRestore'
import { router } from '@/server/router'
import type { DeletedCategory } from '@/server/schemas/category'

/** What the Journal shows of a finished line. */
interface WebsiteLine {
  id: string | null
  title: string
  category: string
  completedAt: number | undefined
}

/** Everything that the website has of a person, read at one moment. */
export interface WebsiteLook {
  categories: {
    id: number
    name: string
    color: string
    parentId: number | null
    isDefault: boolean
  }[]
  /** The finished lines. `id` is the one that the Mac gave. */
  lines: {
    id: string
    title: string
    categoryId: number
    completedAt: number
  }[]
}

export class Person {
  readonly clerkId = `test_two_macs_${randomUUID()}`
  private readonly handler = new RPCHandler(router)
  /** What the route of the website gives a procedure after it has checked the session. */
  private readonly context = {
    context: {
      headers: new Headers({ Authorization: `Bearer ${this.clerkId}` }),
    },
  }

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

  /**
   * Gives the website a list of categories, each with one finished line of its name from before.
   * @param list - By index; the first one is General, and a parent comes before its subcategories.
   * @returns The id of each category on the website, by its index.
   * @example const ids = await person.haveCategories(new Map([[1, general], [2, { name: 'Work', ... }]]))
   */
  async haveCategories(
    list: Map<number, { name: string; color: string; parent: number | null }>,
  ): Promise<Map<number, number>> {
    const { categories } = await call(listCategories, undefined, this.context)
    const userId = await this.userId()
    const ids = new Map([[1, categories[0]!.id]])
    for (const [index, { name, color, parent }] of [...list].sort(
      ([, one], [, other]) =>
        Number(one.parent !== null) - Number(other.parent !== null),
    )) {
      if (index === 1) continue
      const [made] = await db
        .insert(categoryTable)
        .values({
          userId,
          name,
          color,
          parentId: parent === null ? null : ids.get(parent)!,
        })
        .returning({ id: categoryTable.id })
      ids.set(index, made!.id)
    }
    await db.insert(completedTable).values(
      [...ids].map(([index, categoryId]) => ({
        userId,
        categoryId,
        title: `line ${index}`,
        completedAt: new Date(),
      })),
    )
    return ids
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

  /** Reads categories and finished lines in one statement, because every question to the database takes time.
   * @returns Nothing at all before the first Mac of this person has synced.
   */
  async look(): Promise<WebsiteLook> {
    const { rows } = await db.execute<Record<keyof WebsiteLook, never>>(sql`
      SELECT
        (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', c.id, 'name', c.name, 'color', c.color, 'parentId', c."parentId", 'isDefault', c."isDefault"
          ) ORDER BY c.id), '[]'::jsonb)
          FROM "Category" c JOIN "User" u ON u.id = c."userId" WHERE u."clerkId" = ${this.clerkId}) AS categories,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', l."localCompletionId", 'title', l.title, 'categoryId', l."categoryId",
            'completedAt', (extract(epoch FROM l."completedAt") * 1000)::bigint
          ) ORDER BY l.id), '[]'::jsonb)
          FROM "Completed" l JOIN "User" u ON u.id = l."userId" WHERE u."clerkId" = ${this.clerkId}) AS lines
    `)
    return requireRow(rows, 'the website of a person')
  }

  async createCategory(
    name: string,
    parentId: number | null = null,
  ): Promise<number> {
    const { id } = await call(createCategory, { name, parentId }, this.context)
    return id
  }

  /** Gives a category another name, or another place with `parentId`. */
  async updateCategory(
    id: number,
    data: { name?: string; parentId?: number | null },
  ): Promise<void> {
    await call(updateCategory, { id, data }, this.context)
  }

  /** @returns What the Undo beside "Work is deleted." sends. */
  async deleteCategory(id: number, into: number): Promise<DeletedCategory> {
    const { deleted } = await call(
      deleteCategory,
      { id, targetCategoryId: into },
      this.context,
    )
    return deleted
  }

  async undoDeletion(deleted: DeletedCategory): Promise<void> {
    await call(restoreCategory, deleted, this.context)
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
