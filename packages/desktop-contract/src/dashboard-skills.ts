/**
 * What the agents' tools for skills in CoreLive for Mac ask for.
 *
 * EXP+ has replaced Skill Tree, and the server refuses these calls (`refuseSkillTree`). This file goes
 * with the tools.
 *
 * @module dashboard-skills
 */
import { z } from 'zod'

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
const UnassignedPoolSchema = z.array(UnassignedPoolItemSchema)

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

/** A single NodeAssignment row, returned by assign/unassign. */
export const NodeAssignmentSchema = AssignmentRowSchema
