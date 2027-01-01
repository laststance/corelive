/**
 * The way back for a deleted category.
 * @module server/procedures/categoryRestore
 * @example await orpcClient.category.restore(deleted)
 */
import { validateCategoryAction } from '@corelive/desktop-contract/category-validator'
import { ORPCError } from '@orpc/server'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'

import {
  categoryDeletionTable,
  categoryTable,
  completedTable,
  completionSyncStateTable,
  skillNodeTable,
  skillTreeTable,
  todoTable,
} from '@/db/schema'
import { runTransaction } from '@/db/transaction'
import { createModuleLogger } from '@/lib/logger'

import { authMiddleware } from '../middleware/auth'
import {
  type DeletedCategory,
  DeletedCategorySchema,
} from '../schemas/category'

import { lockCategoryOwner } from './category'

const log = createModuleLogger('categoryRestore')
type Transaction = Parameters<Parameters<typeof runTransaction>[0]>[0]

/** PostgreSQL takes 65,535 values in one statement. */
const ROWS_PER_STATEMENT = 10_000

/** Runs a change for a long list of ids in parts that PostgreSQL takes.
 * @returns What all parts answered.
 * @example await inParts(lineIds, async (ids) => tx.update(completedTable)…)
 */
async function inParts<Answer>(
  ids: readonly number[],
  change: (ids: number[]) => Promise<Answer[]>,
): Promise<Answer[]> {
  const answers: Answer[] = []
  for (let start = 0; start < ids.length; start += ROWS_PER_STATEMENT)
    answers.push(
      ...(await change(ids.slice(start, start + ROWS_PER_STATEMENT))),
    )
  return answers
}

/**
 * Puts the lines back that nobody has touched since the deletion.
 *
 * A line gets its old revision too. A Mac that has not heard of the deletion then goes on as if nothing had
 * happened; with a new revision, its next edit of the line would ask the person for a decision.
 * @returns How many lines are back.
 * @example await restoreLines(tx, userId, deleted) // => 86
 */
async function restoreLines(
  tx: Transaction,
  userId: number,
  { id, destinationId, lines }: DeletedCategory,
): Promise<number> {
  const states = await tx
    .select({
      lineId: completionSyncStateTable.completedId,
      revision: completionSyncStateTable.revision,
    })
    .from(completionSyncStateTable)
    .where(
      and(
        eq(completionSyncStateTable.userId, userId),
        eq(completionSyncStateTable.categoryId, destinationId),
        eq(completionSyncStateTable.cancelled, false),
      ),
    )
  const revisionNow = new Map(
    states.map(({ lineId, revision }) => [lineId, revision]),
  )
  const untouched = lines
    .filter(
      ([lineId, revision]) => (revisionNow.get(lineId) ?? null) === revision,
    )
    .map(([lineId]) => lineId)
  const restored = await inParts(untouched, async (lineIds) =>
    tx
      .update(completedTable)
      .set({ categoryId: id, updatedAt: sql`${completedTable.updatedAt}` })
      .where(
        and(
          eq(completedTable.userId, userId),
          eq(completedTable.categoryId, destinationId),
          inArray(completedTable.id, lineIds),
        ),
      )
      .returning({ id: completedTable.id }),
  )
  await inParts(
    restored.map((line) => line.id),
    async (lineIds) =>
      tx
        .update(completionSyncStateTable)
        .set({
          categoryId: id,
          revision: sql`${completionSyncStateTable.revision} - 1`,
        })
        .where(
          and(
            eq(completionSyncStateTable.userId, userId),
            inArray(completionSyncStateTable.completedId, lineIds),
          ),
        )
        .returning({ id: completionSyncStateTable.completedId }),
  )
  return restored.length
}

/**
 * Takes the deletion of a category back: the category with its old number, place, color and parent, its
 * subcategories, and every line that is still where the deletion put it.
 *
 * The Undo beside "Work is deleted." calls it. The old number matters: a Mac that has not asked the
 * server since then finds everything as it was. A Mac that has asked gets the category like a new one.
 * @throws `CONFLICT` when the category is back already, or when another one has its name by now.
 * @example await orpcClient.category.restore(deleted) // => { lineCount: 86 }
 */
export const restoreCategory = authMiddleware
  .input(DeletedCategorySchema)
  .output(z.object({ lineCount: z.number().int().nonnegative() }))
  .handler(async ({ input, context }) => {
    const userId = context.user.id
    try {
      return await runTransaction(async (tx) => {
        await lockCategoryOwner(tx, userId)
        // The receipt proves that the number was a category of this person, and that it is still gone.
        const [receipt] = await tx
          .delete(categoryDeletionTable)
          .where(
            and(
              eq(categoryDeletionTable.userId, userId),
              eq(categoryDeletionTable.sourceId, input.id),
              eq(categoryDeletionTable.destinationId, input.destinationId),
            ),
          )
          .returning({ id: categoryDeletionTable.id })
        if (!receipt)
          throw new ORPCError('CONFLICT', {
            message: `${input.name} is not deleted any more.`,
          })
        const categories = await tx
          .select()
          .from(categoryTable)
          .where(eq(categoryTable.userId, userId))
        const isMain = (id: number): boolean =>
          categories.some(
            (category) => category.id === id && category.parentId === null,
          )
        // The old parent can be gone or stand in another category by now. Then it comes back as a main one.
        const parentId =
          input.parentId !== null && isMain(input.parentId)
            ? input.parentId
            : null
        const verdict = validateCategoryAction(categories, {
          type: 'create',
          name: input.name,
          parentId,
        })
        if (!verdict.ok)
          throw new ORPCError('CONFLICT', {
            message: `Another category is called ${input.name} by now. Rename it, then press Undo again.`,
          })
        await tx.insert(categoryTable).values({
          id: input.id,
          userId,
          name: input.name,
          color: input.color,
          parentId,
          createdAt: input.createdAt,
        })
        // Two levels at most: one that holds others, or that somebody has moved meanwhile, stays where it is.
        const childIds = input.childIds.filter(
          (id) =>
            parentId === null &&
            isMain(id) &&
            !categories.some((category) => category.parentId === id),
        )
        if (childIds.length > 0)
          await tx
            .update(categoryTable)
            .set({ parentId: input.id })
            .where(
              and(
                eq(categoryTable.userId, userId),
                inArray(categoryTable.id, childIds),
              ),
            )
        const lineCount = await restoreLines(tx, userId, input)
        await inParts(input.todoIds, async (todoIds) =>
          tx
            .update(todoTable)
            .set({
              categoryId: input.id,
              updatedAt: sql`${todoTable.updatedAt}`,
            })
            .where(
              and(
                eq(todoTable.userId, userId),
                eq(todoTable.categoryId, input.destinationId),
                inArray(todoTable.id, todoIds),
              ),
            )
            .returning({ id: todoTable.id }),
        )
        if (input.skillIds.length > 0)
          await tx
            .update(skillNodeTable)
            .set({ categoryId: input.id })
            .where(
              and(
                inArray(skillNodeTable.id, input.skillIds),
                isNull(skillNodeTable.categoryId),
                inArray(
                  skillNodeTable.skillTreeId,
                  tx
                    .select({ id: skillTreeTable.id })
                    .from(skillTreeTable)
                    .where(eq(skillTreeTable.userId, userId)),
                ),
              ),
            )
        return { lineCount }
      })
    } catch (error) {
      if (error instanceof ORPCError) throw error
      log.error({ error }, 'Error in restoreCategory')
      throw new ORPCError('INTERNAL_SERVER_ERROR', {
        message: 'Failed to restore category',
        cause: error,
      })
    }
  })
