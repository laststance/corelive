/**
 * Category Schema
 *
 * Zod schemas for validating category data used in oRPC procedures.
 * Categories allow users to organize their todos by color-coded groups.
 *
 * @module server/schemas/category
 */
import { CategoryColorSchema } from '@corelive/desktop-contract/category'
import { z } from 'zod'

export {
  CATEGORY_COLORS,
  DEFAULT_CATEGORY_SEED,
  CategoryListResponseSchema,
  type CategoryWithCount,
  CategorySchema,
  type Category,
  type CategoryColor,
} from '@corelive/desktop-contract/category'

/**
 * Machine-readable reasons carried in `ORPCError.data.reason` when
 * `category.delete` answers `NOT_FOUND`, so the manager dialog can tell a
 * vanished source from a vanished destination without parsing messages.
 * Raised by {@link deleteCategory}; read by the category manager UI.
 * @example
 * throw new ORPCError('NOT_FOUND', { data: { reason: CATEGORY_DELETE_NOT_FOUND_REASON.source } })
 */
export const CATEGORY_DELETE_NOT_FOUND_REASON = {
  source: 'CATEGORY_NOT_FOUND',
  destination: 'DESTINATION_NOT_FOUND',
} as const

/** Union of the `data.reason` values `category.delete` attaches to `NOT_FOUND`. */
export type CategoryDeleteNotFoundReason =
  (typeof CATEGORY_DELETE_NOT_FOUND_REASON)[keyof typeof CATEGORY_DELETE_NOT_FOUND_REASON]

/**
 * Schema for creating a new category.
 * @param name - Category display name (1-30 chars)
 * @param color - One of the predefined color options (defaults to 'blue')
 */
export const CreateCategorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(30),
  color: CategoryColorSchema.optional(),
  parentId: z.number().int().positive().nullable().optional(),
})

/**
 * Schema for updating an existing category.
 * All fields are optional for partial updates.
 */
export const UpdateCategorySchema = z.object({
  name: z.string().trim().min(1).max(30).optional(),
  parentId: z.number().int().positive().nullable().optional(),
  color: CategoryColorSchema.optional(),
})

/**
 * Why a change or an Undo was refused, in `ORPCError.data.reason` of a `CONFLICT`: the category is not as the
 * person saw it, because another tab or a Mac has gone on with it. An Undo is then over for good.
 */
export const CATEGORY_CHANGED_SINCE = 'CATEGORY_CHANGED_SINCE'

const IdSchema = z.number().int().positive()

/**
 * What a deletion took apart: the category, and which rows left it.
 *
 * `category.delete` answers with it, the browser keeps it beside its Undo, and `category.restore` takes it
 * back. The server trusts no id in it: each row has to belong to the person and has to be where the
 * deletion put it.
 */
export const DeletedCategorySchema = z.object({
  /** Names this very deletion. A category can be deleted, come back and be deleted again. */
  receiptId: IdSchema,
  id: IdSchema,
  name: z.string().trim().min(1).max(30),
  color: CategoryColorSchema,
  parentId: IdSchema.nullable(),
  /** Decides the place in the list. */
  createdAt: z.date(),
  destinationId: IdSchema,
  childIds: z.array(IdSchema),
  /** Always empty. The server of the version before refuses an Undo without it, and the browser would throw it away. */
  skillIds: z.array(IdSchema).optional(),
  todoIds: z.array(IdSchema),
  /** Finished lines, each with the revision that the deletion gave it. A line that no Mac sent has none. */
  lines: z.array(z.tuple([IdSchema, IdSchema.nullable()])),
  /** How many of its lines a person sees in the Journal. */
  lineCount: z.number().int().nonnegative(),
})
export type DeletedCategory = z.infer<typeof DeletedCategorySchema>

/** What `category.restore` has done. */
export const RestoredCategorySchema = z.object({
  /** "Work 2" when another category has the old name by now. */
  name: z.string(),
  /** How many lines of the Journal are in it again. */
  lineCount: z.number().int().nonnegative(),
  /** The lines that are in it again, with their new revisions, for the steps of Undo before this one. */
  lines: DeletedCategorySchema.shape.lines,
})
export type RestoredCategory = z.infer<typeof RestoredCategorySchema>
