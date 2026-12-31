import { z } from 'zod'

/** The longest skill name; the form on the page uses it too. */
export const SKILL_NAME_MAX_LENGTH = 30

/**
 * Coerces a DB/JSON date value to a Date. oRPC wire format hands us strings
 * after JSON round-trip; the database layer hands us Dates directly. This accepts either.
 *
 * For string inputs we require a strict ISO-8601 UTC datetime (the format
 * `Date.prototype.toJSON()` produces — always `Z`-suffixed), so garbage like
 * `'not-a-date'` is rejected at the schema boundary instead of sneaking
 * through as an `Invalid Date`.
 */
const dateLike = z.union([
  z.date(),
  z
    .string()
    .datetime()
    .transform((val) => new Date(val)),
])

/**
 * A single NodeAssignment row. todoId is nullable once the source Todo is gone.
 *
 * `completedId` and `completedAt` came later and are optional, because CoreLive for Mac v0.33.0 reads
 * this shape too. To it a line from the Mac looks like a task whose source is gone: readable, and out
 * of reach for `assignTask` and `unassignTask`.
 */
const AssignmentRowSchema = z.object({
  id: z.number().int().positive(),
  nodeId: z.number().int().positive(),
  todoId: z.number().int().positive().nullable(),
  /** The finished line from CoreLive for Mac that stands behind it, if it is one. */
  completedId: z.number().int().positive().nullish(),
  /** When the work was finished; null when its source is gone. */
  completedAt: dateLike.nullish(),
  todoText: z.string(),
  createdAt: dateLike,
})

/** A skill node with its assignments. Maps to the SkillNode row + NodeAssignment[]. */
const SkillNodeSchema = z.object({
  id: z.number().int().positive(),
  skillTreeId: z.number().int().positive(),
  name: z.string(),
  description: z.string().nullable(),
  icon: z.string().nullable(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  assignments: z.array(AssignmentRowSchema),
})

/** An edge between two skill nodes. */
const NodeEdgeSchema = z.object({
  id: z.number().int().positive(),
  skillTreeId: z.number().int().positive(),
  fromNodeId: z.number().int().positive(),
  toNodeId: z.number().int().positive(),
})

/** What a removal took away. {@link RestoreSkillInputSchema} brings exactly this back. */
const RemovedSkillSchema = z.strictObject({
  name: z.string(),
  /** The skill it stood in, or null. */
  parentId: z.number().int().positive().nullable(),
  /** Skills that stood in it. */
  insideIds: z.array(z.number().int().positive()),
  /** Finished lines and old web tasks that it held. */
  completedIds: z.array(z.number().int().positive()),
  todoIds: z.array(z.number().int().positive()),
  /** The category that it started from, so that its lines find it again. */
  categoryId: z.number().int().positive().optional(),
})
export type RemovedSkill = z.infer<typeof RemovedSkillSchema>
/** Brings a removed skill back. */
export const RestoreSkillInputSchema = RemovedSkillSchema

/** The full tree response from `getMyTree`. */
export const SkillTreeSchema = z.object({
  id: z.number().int().positive(),
  userId: z.number().int().positive(),
  name: z.string(),
  templateKey: z.string().nullable(),
  nodes: z.array(SkillNodeSchema),
  edges: z.array(NodeEdgeSchema),
  createdAt: dateLike,
  updatedAt: dateLike,
  /** Only in the answer to a removal. */
  removed: RemovedSkillSchema.optional(),
})

/**
 * A single entry in the unassigned-task pool. The skill tree only needs id +
 * text, so we return a narrowed shape rather than the full TodoSchema. This
 * avoids dragging PII (notes, categoryId, userId) into the skill tree cache
 * and into the localStorage persister.
 */
const UnassignedPoolItemSchema = z.object({
  id: z.number().int().positive(),
  text: z.string(),
})
export const UnassignedPoolSchema = z.array(UnassignedPoolItemSchema)

const UNASSIGNED_POOL_PAGE_SIZE_MAX = 100

const UnassignedPoolCursorSchema = z.strictObject({
  updatedAt: z.iso.datetime({ precision: 3 }),
  id: z.number().int().positive().max(2_147_483_647),
})

/** Lists a bounded slice of eligible tasks, with the previous page's last task as the boundary. */
export const UnassignedPoolPageInputSchema = z.strictObject({
  pageSize: z
    .number()
    .int()
    .min(1)
    .max(UNASSIGNED_POOL_PAGE_SIZE_MAX)
    .default(50),
  cursor: UnassignedPoolCursorSchema.optional(),
})

/** The next cursor is null when this is the last page. */
export const UnassignedPoolPageSchema = z.strictObject({
  tasks: UnassignedPoolSchema.max(UNASSIGNED_POOL_PAGE_SIZE_MAX),
  nextCursor: UnassignedPoolCursorSchema.nullable(),
})

/** Input for assign/unassign mutations. */
export const AssignTaskInputSchema = z.object({
  nodeId: z.number().int().positive(),
  todoId: z.number().int().positive(),
})

/** A skill's name, as long as a category's: a tree starts with the categories. */
const SkillNameSchema = z.string().trim().min(1).max(SKILL_NAME_MAX_LENGTH)

/** Input for adding a skill, on its own or below another one. */
export const AddSkillInputSchema = z.object({
  name: SkillNameSchema,
  parentId: z.number().int().positive().optional(),
})

/**
 * Input for renaming a skill, and for moving it into another one. What is left out stays; a `parentId` of
 * null lets it stand on its own.
 */
export const RenameSkillInputSchema = z.object({
  nodeId: z.number().int().positive(),
  name: SkillNameSchema.optional(),
  parentId: z.number().int().positive().nullable().optional(),
  /** What an undo takes back. When the skill has another name or place by now, nothing changes. */
  expected: z
    .strictObject({
      name: z.string().optional(),
      parentId: z.number().int().positive().nullable().optional(),
    })
    .optional(),
})

/** Input for removing a skill. Without `takeOutLines` a skill that holds something is refused. */
export const RemoveSkillInputSchema = z.object({
  nodeId: z.number().int().positive(),
  takeOutLines: z.boolean().default(false),
  /** The undo of adding it: removes it only while it has this name and place, and nothing inside. */
  onlyAsAdded: z
    .strictObject({
      name: z.string(),
      parentId: z.number().int().positive().nullable(),
    })
    .optional(),
})

/** The undo of making skills from the categories: removes exactly these, while nothing was done with them. */
export const ClearStartedSkillsInputSchema = z.strictObject({
  nodeIds: z.array(z.number().int().positive()).min(1),
})

/** A single NodeAssignment row, returned by assign/unassign. */
export const NodeAssignmentSchema = AssignmentRowSchema
export type SkillNode = z.infer<typeof SkillNodeSchema>
export type NodeEdge = z.infer<typeof NodeEdgeSchema>

/** The most lines that one request sorts; the page sends more in several requests. */
export const SORT_LINES_MAX = 100

const UnsortedLinesCursorSchema = z.strictObject({
  completedAt: z.iso.datetime({ precision: 3 }),
  id: z.number().int().positive().max(2_147_483_647),
})

/** Lists finished lines from CoreLive for Mac that no skill holds yet, newest first. */
export const UnsortedLinesInputSchema = z.strictObject({
  search: z.string().trim().max(200).optional(),
  pageSize: z.number().int().min(1).max(SORT_LINES_MAX).default(50),
  cursor: UnsortedLinesCursorSchema.optional(),
})

const UnsortedLineSchema = z.object({
  id: z.number().int().positive(),
  title: z.string(),
  completedAt: dateLike,
  /** The path of its category, such as "Work / Client site". */
  category: z.string(),
})

/** One page; `total` counts every line that matches the search. */
export const UnsortedLinesSchema = z.object({
  lines: z.array(UnsortedLineSchema),
  total: z.number().int().min(0),
  nextCursor: UnsortedLinesCursorSchema.nullable(),
})

/** Puts finished lines and old web tasks that have no skill into one. */
export const SortLinesInputSchema = z
  .strictObject({
    nodeId: z.number().int().positive(),
    completedIds: z.array(z.number().int().positive()).max(SORT_LINES_MAX),
    todoIds: z
      .array(z.number().int().positive())
      .max(SORT_LINES_MAX)
      .default([]),
  })
  .refine(
    ({ completedIds, todoIds }) => completedIds.length + todoIds.length > 0,
  )

/**
 * Assignments of the caller's tree. There is no upper limit: an answer that is refused for its length
 * after the lines were sorted would take the way back with it.
 */
const AssignmentIdsSchema = z.array(z.number().int().positive())

/** Answer of sorting everything by category. */
export const SortByCategoryResultSchema = z.object({
  assignmentIds: AssignmentIdsSchema,
  /** Skills that got at least one line. */
  skillCount: z.number().int().min(0),
  /** Lines whose category has no skill of the same name, and the names of these categories. */
  leftCount: z.number().int().min(0),
  leftCategories: z.array(z.string()),
})

/** Takes lines and tasks out of their skills. */
export const TakeOutInputSchema = z.strictObject({
  assignmentIds: AssignmentIdsSchema.min(1),
})
/** The assignments that are gone; another tab can have taken one out before. */
export const TakeOutResultSchema = z.object({
  assignmentIds: AssignmentIdsSchema,
})

/** Moves lines and tasks to another skill. */
export const MoveAssignmentsInputSchema = z.strictObject({
  assignmentIds: AssignmentIdsSchema.min(1),
  nodeId: z.number().int().positive(),
})
export const NodeAssignmentsSchema = z.array(NodeAssignmentSchema)
