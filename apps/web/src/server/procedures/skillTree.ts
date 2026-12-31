import { ORPCError } from '@orpc/server'
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  type SQL,
  isNull,
  lt,
  notExists,
  or,
  sql,
} from 'drizzle-orm'

import { db } from '@/db'
import { PG_FOREIGN_KEY_VIOLATION, PG_UNIQUE_VIOLATION } from '@/db/constants'
import { isPgError } from '@/db/isPgError'
import { requireRow } from '@/db/requireRow'
import {
  nodeAssignmentTable,
  nodeEdgeTable,
  skillNodeTable,
  skillTreeTable,
  todoTable,
} from '@/db/schema'
import { runTransaction } from '@/db/transaction'
import { createModuleLogger } from '@/lib/logger'
import { normalizeSkillName } from '@/server/normalizeSkillName'
import { findFreePlace, SKILL_LIMIT } from '@/server/skillPlaces'
import {
  convertTemplateTree,
  OLD_TEMPLATE_KEY,
  SKILL_TREE_NAME,
  startSkillNodes,
} from '@/server/startSkillTree'

import { authMiddleware } from '../middleware/auth'
import {
  AddSkillInputSchema,
  AssignTaskInputSchema,
  NodeAssignmentSchema,
  RemoveSkillInputSchema,
  RenameSkillInputSchema,
  SkillTreeSchema,
  UnassignedPoolPageInputSchema,
  UnassignedPoolPageSchema,
  UnassignedPoolSchema,
} from '../schemas/skillTree'

const log = createModuleLogger('skillTree')

/**
 * Anything that can run relational queries: the shared {@link db} or a transaction handle.
 * Lets one query definition serve both `getMyTree` reads and the in-transaction post-import re-fetch.
 */
type RelationalQueryExecutor = Pick<typeof db, 'query'>

/**
 * Reads one skill tree with its nodes (+ live assignments) and edges.
 *
 * Explicit `orderBy` id ascending on every relation keeps SVG DOM order and
 * keyboard focus order deterministic across environments. Without it, Postgres
 * is free to hand back rows in any order (typically insertion order, but not
 * guaranteed), which makes the tab-through experience drift between environments.
 *
 * The assignment filter surfaces orphaned rows (`todoId IS NULL`) as well as
 * assignments whose source todo is still completed — orphans are the frozen XP
 * receipts left behind when a user deletes a completed task.
 *
 * @param executor - {@link db} or a transaction handle.
 * @param treeCondition - `WHERE` predicate selecting the tree (by owner or by id).
 * @returns The tree with nested `nodes[].assignments` and `edges`, or `undefined` when none matches.
 * @example
 * await findTreeWithRelations(db, eq(skillTreeTable.userId, 7))
 */
function findTreeWithRelations(
  executor: RelationalQueryExecutor,
  treeCondition: SQL,
) {
  return executor.query.skillTreeTable.findFirst({
    where: treeCondition,
    with: {
      nodes: {
        orderBy: (nodes, { asc }) => [asc(nodes.id)],
        with: {
          assignments: {
            where: (assignments) =>
              or(
                isNull(assignments.todoId),
                // Correlated on this assignment's todo, so Postgres probes the todo by primary key
                // instead of first collecting every completed todo of every user.
                exists(
                  db
                    .select({ one: sql`1` })
                    .from(todoTable)
                    .where(
                      and(
                        eq(todoTable.id, assignments.todoId),
                        eq(todoTable.completed, true),
                      ),
                    ),
                ),
              ),
            orderBy: (assignments, { asc }) => [asc(assignments.id)],
          },
        },
      },
      edges: {
        orderBy: (edges, { asc }) => [asc(edges.id)],
      },
    },
  })
}

/** Reads a tree that this transaction has just written.
 * @param tx - The transaction that wrote it.
 * @param treeId - The tree.
 * @returns The tree in the form every procedure answers with.
 * @throws when the tree is gone, which rolls the transaction back.
 * @example return readWrittenTree(tx, tree.id)
 */
async function readWrittenTree(tx: RelationalQueryExecutor, treeId: number) {
  const tree = await findTreeWithRelations(tx, eq(skillTreeTable.id, treeId))
  if (!tree) throw new Error('skillTree re-fetch matched no row')
  return tree
}

/**
 * Creates a person's tree from their categories; see {@link startSkillNodes}.
 *
 * @param userId - The user's database ID (not Clerk ID).
 * @returns The newly created tree with nodes, edges, and empty assignment arrays.
 * @example await createTree(context.user.id)
 */
async function createTree(userId: number) {
  return runTransaction(async (tx) => {
    const tree = requireRow(
      await tx
        .insert(skillTreeTable)
        .values({ userId, name: SKILL_TREE_NAME, templateKey: null })
        .returning(),
      'skillTree.insert',
    )
    await startSkillNodes(tx, tree, [])
    return readWrittenTree(tx, tree.id)
  })
}

/**
 * Ensures the given nodeId and todoId both belong to the user, and (when
 * required) that the todo is completed. Throws `NOT_FOUND` for missing rows
 * — matches the error shape used by todo.ts / category.ts so clients can
 * consistently handle missing-resource cases.
 *
 * @param userId - The user's database ID (not Clerk ID).
 * @param nodeId - Skill node ID to verify ownership of.
 * @param todoId - Todo ID to verify ownership of.
 * @param requireCompleted - When true (default for assignTask), reject
 *   incomplete todos. XP must only be granted for completed work.
 */
async function assertOwnership(
  userId: number,
  nodeId: number,
  todoId: number,
  { requireCompleted }: { requireCompleted: boolean },
) {
  const [[node], [todo]] = await Promise.all([
    db
      .select({ id: skillNodeTable.id })
      .from(skillNodeTable)
      .innerJoin(
        skillTreeTable,
        eq(skillNodeTable.skillTreeId, skillTreeTable.id),
      )
      .where(
        and(eq(skillNodeTable.id, nodeId), eq(skillTreeTable.userId, userId)),
      )
      .limit(1),
    db
      .select({
        id: todoTable.id,
        text: todoTable.text,
        completed: todoTable.completed,
      })
      .from(todoTable)
      .where(
        and(
          eq(todoTable.id, todoId),
          eq(todoTable.userId, userId),
          // `and()` drops `undefined`, so the completed filter is opt-in.
          requireCompleted ? eq(todoTable.completed, true) : undefined,
        ),
      )
      .limit(1),
  ])
  if (!node) {
    throw new ORPCError('NOT_FOUND', {
      message: 'Skill node not found',
    })
  }
  if (!todo) {
    throw new ORPCError('NOT_FOUND', {
      message: requireCompleted ? 'Completed todo not found' : 'Todo not found',
    })
  }
  return { todo }
}

/**
 * Fetches the user's skill tree. The first visit creates it from the user's categories, and a tree
 * with the old fixed skills is turned into the user's own once.
 * If a concurrent request already created the tree (unique violation on
 * the `userId` unique index), re-query and return the winner.
 *
 * @returns The tree with nested nodes (+ assignments) and edges.
 */
export const getMyTree = authMiddleware
  .output(SkillTreeSchema)
  .handler(async ({ context }) => {
    try {
      let tree = await findTreeWithRelations(
        db,
        eq(skillTreeTable.userId, context.user.id),
      )
      if (!tree) {
        try {
          tree = await createTree(context.user.id)
        } catch (error) {
          // Unique violation: a concurrent request already created the
          // tree. Re-query for the winning tree and return
          // that — the user never sees the race.
          if (isPgError(error, PG_UNIQUE_VIOLATION)) {
            const winner = await findTreeWithRelations(
              db,
              eq(skillTreeTable.userId, context.user.id),
            )
            if (!winner) throw error
            tree = winner
          } else {
            throw error
          }
        }
      }
      if (tree.templateKey === OLD_TEMPLATE_KEY)
        return await runTransaction(async (tx) =>
          readWrittenTree(tx, (await lockTree(tx, context.user.id)).id),
        )
      return tree
    } catch (error) {
      if (error instanceof ORPCError) throw error
      log.error({ error }, 'Error in getMyTree')
      throw new ORPCError('INTERNAL_SERVER_ERROR', {
        message: 'Failed to fetch skill tree',
        cause: error,
      })
    }
  })

/** Shares the eligibility rules between the Dashboard and paged tool queries.
 * @example query.where(unassignedPoolFilter(userId))
 */
function unassignedPoolFilter(userId: number) {
  return and(
    eq(todoTable.userId, userId),
    eq(todoTable.completed, true),
    notExists(
      db
        .select({ one: sql`1` })
        .from(nodeAssignmentTable)
        .where(eq(nodeAssignmentTable.todoId, todoTable.id)),
    ),
  )
}

const unassignedPoolOrder = [desc(todoTable.updatedAt), asc(todoTable.id)]

/**
 * Lists completed Todos the user has not yet assigned to any skill node.
 * Returns a narrow `{id, text}` shape — the skill tree UI doesn't need the
 * rest of the Todo (notes, categoryId, userId, timestamps) and dragging those
 * fields into the localStorage cache leaks PII across skill-tree sessions.
 *
 * @returns Array of unassigned completed Todos, newest first.
 */
export const getUnassignedPool = authMiddleware
  .output(UnassignedPoolSchema)
  .handler(async ({ context }) => {
    try {
      return await db
        .select({ id: todoTable.id, text: todoTable.text })
        .from(todoTable)
        .where(unassignedPoolFilter(context.user.id))
        .orderBy(...unassignedPoolOrder)
    } catch (error) {
      if (error instanceof ORPCError) throw error
      log.error({ error }, 'Error in getUnassignedPool')
      throw new ORPCError('INTERNAL_SERVER_ERROR', {
        message: 'Failed to fetch unassigned pool',
        cause: error,
      })
    }
  })

/**
 * Reads one authenticated page for local MCP clients; a cursor remains usable if its task leaves the pool.
 * @example await call(getUnassignedPoolPage, { pageSize: 25 }, session)
 */
export const getUnassignedPoolPage = authMiddleware
  .input(UnassignedPoolPageInputSchema)
  .output(UnassignedPoolPageSchema)
  .handler(async ({ context, input }) => {
    try {
      let after: SQL | undefined
      if (input.cursor) {
        const updatedAt = new Date(input.cursor.updatedAt)
        // The ID follows ascending order only when two tasks share the same timestamp.
        after = or(
          lt(todoTable.updatedAt, updatedAt),
          and(
            eq(todoTable.updatedAt, updatedAt),
            gt(todoTable.id, input.cursor.id),
          ),
        )
      }
      const rows = await db
        .select({
          id: todoTable.id,
          text: todoTable.text,
          updatedAt: todoTable.updatedAt,
        })
        .from(todoTable)
        .where(and(unassignedPoolFilter(context.user.id), after))
        .orderBy(...unassignedPoolOrder)
        .limit(input.pageSize + 1)
      const page = rows.slice(0, input.pageSize)
      const last = page.at(-1)
      return {
        tasks: page.map(({ id, text }) => ({ id, text })),
        nextCursor:
          rows.length > input.pageSize && last
            ? { id: last.id, updatedAt: last.updatedAt.toISOString() }
            : null,
      }
    } catch (error) {
      if (error instanceof ORPCError) throw error
      log.error({ error }, 'Error in getUnassignedPoolPage')
      throw new ORPCError('INTERNAL_SERVER_ERROR', {
        message: 'Failed to fetch unassigned pool page',
        cause: error,
      })
    }
  })

/**
 * Assigns a completed Todo to a skill node. If the todo is already assigned
 * to another node, the assignment is moved (delete-then-create inside a
 * transaction). Enforces:
 *   - The todo is completed (prevents XP inflation via "complete → assign →
 *     uncomplete → recomplete" loop).
 *   - One assignment per todo globally (unique index on `todoId`).
 *
 * @param input.nodeId - Target skill node ID.
 * @param input.todoId - Completed Todo ID to assign.
 * @returns The new NodeAssignment row (with snapshot text).
 */
export const assignTask = authMiddleware
  .input(AssignTaskInputSchema)
  .output(NodeAssignmentSchema)
  .handler(async ({ input, context }) => {
    const { todo } = await assertOwnership(
      context.user.id,
      input.nodeId,
      input.todoId,
      { requireCompleted: true },
    )

    try {
      return await runTransaction(async (tx) => {
        // Delete any existing assignment for this todo (supports move between
        // nodes). The unique index on todoId would otherwise reject the insert.
        await tx
          .delete(nodeAssignmentTable)
          .where(eq(nodeAssignmentTable.todoId, input.todoId))
        return requireRow(
          await tx
            .insert(nodeAssignmentTable)
            .values({
              nodeId: input.nodeId,
              todoId: input.todoId,
              todoText: todo.text,
            })
            .returning(),
          'nodeAssignment.insert',
        )
      })
    } catch (error) {
      if (error instanceof ORPCError) throw error
      // A foreign-key violation happens if the todo is deleted between
      // assertOwnership and the transaction insert (TOCTOU). A unique
      // violation on the todoId index happens when two concurrent
      // `assignTask` calls both pass `assertOwnership`, both run the delete,
      // and then the loser races past the deleted row into the insert.
      // Translate both to NOT_FOUND so the client converges on a single
      // consistent final assignment instead of surfacing a 500 for the loser
      // of a harmless race.
      if (
        isPgError(error, PG_UNIQUE_VIOLATION) ||
        isPgError(error, PG_FOREIGN_KEY_VIOLATION)
      ) {
        throw new ORPCError('NOT_FOUND', {
          message: 'Todo no longer exists',
        })
      }
      log.error({ error }, 'Error in assignTask')
      throw new ORPCError('INTERNAL_SERVER_ERROR', {
        message: 'Failed to assign task',
        cause: error,
      })
    }
  })

/**
 * Removes the assignment of a Todo from a skill node.
 *
 * Only targets live (non-orphaned) assignments: orphaned rows (`todoId = null`
 * left behind when a completed todo is deleted) are intentionally frozen XP
 * receipts and are unreachable through this mutation by design — the
 * `AssignTaskInputSchema` requires a positive integer `todoId`, and the
 * unique index on `todoId` means `todoId` identifies at most one row.
 *
 * Verifies the found row's `nodeId` matches `input.nodeId` so the API is
 * honest about what it targets: a caller that passes a wrong `nodeId` gets
 * `null` back instead of silently unassigning whatever row happens to hold
 * the todo. `assertOwnership` still guards against cross-user abuse.
 *
 * @param input.nodeId - Node ID the caller believes holds the assignment.
 * @param input.todoId - Todo ID to unassign.
 * @returns The deleted NodeAssignment row, or `null` when no matching
 *   assignment exists (already unassigned, nodeId mismatch, or the row was
 *   removed by a concurrent call).
 */
export const unassignTask = authMiddleware
  .input(AssignTaskInputSchema)
  .output(NodeAssignmentSchema.nullable())
  .handler(async ({ input, context }) => {
    await assertOwnership(context.user.id, input.nodeId, input.todoId, {
      requireCompleted: false,
    })
    try {
      // Verify the assignment actually belongs to the node the caller named.
      // `todoId` is globally unique (unique index), so this is a
      // single-row lookup. If the row exists but points at a different
      // node, return null — the caller's mental model is out of sync and
      // `onSettled` query invalidation will rebase their optimistic state.
      const [existing] = await db
        .select()
        .from(nodeAssignmentTable)
        .where(eq(nodeAssignmentTable.todoId, input.todoId))
        .limit(1)
      if (!existing || existing.nodeId !== input.nodeId) {
        return null
      }
      // The node is part of the condition, not only of the read above: a concurrent assign may have
      // moved the todo to another node since, and that new assignment must survive this call.
      const [deleted] = await db
        .delete(nodeAssignmentTable)
        .where(
          and(
            eq(nodeAssignmentTable.todoId, input.todoId),
            eq(nodeAssignmentTable.nodeId, input.nodeId),
          ),
        )
        .returning()
      // A concurrent call won the race between our read and this delete (it
      // unassigned the todo or moved it to another node) — already-gone is OK,
      // return null so the client can reconcile.
      return deleted ?? null
    } catch (error) {
      if (error instanceof ORPCError) throw error
      log.error({ error }, 'Error in unassignTask')
      throw new ORPCError('INTERNAL_SERVER_ERROR', {
        message: 'Failed to unassign task',
        cause: error,
      })
    }
  })

/**
 * Locks a person's tree until the transaction ends, and turns an old one into their own first.
 *
 * {@link getMyTree} calls it for a tree with the old fixed skills. {@link changeSkills} calls it
 * always: a page can still show an old tree from its cache, and a skill added there would go with
 * the untouched ones at the next read.
 * @param tx - The transaction.
 * @param userId - The person's database ID.
 * @param changedSkillId - The skill to change, which an old tree then keeps.
 * @returns The locked tree.
 * @throws `NOT_FOUND` for an account without a tree.
 * @example const tree = await lockTree(tx, context.user.id)
 */
async function lockTree(
  tx: SkillTransaction,
  userId: number,
  changedSkillId?: number,
) {
  const [tree] = await tx
    .select()
    .from(skillTreeTable)
    .where(eq(skillTreeTable.userId, userId))
    .for('update')
  if (!tree)
    throw new ORPCError('NOT_FOUND', { message: 'Skill Tree not found' })
  // Another tab can have done it while this one waited for the lock.
  if (tree.templateKey === OLD_TEMPLATE_KEY)
    await convertTemplateTree(tx, tree, changedSkillId)
  return tree
}

/** The skills of a tree whose row is locked, so names and places cannot change meanwhile. */
interface LockedTree {
  id: number
  skills: { id: number; name: string; x: number; y: number }[]
}
type SkillTransaction = Parameters<Parameters<typeof runTransaction>[0]>[0]

/**
 * Changes the skills of the caller's tree in one transaction, one change per person at a time.
 *
 * {@link addSkill}, {@link renameSkill} and {@link removeSkill} differ only in what they do inside.
 * @param action - What the log calls the change when it fails.
 * @param userId - The caller's database ID.
 * @param change - The change; a refusal it throws reaches the caller and nothing is saved.
 * @param changedSkillId - The skill it is about, unless it is a new one.
 * @returns The whole tree after the change.
 * @throws `NOT_FOUND` for an account without a tree.
 * @example return changeSkills('addSkill', context.user.id, async (tx, tree) => { ... })
 */
async function changeSkills(
  action: string,
  userId: number,
  change: (tx: SkillTransaction, tree: LockedTree) => Promise<void>,
  changedSkillId?: number,
) {
  try {
    return await runTransaction(async (tx) => {
      const tree = await lockTree(tx, userId, changedSkillId)
      const skills = await tx
        .select({
          id: skillNodeTable.id,
          name: skillNodeTable.name,
          x: skillNodeTable.x,
          y: skillNodeTable.y,
        })
        .from(skillNodeTable)
        .where(eq(skillNodeTable.skillTreeId, tree.id))
        .orderBy(asc(skillNodeTable.id))
      await change(tx, { id: tree.id, skills })
      return readWrittenTree(tx, tree.id)
    })
  } catch (error) {
    if (error instanceof ORPCError) throw error
    log.error({ error }, `Error in ${action}`)
    throw new ORPCError('INTERNAL_SERVER_ERROR', {
      message: 'Failed to change skills',
      cause: error,
    })
  }
}

/** Refuses a name that another skill of the tree has, in whatever letters.
 * @param tree - The locked tree.
 * @param name - The wanted name.
 * @param ownId - The skill that is being renamed; it may keep its name.
 * @throws `CONFLICT` with the name as it is stored.
 * @example refuseTakenName(tree, 'git')
 */
function refuseTakenName(tree: LockedTree, name: string, ownId?: number): void {
  const taken = tree.skills.find(
    (skill) =>
      skill.id !== ownId &&
      normalizeSkillName(skill.name) === normalizeSkillName(name),
  )
  if (taken)
    throw new ORPCError('CONFLICT', {
      message: `There's already a skill called "${taken.name}".`,
    })
}

/** Refuses a skill that is not in the caller's tree.
 * @throws `NOT_FOUND`, also for a skill of another account.
 * @example refuseForeignSkill(tree, input.nodeId)
 */
function refuseForeignSkill(tree: LockedTree, nodeId: number): void {
  if (!tree.skills.some(({ id }) => id === nodeId))
    throw new ORPCError('NOT_FOUND', { message: 'Skill not found' })
}

/**
 * Adds one skill in the first free place of the caller's tree.
 * @param input.name - Its name, not used by another skill of the tree.
 * @returns The whole tree.
 */
export const addSkill = authMiddleware
  .input(AddSkillInputSchema)
  .output(SkillTreeSchema)
  .handler(async ({ input, context }) =>
    changeSkills('addSkill', context.user.id, async (tx, tree) => {
      refuseTakenName(tree, input.name)
      const place = findFreePlace(tree.skills)
      if (!place)
        throw new ORPCError('CONFLICT', {
          message: `There's room for ${SKILL_LIMIT} skills. Remove one to add another.`,
        })
      await tx
        .insert(skillNodeTable)
        .values({ skillTreeId: tree.id, name: input.name, ...place })
    }),
  )

/**
 * Renames one skill of the caller's tree; its tasks and its place stay.
 * @param input.nodeId - The skill.
 * @param input.name - Its new name.
 * @returns The whole tree.
 */
export const renameSkill = authMiddleware
  .input(RenameSkillInputSchema)
  .output(SkillTreeSchema)
  .handler(async ({ input, context }) =>
    changeSkills(
      'renameSkill',
      context.user.id,
      async (tx, tree) => {
        refuseForeignSkill(tree, input.nodeId)
        refuseTakenName(tree, input.name, input.nodeId)
        await tx
          .update(skillNodeTable)
          .set({ name: input.name })
          .where(eq(skillNodeTable.id, input.nodeId))
      },
      input.nodeId,
    ),
  )

/**
 * Removes one skill without tasks from the caller's tree. The others stay where they are.
 * @param input.nodeId - The skill.
 * @returns The whole tree.
 */
export const removeSkill = authMiddleware
  .input(RemoveSkillInputSchema)
  .output(SkillTreeSchema)
  .handler(async ({ input, context }) =>
    changeSkills(
      'removeSkill',
      context.user.id,
      async (tx, tree) => {
        refuseForeignSkill(tree, input.nodeId)
        // Waits for a task that is being assigned here, and makes the next one fail instead of vanish.
        await tx
          .select({ id: skillNodeTable.id })
          .from(skillNodeTable)
          .where(eq(skillNodeTable.id, input.nodeId))
          .for('update')
        const [task] = await tx
          .select({ id: nodeAssignmentTable.id })
          .from(nodeAssignmentTable)
          .where(eq(nodeAssignmentTable.nodeId, input.nodeId))
          .limit(1)
        if (task)
          throw new ORPCError('CONFLICT', {
            message: 'Move its tasks to another skill first.',
          })
        // Lines first: their foreign keys do not cascade.
        await tx
          .delete(nodeEdgeTable)
          .where(
            or(
              eq(nodeEdgeTable.fromNodeId, input.nodeId),
              eq(nodeEdgeTable.toNodeId, input.nodeId),
            ),
          )
        await tx
          .delete(skillNodeTable)
          .where(eq(skillNodeTable.id, input.nodeId))
      },
      input.nodeId,
    ),
  )
