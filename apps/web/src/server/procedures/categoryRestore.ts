/**
 * The way back for a deleted category.
 * @module server/procedures/categoryRestore
 * @example await orpcClient.category.restore(deleted)
 */
import { validateCategoryAction } from '@corelive/desktop-contract/category-validator'
import { ORPCError } from '@orpc/server'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'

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
  CATEGORY_CHANGED_SINCE,
  type DeletedCategory,
  DeletedCategorySchema,
  RestoredCategorySchema,
} from '../schemas/category'

import { lockCategoryOwner } from './category'

const log = createModuleLogger('categoryRestore')
type Transaction = Parameters<Parameters<typeof runTransaction>[0]>[0]

/** PostgreSQL takes 65,535 values in one statement. */
const ROWS_PER_STATEMENT = 10_000
/** The longest name of a category. */
const NAME_LENGTH = 30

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
 * Each line gets a new revision, as the deletion gave it one. A revision is the name of one state, and two
 * Macs can know a line from different moments: with an old number again, the edit of one could pass for an
 * edit of the other's state and write over it. So a Mac whose copy is older is refused once, and its edit
 * goes on top of what is here now.
 * @returns The lines that are back, each with its new revision, and how many of them the Journal shows.
 * @example await restoreLines(tx, userId, deleted) // => { lines: [[42, 3]], shownCount: 1 }
 */
async function restoreLines(
  tx: Transaction,
  userId: number,
  { id, destinationId, lines }: DeletedCategory,
): Promise<{ lines: DeletedCategory['lines']; shownCount: number }> {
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
      .returning({ id: completedTable.id, archived: completedTable.archived }),
  )
  const revised = await inParts(
    restored.map((line) => line.id),
    async (lineIds) =>
      tx
        .update(completionSyncStateTable)
        .set({
          categoryId: id,
          revision: sql`${completionSyncStateTable.revision} + 1`,
        })
        .where(
          and(
            eq(completionSyncStateTable.userId, userId),
            inArray(completionSyncStateTable.completedId, lineIds),
          ),
        )
        .returning({
          id: completionSyncStateTable.completedId,
          revision: completionSyncStateTable.revision,
        }),
  )
  const newRevision = new Map(revised.map(({ id, revision }) => [id, revision]))
  return {
    lines: restored.map(({ id }): [number, number | null] => [
      id,
      newRevision.get(id) ?? null,
    ]),
    shownCount: restored.filter((line) => !line.archived).length,
  }
}

/**
 * Finds a name for a category whose own name another one has taken since: "Work 2", like a file on the Mac.
 * @param categories - What stands there already.
 * @returns The own name when it is free; 30 characters at most.
 * @example findFreeName(categories, 'Work', null) // => 'Work 2'
 */
export function findFreeName(
  categories: Parameters<typeof validateCategoryAction<number>>[0],
  ownName: string,
  parentId: number | null,
): string {
  for (let attempt = 1; ; attempt++) {
    const suffix = attempt === 1 ? '' : ` ${attempt}`
    let name = ''
    // Whole characters only, so an emoji is never cut in half.
    for (const character of ownName) {
      if (name.length + character.length + suffix.length > NAME_LENGTH) break
      name += character
    }
    name = name.trimEnd() + suffix
    const verdict = validateCategoryAction(categories, {
      type: 'create',
      name,
      parentId,
    })
    if (verdict.ok) return name
    // Only a name can be changed here; anything else would go on for ever.
    if (verdict.reason !== 'name-taken-local')
      throw new ORPCError('CONFLICT', {
        message: `${ownName} cannot come back here any more`,
        data: { reason: CATEGORY_CHANGED_SINCE },
      })
  }
}

/**
 * Takes the deletion of a category back: the category with its old number, place, color and parent, its
 * subcategories, and every line that is still where the deletion put it.
 *
 * The Undo beside "Work is deleted." calls it. The category keeps its number: a Mac that has not asked the
 * server since then finds its category as it was. A Mac that has asked gets it like a new one, and goes on
 * showing its older lines in the category that had them meanwhile (`categoryThatTookOver` on the Mac).
 * @returns The name it has now, how many lines of the Journal are in it again, and the new revisions of all lines.
 * @throws `CONFLICT` when the category is back already, or was deleted once more since.
 * @example await orpcClient.category.restore(deleted) // => { name: 'Work', lineCount: 86, lines: [[42, 3], …] }
 */
export const restoreCategory = authMiddleware
  .input(DeletedCategorySchema)
  .output(RestoredCategorySchema)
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
              eq(categoryDeletionTable.id, input.receiptId),
              eq(categoryDeletionTable.userId, userId),
              eq(categoryDeletionTable.sourceId, input.id),
              eq(categoryDeletionTable.destinationId, input.destinationId),
            ),
          )
          .returning({ id: categoryDeletionTable.id })
        if (!receipt)
          throw new ORPCError('CONFLICT', {
            message: `${input.name} is not deleted any more`,
            data: { reason: CATEGORY_CHANGED_SINCE },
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
        // Two levels at most: one that holds others, or that somebody has moved meanwhile, stays where it is.
        const children = categories.filter(
          ({ id }) =>
            parentId === null &&
            input.childIds.includes(id) &&
            isMain(id) &&
            !categories.some((category) => category.parentId === id),
        )
        // They go back inside, so their names are free again.
        const name = findFreeName(
          categories.filter((category) => !children.includes(category)),
          input.name,
          parentId,
        )
        const hasNameOfChild = children.some((child) => child.name === name)
        await tx.insert(categoryTable).values({
          id: input.id,
          userId,
          // Until that child is inside, the name is taken at the top level. Nobody can type one this long.
          name: hasNameOfChild
            ? `__corelive_internal_restoring_category_${input.id}__`
            : name,
          color: input.color,
          parentId,
          createdAt: input.createdAt,
        })
        await inParts(
          children.map((child) => child.id),
          async (childIds) =>
            tx
              .update(categoryTable)
              .set({ parentId: input.id })
              .where(
                and(
                  eq(categoryTable.userId, userId),
                  inArray(categoryTable.id, childIds),
                ),
              )
              .returning({ id: categoryTable.id }),
        )
        if (hasNameOfChild)
          await tx
            .update(categoryTable)
            .set({ name })
            .where(
              and(
                eq(categoryTable.userId, userId),
                eq(categoryTable.id, input.id),
              ),
            )
        const { lines, shownCount } = await restoreLines(tx, userId, input)
        const todos = await inParts(input.todoIds, async (todoIds) =>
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
            .returning({ id: todoTable.id, completed: todoTable.completed }),
        )
        await inParts(input.skillIds, async (skillIds) =>
          tx
            .update(skillNodeTable)
            .set({ categoryId: input.id })
            .where(
              and(
                inArray(skillNodeTable.id, skillIds),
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
            .returning({ id: skillNodeTable.id }),
        )
        return {
          name,
          lineCount: shownCount + todos.filter((todo) => todo.completed).length,
          lines,
        }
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
