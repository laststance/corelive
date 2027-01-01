/**
 * Authenticated category reads and serialized two-level hierarchy writes.
 * @module server/procedures/category
 * @example await orpcClient.category.create({ name: 'CoreLive', parentId: 1 })
 */
import { CategoryColorSchema } from '@corelive/desktop-contract/category'
import {
  normalizeCategoryName,
  validateCategoryAction,
  type CategoryAction,
} from '@corelive/desktop-contract/category-validator'
import { ORPCError } from '@orpc/server'
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'

import { db } from '@/db'
import { PG_UNIQUE_VIOLATION } from '@/db/constants'
import { isPgError } from '@/db/isPgError'
import { requireRow } from '@/db/requireRow'
import {
  categoryTable,
  categoryDeletionTable,
  completedTable,
  completionSyncStateTable,
  skillNodeTable,
  todoTable,
  type User,
} from '@/db/schema'
import { runTransaction } from '@/db/transaction'
import { createModuleLogger } from '@/lib/logger'

import { authMiddleware } from '../middleware/auth'
import {
  type Category,
  type CategoryWithCount,
  CategorySchema,
  CATEGORY_DELETE_NOT_FOUND_REASON,
  CATEGORY_CHANGED_SINCE,
  CategoryListResponseSchema,
  CreateCategorySchema,
  DEFAULT_CATEGORY_SEED,
  type DeletedCategory,
  DeletedCategorySchema,
  UpdateCategorySchema,
} from '../schemas/category'

const log = createModuleLogger('category')
type CategoryTransaction = Parameters<Parameters<typeof runTransaction>[0]>[0]
type CategoryDatabase = typeof db | CategoryTransaction

/**
 * Serializes hierarchy writes and Keeps before validation; category mutations and completion sync call this inside their transaction.
 * @param tx - Transaction that owns every following validation and write.
 * @param userId - Owner whose category graph is being changed.
 * @returns Once this transaction owns the account lock.
 * @example await lockCategoryOwner(tx, user.id)
 */
export async function lockCategoryOwner(
  tx: CategoryTransaction,
  userId: number,
): Promise<void> {
  // NO KEY UPDATE serializes our writers without blocking unrelated User foreign-key checks.
  await tx.execute(
    sql`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`,
  )
}

/**
 * Reads categories with independent record aggregates so Todo/Completed joins cannot multiply deletion previews; called by {@link listCategories}.
 * @param userId - Owner whose categories to read.
 * @returns Creation-ordered categories with direct open Todo, journal completion and all-record counts.
 * @example await readCategoriesWithCounts(1)
 */
async function readCategoriesWithCounts(
  userId: User['id'],
): Promise<CategoryWithCount[]> {
  const rows = await db
    .select({
      category: categoryTable,
      openTodoCount: db.$count(
        todoTable,
        and(
          eq(todoTable.categoryId, categoryTable.id),
          eq(todoTable.userId, userId),
          eq(todoTable.completed, false),
        ),
      ),
      todoCount: db.$count(
        todoTable,
        and(
          eq(todoTable.categoryId, categoryTable.id),
          eq(todoTable.userId, userId),
        ),
      ),
      completedCount: db.$count(
        completedTable,
        and(
          eq(completedTable.categoryId, categoryTable.id),
          eq(completedTable.userId, userId),
        ),
      ),
      // The journal hides archived completions, so its count must hide them too.
      journalCompletedCount: db.$count(
        completedTable,
        and(
          eq(completedTable.categoryId, categoryTable.id),
          eq(completedTable.userId, userId),
          eq(completedTable.archived, false),
        ),
      ),
    })
    .from(categoryTable)
    .where(eq(categoryTable.userId, userId))
    .orderBy(asc(categoryTable.createdAt), asc(categoryTable.id))
  return rows.map(
    ({
      category,
      openTodoCount,
      todoCount,
      completedCount,
      journalCompletedCount,
    }) => ({
      ...category,
      recordCount: todoCount + completedCount,
      completionCount: todoCount - openTodoCount + journalCompletedCount,
      _count: { todos: openTodoCount },
    }),
  ) as CategoryWithCount[]
}

/**
 * Reads only an owned category; writes pass their locked transaction so validation cannot race deletion.
 * @param database - Defaults to the shared client for nontransactional readers.
 * @returns The owned row, or undefined without revealing foreign-owned rows.
 * @example await findOwnedCategory(user.id, 3, tx)
 */
export async function findOwnedCategory(
  userId: User['id'],
  categoryId: number,
  database: CategoryDatabase = db,
) {
  const [category] = await database
    .select()
    .from(categoryTable)
    .where(
      and(eq(categoryTable.id, categoryId), eq(categoryTable.userId, userId)),
    )
    .limit(1)
  return category
}

/**
 * Validates an optional parent inside the account lock; create/update call this before writing the hierarchy.
 * @returns Owned main category, or null for a root destination.
 * @throws NOT_FOUND for missing/foreign parents and BAD_REQUEST for invalid depth or self-parenting.
 * @example const parent = await validateCategoryParent(tx, user.id, parentId, categoryId)
 */
async function validateCategoryParent(
  tx: CategoryTransaction,
  userId: number,
  parentId: number | null,
  categoryId?: number,
) {
  if (parentId === null) return null
  if (parentId === categoryId)
    throw new ORPCError('BAD_REQUEST', {
      message: 'A category cannot be its own parent',
    })
  const parent = await findOwnedCategory(userId, parentId, tx)
  if (!parent)
    throw new ORPCError('NOT_FOUND', { message: 'Parent category not found' })
  if (parent.parentId !== null)
    throw new ORPCError('BAD_REQUEST', {
      message: 'Subcategories cannot have subcategories',
    })
  // Moving a root with children would make those children a forbidden third level.
  if (categoryId !== undefined) {
    const [child] = await tx
      .select({ id: categoryTable.id })
      .from(categoryTable)
      .where(
        and(
          eq(categoryTable.userId, userId),
          eq(categoryTable.parentId, categoryId),
        ),
      )
      .limit(1)
    if (child)
      throw new ORPCError('BAD_REQUEST', {
        message:
          'Move or promote the subcategories before moving their main category',
      })
  }
  return parent
}

/** Lists categories and repairs a genuinely empty account; the editor and Home bootstrap call it on load.
 * @example const { categories } = await orpcClient.category.list()
 */
export const listCategories = authMiddleware
  .output(CategoryListResponseSchema)
  .handler(async ({ context }) => {
    try {
      const { user } = context
      const categories = await readCategoriesWithCounts(user.id)
      if (categories.length > 0) return { categories }
      // Root uniqueness makes overlapping middleware/webhook repairs idempotent.
      await db
        .insert(categoryTable)
        .values({ ...DEFAULT_CATEGORY_SEED, userId: user.id })
        .onConflictDoNothing()
      return { categories: await readCategoriesWithCounts(user.id) }
    } catch (error) {
      log.error({ error }, 'Error in listCategories')
      throw new ORPCError('INTERNAL_SERVER_ERROR', {
        message: 'Failed to fetch categories',
        cause: error,
      })
    }
  })

/** Explains sibling uniqueness failures for category creation and editing after the transaction rejects a duplicate.
 * @param parentId - Effective destination; null means main-category uniqueness.
 * @returns The conflicting name and organization level without a database reread.
 * @example categoryNameConflictMessage('Design', 1)
 */
function categoryNameConflictMessage(
  name: string,
  parentId: number | null,
): string {
  // Root and child constraints describe different places where a duplicate can exist.
  return parentId === null
    ? `A main category named "${name}" already exists.`
    : `A subcategory named "${name}" already exists under this parent.`
}

/**
 * Runs the shared C33 validator (the same rules the desktop applies offline) over the owner's
 * current categories before create/update write, so server and desktop cannot drift apart.
 *
 * Existing structural errors (missing parent, depth) are thrown earlier with their own messages;
 * this adds the NFC-aware sibling-name check. Database unique indexes remain the final guard.
 *
 * @param tx - Locked transaction.
 * @param userId - Owner whose categories are judged.
 * @param action - The edit about to be written.
 * @param renamedTo - For a move that also renames: the new name, applied before the move is
 *   judged so the final name + parent pair is what counts (never one field against the other's old value).
 * @throws ORPCError CONFLICT with the sidebar's existing duplicate-name copy when the name path is taken.
 * @example await assertSharedCategoryRules(tx, user.id, { type: 'create', name: 'Work', parentId: null })
 */
async function assertSharedCategoryRules(
  tx: CategoryTransaction,
  userId: number,
  action: CategoryAction<number>,
  renamedTo?: string,
): Promise<void> {
  const stored = await tx
    .select({
      id: categoryTable.id,
      name: categoryTable.name,
      isDefault: categoryTable.isDefault,
      parentId: categoryTable.parentId,
    })
    .from(categoryTable)
    .where(eq(categoryTable.userId, userId))
  const rows =
    renamedTo === undefined || action.type !== 'reparent'
      ? stored
      : stored.map((row) =>
          row.id === action.id ? { ...row, name: renamedTo } : row,
        )
  const verdict = validateCategoryAction(rows, action)
  if (!verdict.ok && verdict.reason === 'name-taken-local') {
    const name =
      action.type === 'create' || action.type === 'rename'
        ? action.name
        : (rows.find((row) => row.id === (action as { id: number }).id)?.name ??
          '')
    const parentId =
      action.type === 'create' || action.type === 'reparent'
        ? action.parentId
        : (rows.find((row) => row.id === action.id)?.parentId ?? null)
    throw new ORPCError('CONFLICT', {
      message: categoryNameConflictMessage(
        normalizeCategoryName(name),
        parentId,
      ),
    })
  }
}

/** Creates a root or child for picker/manager requests; inherits the parent's color only when the caller omits color.
 * @example await orpcClient.category.create({ name: 'CoreLive', parentId: 1 })
 */
export const createCategory = authMiddleware
  .input(CreateCategorySchema)
  .output(CategorySchema)
  .handler(async ({ input, context }) => {
    try {
      const category = await runTransaction(async (tx) => {
        await lockCategoryOwner(tx, context.user.id)
        const parentId = input.parentId ?? null
        const parent = await validateCategoryParent(
          tx,
          context.user.id,
          parentId,
        )
        const name = normalizeCategoryName(input.name)
        await assertSharedCategoryRules(tx, context.user.id, {
          type: 'create',
          name,
          parentId,
        })
        return requireRow(
          await tx
            .insert(categoryTable)
            .values({
              name,
              color: input.color ?? parent?.color ?? 'blue',
              parentId,
              userId: context.user.id,
            })
            .returning(),
          'category.insert',
        )
      })
      return category as Category
    } catch (error) {
      if (isPgError(error, PG_UNIQUE_VIOLATION))
        throw new ORPCError('CONFLICT', {
          message: categoryNameConflictMessage(
            input.name,
            input.parentId ?? null,
          ),
        })
      if (error instanceof ORPCError) throw error
      log.error({ error }, 'Error in createCategory')
      throw new ORPCError('INTERNAL_SERVER_ERROR', {
        message: 'Failed to create category',
        cause: error,
      })
    }
  })

/**
 * Stops a change or an Undo when the category is not as the person saw it, because somebody has gone on with it.
 * {@link updateCategory} and {@link deleteCategory} call it with the owner locked, so nothing can come in between.
 * @param expected - What the person saw, or what the change to take back had written. An old page sends nothing.
 * @throws `CONFLICT` with the reason {@link CATEGORY_CHANGED_SINCE}.
 * @example refuseLateChange(existing, { name: 'Jobs' })
 */
function refuseLateChange(
  existing: Pick<
    typeof categoryTable.$inferSelect,
    'name' | 'color' | 'parentId'
  >,
  expected: z.infer<typeof UpdateCategorySchema> = {},
): void {
  const { name, color, parentId } = expected
  const isAsExpected =
    // In the form that the names are saved in, or an accent typed in two parts would never be the same.
    (name === undefined || normalizeCategoryName(name) === existing.name) &&
    (color === undefined || color === existing.color) &&
    (parentId === undefined || parentId === existing.parentId)
  if (!isAsExpected)
    throw new ORPCError('CONFLICT', {
      message:
        'This category was changed somewhere else meanwhile. Cancel, and open it again.',
      data: { reason: CATEGORY_CHANGED_SINCE },
    })
}

/** Updates metadata or moves a category from the manager while preserving IDs and all entry/draft identities.
 * @example await orpcClient.category.update({ id: 3, data: { parentId: null } })
 */
export const updateCategory = authMiddleware
  .input(
    z.object({
      id: z.number().int().positive(),
      data: UpdateCategorySchema,
      /** What the person saw before the change, or what an Undo takes back. When something else stands there by now, nothing is changed. */
      expected: UpdateCategorySchema.optional(),
    }),
  )
  .output(CategorySchema)
  .handler(async ({ input, context }) => {
    let conflictCategory: { name: string; parentId: number | null } | undefined
    try {
      const category = await runTransaction(async (tx) => {
        const { id } = input
        // NFC-normalize once so the compare/write path matches the desktop validator (EA11a).
        const data = {
          ...input.data,
          ...(input.data.name === undefined
            ? {}
            : { name: normalizeCategoryName(input.data.name) }),
        }
        await lockCategoryOwner(tx, context.user.id)
        const existing = await findOwnedCategory(context.user.id, id, tx)
        if (!existing)
          throw new ORPCError('NOT_FOUND', { message: 'Category not found' })
        refuseLateChange(existing, input.expected)
        // Preserve the effective name and parent from this locked ownership read for accurate conflict copy.
        conflictCategory = {
          name: data.name ?? existing.name,
          parentId:
            data.parentId === undefined ? existing.parentId : data.parentId,
        }
        if (
          existing.isDefault &&
          data.name !== undefined &&
          data.name !== existing.name
        )
          throw new ORPCError('FORBIDDEN', {
            message: "The default category can't be renamed",
          })
        if (
          existing.isDefault &&
          data.parentId !== undefined &&
          data.parentId !== null
        )
          throw new ORPCError('FORBIDDEN', {
            message: 'The default category must remain a main category',
          })
        if (data.parentId !== undefined)
          await validateCategoryParent(tx, context.user.id, data.parentId, id)
        // Judge only real changes so a no-op resubmit of the same name or parent never self-conflicts.
        const renamed = data.name !== undefined && data.name !== existing.name
        const moved =
          data.parentId !== undefined && data.parentId !== existing.parentId
        if (moved)
          // A combined edit is judged once, as the move with the new name already applied.
          await assertSharedCategoryRules(
            tx,
            context.user.id,
            { type: 'reparent', id, parentId: data.parentId ?? null },
            renamed ? data.name : undefined,
          )
        else if (renamed)
          await assertSharedCategoryRules(tx, context.user.id, {
            type: 'rename',
            id,
            name: data.name ?? existing.name,
          })
        // Empty edits preserve updatedAt and avoid Drizzle's empty SET error.
        if (Object.values(data).every((value) => value === undefined))
          return existing
        return requireRow(
          await tx
            .update(categoryTable)
            .set(data)
            .where(
              and(
                eq(categoryTable.id, id),
                eq(categoryTable.userId, context.user.id),
              ),
            )
            .returning(),
          'category.update',
        )
      })
      return category as Category
    } catch (error) {
      if (isPgError(error, PG_UNIQUE_VIOLATION) && conflictCategory)
        throw new ORPCError('CONFLICT', {
          message: categoryNameConflictMessage(
            conflictCategory.name,
            conflictCategory.parentId,
          ),
        })
      if (error instanceof ORPCError) throw error
      log.error({ error }, 'Error in updateCategory')
      throw new ORPCError('INTERNAL_SERVER_ERROR', {
        message: 'Failed to update category',
        cause: error,
      })
    }
  })

/**
 * Deletes one owned category inside the caller's locked transaction: promotes children, moves direct
 * records to the destination and commits the `CategoryDeletion` receipt.
 *
 * Shared by {@link deleteCategory} (web sidebar) and `category.syncApply` (desktop outbox) so both
 * paths keep one rescue semantics. The caller must already hold {@link lockCategoryOwner}.
 *
 * @param tx - Transaction that owns the account lock.
 * @param userId - Owner of the category.
 * @param id - Category to remove.
 * @param targetCategoryId - Destination; defaults to the parent, then the root default.
 * @returns The destination, the promoted child ids, and what `category.restore` needs for the way back.
 * @throws ORPCError NOT_FOUND/FORBIDDEN/BAD_REQUEST/CONFLICT for the web error contract.
 * @example await removeCategoryInTransaction(tx, user.id, 3, 1)
 */
export async function removeCategoryInTransaction(
  tx: CategoryTransaction,
  userId: number,
  id: number,
  targetCategoryId?: number,
) {
  const existing = await findOwnedCategory(userId, id, tx)
  if (!existing)
    throw new ORPCError('NOT_FOUND', {
      message: 'Category not found',
      data: { reason: CATEGORY_DELETE_NOT_FOUND_REASON.source },
    })
  if (existing.isDefault)
    throw new ORPCError('FORBIDDEN', {
      message: 'Cannot delete the default category',
    })
  const children = await tx
    .select()
    .from(categoryTable)
    .where(
      and(eq(categoryTable.userId, userId), eq(categoryTable.parentId, id)),
    )
    .orderBy(asc(categoryTable.id))
  let targetId = targetCategoryId ?? existing.parentId
  if (targetId === undefined || targetId === null) {
    // Repair a missing default without mistaking a child named General for the root.
    await tx
      .insert(categoryTable)
      .values({ ...DEFAULT_CATEGORY_SEED, userId })
      .onConflictDoNothing()
    const [general] = await tx
      .select()
      .from(categoryTable)
      .where(
        and(
          eq(categoryTable.userId, userId),
          eq(categoryTable.name, 'General'),
          isNull(categoryTable.parentId),
        ),
      )
      .limit(1)
    targetId = general?.id ?? null
  }
  if (targetId === id)
    throw new ORPCError('BAD_REQUEST', {
      message: 'Choose a different destination category',
    })
  if (!targetId || !(await findOwnedCategory(userId, targetId, tx)))
    throw new ORPCError('NOT_FOUND', {
      message: 'Destination category not found',
      data: { reason: CATEGORY_DELETE_NOT_FOUND_REASON.destination },
    })
  const roots = await tx
    .select({ id: categoryTable.id, name: categoryTable.name })
    .from(categoryTable)
    .where(
      and(eq(categoryTable.userId, userId), isNull(categoryTable.parentId)),
    )
  const conflicts = children.filter((child) =>
    roots.some((root) => root.id !== id && root.name === child.name),
  )
  if (conflicts.length)
    throw new ORPCError('CONFLICT', {
      message: `Rename these subcategories before deleting their main category: ${conflicts.map((child) => child.name).join(', ')}`,
    })
  // Free the departing root's name before immediate uniqueness checks promote its same-named child.
  if (children.some((child) => child.name === existing.name)) {
    // The ID makes this name unique; its length exceeds the API's 30-character name limit.
    await tx
      .update(categoryTable)
      .set({ name: `__corelive_internal_deleting_category_${id}__` })
      .where(and(eq(categoryTable.id, id), eq(categoryTable.userId, userId)))
  }
  // Children retain their IDs; only the removed parent's direct records move.
  if (children.length)
    await tx
      .update(categoryTable)
      .set({ parentId: null })
      .where(
        and(eq(categoryTable.userId, userId), eq(categoryTable.parentId, id)),
      )
  const movedTodos = await tx
    .update(todoTable)
    .set({ categoryId: targetId, updatedAt: sql`${todoTable.updatedAt}` })
    .where(and(eq(todoTable.userId, userId), eq(todoTable.categoryId, id)))
    .returning({ id: todoTable.id, completed: todoTable.completed })
  const movedLines = await tx
    .update(completedTable)
    .set({
      categoryId: targetId,
      updatedAt: sql`${completedTable.updatedAt}`,
    })
    .where(
      and(eq(completedTable.userId, userId), eq(completedTable.categoryId, id)),
    )
    .returning({ id: completedTable.id, archived: completedTable.archived })
  // Changing a sync-owned projection invalidates offline expected revisions atomically.
  const movedStates = await tx
    .update(completionSyncStateTable)
    .set({
      categoryId: targetId,
      revision: sql`${completionSyncStateTable.revision} + 1`,
    })
    .where(
      and(
        eq(completionSyncStateTable.userId, userId),
        eq(completionSyncStateTable.categoryId, id),
        eq(completionSyncStateTable.cancelled, false),
      ),
    )
    .returning({
      lineId: completionSyncStateTable.completedId,
      revision: completionSyncStateTable.revision,
    })
  const revisionByLine = new Map(
    movedStates.map(({ lineId, revision }) => [lineId, revision]),
  )
  // The foreign key empties their link to the category in a moment.
  const startedSkills = await tx
    .select({ id: skillNodeTable.id })
    .from(skillNodeTable)
    .where(eq(skillNodeTable.categoryId, id))
  // The receipt commits with deletion, preserving the chosen destination for other hosts.
  const receipt = requireRow(
    await tx
      .insert(categoryDeletionTable)
      .values({ userId, sourceId: id, destinationId: targetId })
      .returning({ id: categoryDeletionTable.id }),
    'category.delete.receipt',
  )
  requireRow(
    await tx
      .delete(categoryTable)
      .where(and(eq(categoryTable.id, id), eq(categoryTable.userId, userId)))
      .returning({ id: categoryTable.id }),
    'category.delete',
  )
  return {
    success: true as const,
    movedToCategoryId: targetId,
    promotedCategoryIds: children.map((child) => child.id),
    deleted: {
      receiptId: receipt.id,
      id,
      name: existing.name,
      // The column takes any text, so an old row can hold another color. It comes back blue, like the
      // default, because a color that the list does not know would hide every category.
      color: CategoryColorSchema.catch('blue').parse(existing.color),
      parentId: existing.parentId,
      createdAt: existing.createdAt,
      destinationId: targetId,
      childIds: children.map((child) => child.id),
      skillIds: startedSkills.map((skill) => skill.id),
      todoIds: movedTodos.map((todo) => todo.id),
      lines: movedLines.map((line): [number, number | null] => [
        line.id,
        revisionByLine.get(line.id) ?? null,
      ]),
      // The same rules as the number in the sidebar.
      lineCount:
        movedLines.filter((line) => !line.archived).length +
        movedTodos.filter((todo) => todo.completed).length,
    } satisfies DeletedCategory,
  }
}

/** Whether a category of a person has lines, tasks of an old app or subcategories by now.
 * @example await isInUse(tx, user.id, 9) // => false right after it was created
 */
async function isInUse(
  tx: CategoryTransaction,
  userId: number,
  id: number,
): Promise<boolean> {
  // One after the other: a transaction has one connection.
  return (
    (await tx.$count(
      completedTable,
      and(eq(completedTable.userId, userId), eq(completedTable.categoryId, id)),
    )) > 0 ||
    (await tx.$count(
      todoTable,
      and(eq(todoTable.userId, userId), eq(todoTable.categoryId, id)),
    )) > 0 ||
    (await tx.$count(
      categoryTable,
      and(eq(categoryTable.userId, userId), eq(categoryTable.parentId, id)),
    )) > 0
  )
}

/** Deletes only classification: manager requests atomically promote children and transfer direct records without changing their timestamps.
 * @example await orpcClient.category.delete({ id: 3, targetCategoryId: 1 })
 */
export const deleteCategory = authMiddleware
  .input(
    z.object({
      id: z.number().int().positive(),
      targetCategoryId: z.number().int().positive().optional(),
      /** The Undo of a new category names what the creation made. It goes only while it is still that, with nothing in it. */
      expected: UpdateCategorySchema.optional(),
    }),
  )
  .output(
    z.object({
      success: z.literal(true),
      movedToCategoryId: z.number().int().positive(),
      promotedCategoryIds: z.array(z.number().int().positive()),
      deleted: DeletedCategorySchema,
    }),
  )
  .handler(async ({ input, context }) => {
    try {
      return await runTransaction(async (tx) => {
        await lockCategoryOwner(tx, context.user.id)
        if (input.expected) {
          const existing = await findOwnedCategory(
            context.user.id,
            input.id,
            tx,
          )
          if (!existing)
            throw new ORPCError('NOT_FOUND', { message: 'Category not found' })
          refuseLateChange(existing, input.expected)
          if (await isInUse(tx, context.user.id, input.id))
            throw new ORPCError('CONFLICT', {
              message: 'The category is in use by now',
              data: { reason: CATEGORY_CHANGED_SINCE },
            })
        }
        return removeCategoryInTransaction(
          tx,
          context.user.id,
          input.id,
          input.targetCategoryId,
        )
      })
    } catch (error) {
      // A duplicate deletion receipt is distinct from a promoted category name collision.
      if (
        isPgError(error, PG_UNIQUE_VIOLATION, 'CategoryDeletion_sourceId_key')
      )
        throw new ORPCError('CONFLICT', {
          message: 'This category deletion was already recorded',
        })
      if (isPgError(error, PG_UNIQUE_VIOLATION))
        throw new ORPCError('CONFLICT', {
          message:
            'A promoted subcategory conflicts with an existing main category',
        })
      if (error instanceof ORPCError) throw error
      log.error({ error }, 'Error in deleteCategory')
      throw new ORPCError('INTERNAL_SERVER_ERROR', {
        message: 'Failed to delete category',
        cause: error,
      })
    }
  })
