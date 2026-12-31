import { ORPCError } from '@orpc/server'
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  lt,
  notExists,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'

import { db } from '@/db'
import {
  categoryTable,
  completedTable,
  nodeAssignmentTable,
  nodeEdgeTable,
  skillNodeTable,
  todoTable,
} from '@/db/schema'
import { runTransaction } from '@/db/transaction'
import { createModuleLogger } from '@/lib/logger'
import { getCompletionCategoryPath } from '@/lib/rollupCategoryTotals'
import { normalizeSkillName } from '@/server/normalizeSkillName'

import { authMiddleware } from '../middleware/auth'
import {
  MoveAssignmentsInputSchema,
  NodeAssignmentsSchema,
  SortByCategoryResultSchema,
  SortLinesInputSchema,
  TakeOutInputSchema,
  TakeOutResultSchema,
  UnsortedLinesInputSchema,
  UnsortedLinesSchema,
} from '../schemas/skillTree'

import {
  hasLiveSource,
  lockTree,
  type SkillTransaction,
  unassignedPoolFilter,
} from './skillTree'
import {
  assignSources,
  finishedAt,
  INSERT_CHUNK,
  lockSources,
} from './skillTreeSources'

/*
 * Finished lines from CoreLive for Mac in the Skill Tree.
 *
 * They have procedures of their own. `getUnassignedPoolPage`, `assignTask` and `unassignTask` speak
 * about the ids of old web tasks, the released Mac app calls them, and a line can have the same number
 * as a task.
 */

const log = createModuleLogger('skillTreeLines')

/** Runs one change of a person's tree at a time and reports a failure without the reason of the database.
 * @param action - What the log calls the change.
 * @param userId - The caller's database ID.
 * @param change - The change; a refusal it throws reaches the caller and nothing is saved.
 * @throws `NOT_FOUND` for an account without a tree.
 * @example return changeLines('sortLines', context.user.id, async (tx, treeId) => { ... })
 */
async function changeLines<Result>(
  action: string,
  userId: number,
  change: (tx: SkillTransaction, treeId: number) => Promise<Result>,
): Promise<Result> {
  try {
    return await runTransaction(async (tx) =>
      change(tx, (await lockTree(tx, userId)).id),
    )
  } catch (error) {
    if (error instanceof ORPCError) throw error
    log.error({ error }, `Error in ${action}`)
    throw new ORPCError('INTERNAL_SERVER_ERROR', {
      message: 'Failed to change the Skill Tree',
      cause: error,
    })
  }
}

/** Refuses a skill of another tree. Its row stays locked, so it cannot be removed meanwhile.
 * @throws `NOT_FOUND`, also for a skill of another account.
 * @example await lockSkill(tx, treeId, input.nodeId)
 */
async function lockSkill(
  tx: SkillTransaction,
  treeId: number,
  nodeId: number,
): Promise<void> {
  const [skill] = await tx
    .select({ id: skillNodeTable.id })
    .from(skillNodeTable)
    .where(
      and(
        eq(skillNodeTable.id, nodeId),
        eq(skillNodeTable.skillTreeId, treeId),
      ),
    )
    .for('update')
  if (!skill) throw new ORPCError('NOT_FOUND', { message: 'Skill not found' })
}

/** Matches the assignments of one tree, so an id of another account changes nothing.
 * @example tx.delete(nodeAssignmentTable).where(isInTree(treeId))
 */
const isInTree = (treeId: number): SQL =>
  inArray(
    nodeAssignmentTable.nodeId,
    db
      .select({ id: skillNodeTable.id })
      .from(skillNodeTable)
      .where(eq(skillNodeTable.skillTreeId, treeId)),
  )

/** Matches the lines of the journal that no skill holds.
 * @example db.select().from(completedTable).where(isUnsortedLine(userId))
 */
const isUnsortedLine = (userId: number): SQL | undefined =>
  and(
    eq(completedTable.userId, userId),
    eq(completedTable.archived, false),
    notExists(
      db
        .select({ one: sql`1` })
        .from(nodeAssignmentTable)
        .where(eq(nodeAssignmentTable.completedId, completedTable.id)),
    ),
  )

/**
 * Lists finished lines from the Mac that no skill holds, newest first. The Skill Tree page calls it.
 *
 * @param input.search - Text that the line or the path of its category must have; `%` and `_` are letters like any other.
 * @param input.cursor - The last line of the page before. It stays usable when that line gets a skill.
 * @returns One page, with the number of all matching lines.
 * @example await call(listUnsortedLines, { search: 'milk' }, session)
 */
export const listUnsortedLines = authMiddleware
  .input(UnsortedLinesInputSchema)
  .output(UnsortedLinesSchema)
  .handler(async ({ context, input: { search, cursor, pageSize } }) => {
    const parentTable = alias(categoryTable, 'parentCategory')
    const matches = and(
      isUnsortedLine(context.user.id),
      search
        ? // The page shows the category below each line, so its name is found too.
          sql`(strpos(lower(${completedTable.title}), lower(${search})) > 0 OR strpos(lower(CONCAT_WS(' / ', ${parentTable.name}, ${categoryTable.name})), lower(${search})) > 0)`
        : undefined,
    )
    try {
      const [rows, [all]] = await Promise.all([
        db
          .select({
            id: completedTable.id,
            title: completedTable.title,
            completedAt: finishedAt,
            category: categoryTable.name,
            parent: parentTable.name,
          })
          .from(completedTable)
          .innerJoin(
            categoryTable,
            eq(categoryTable.id, completedTable.categoryId),
          )
          .leftJoin(parentTable, eq(parentTable.id, categoryTable.parentId))
          .where(
            and(
              matches,
              cursor
                ? or(
                    // Text and not a Date, which the driver would shift by the time zone of the server.
                    sql`${finishedAt} < ${cursor.completedAt}::timestamp`,
                    and(
                      sql`${finishedAt} = ${cursor.completedAt}::timestamp`,
                      lt(completedTable.id, cursor.id),
                    ),
                  )
                : undefined,
            ),
          )
          .orderBy(desc(finishedAt), desc(completedTable.id))
          .limit(pageSize + 1),
        db
          .select({ total: count() })
          .from(completedTable)
          .innerJoin(
            categoryTable,
            eq(categoryTable.id, completedTable.categoryId),
          )
          .leftJoin(parentTable, eq(parentTable.id, categoryTable.parentId))
          .where(matches),
      ])
      const page = rows.slice(0, pageSize)
      const last = page.at(-1)
      return {
        lines: page.map(({ id, title, completedAt, category, parent }) => ({
          id,
          title,
          completedAt,
          category: getCompletionCategoryPath({
            name: category,
            parent: parent === null ? null : { name: parent },
          }),
        })),
        total: all?.total ?? 0,
        nextCursor:
          rows.length > pageSize && last
            ? { id: last.id, completedAt: last.completedAt.toISOString() }
            : null,
      }
    } catch (error) {
      log.error({ error }, 'Error in listUnsortedLines')
      throw new ORPCError('INTERNAL_SERVER_ERROR', {
        message: 'Failed to fetch the lines without a skill',
        cause: error,
      })
    }
  })

/**
 * Puts finished lines and old web tasks without a skill into one.
 *
 * A page can be a moment old. A line that was undone meanwhile is left out, and so is one that another tab
 * or the Mac has given a skill: that choice is newer. {@link moveAssignments} takes a line from one skill
 * to another. The page sends tasks here only to put back what it took out; `assignTask` adds new ones.
 * @param input.nodeId - The skill.
 * @param input.completedIds - The lines.
 * @param input.todoIds - The tasks.
 * @returns The assignments that this call made.
 * @throws `NOT_FOUND` for a skill of another account.
 * @example await call(sortLines, { nodeId: 3, completedIds: [42, 57] }, session)
 */
export const sortLines = authMiddleware
  .input(SortLinesInputSchema)
  .output(NodeAssignmentsSchema)
  .handler(async ({ context, input: { nodeId, completedIds, todoIds } }) =>
    changeLines('sortLines', context.user.id, async (tx, treeId) => {
      await lockSkill(tx, treeId, nodeId)
      const sources = await lockSources(tx, context.user.id, {
        completedIds,
        todoIds,
      })
      return assignSources(tx, nodeId, sources)
    }),
  )

/**
 * Finds the skill that stands for each category. {@link sortByCategory} asks it once for all lines.
 *
 * "Work / Meetings" and "Home / Meetings" are two categories, but a tree has each name once. The skill
 * belongs to the one whose parent it stands below. The other one, and a category without a skill of its
 * name, use the skill of their parent, so no line lands in a part of the tree where it does not belong.
 * @returns The skill of each category that has one.
 * @example matchSkills(categories, skills, edges).get(12) // => 3
 */
function matchSkills(
  categories: { id: number; name: string; parentId: number | null }[],
  skills: { id: number; name: string }[],
  edges: { fromNodeId: number; toNodeId: number }[],
): Map<number | null, number> {
  const skillByName = new Map(
    skills.map((skill) => [normalizeSkillName(skill.name), skill]),
  )
  const parentOf = new Map(
    edges.map(({ fromNodeId, toNodeId }) => [toNodeId, fromNodeId]),
  )
  const rootNames = new Set(
    categories
      .filter(({ parentId }) => parentId === null)
      .map(({ name }) => normalizeSkillName(name)),
  )
  const matches = new Map<number | null, number>()
  for (const category of categories) {
    if (category.parentId !== null) continue
    const skill = skillByName.get(normalizeSkillName(category.name))
    if (skill) matches.set(category.id, skill.id)
  }
  const children = categories.filter(({ parentId }) => parentId !== null)
  const matchesOfChildren = new Map<number, number>()
  for (const category of children) {
    const name = normalizeSkillName(category.name)
    const skill = skillByName.get(name)
    const parentSkill = matches.get(category.parentId)
    const skillAbove = skill && parentOf.get(skill.id)
    const namesakes = children.filter(
      (other) => normalizeSkillName(other.name) === name,
    )
    const isInParent = skillAbove !== undefined && skillAbove === parentSkill
    const isOwn =
      skill !== undefined &&
      (isInParent ||
        (!rootNames.has(name) &&
          // Without a second category of this name, a person can put the skill anywhere, or rename the one above.
          (namesakes.length === 1 ||
            // A skill that was added by hand stands in no other one, and then only its name counts.
            skillAbove === undefined ||
            // The skill above has another name now: only the category that lost its parent in this way fits.
            (parentSkill === undefined &&
              !namesakes.some(
                ({ parentId }) => matches.get(parentId) === skillAbove,
              )))))
    const match = isOwn ? skill.id : parentSkill
    if (match !== undefined) matchesOfChildren.set(category.id, match)
  }
  return new Map([...matches, ...matchesOfChildren])
}

/**
 * Puts every line and old task without a skill into the skill with the name of its category.
 *
 * Skills start as a copy of the categories, so for most people this sorts everything with one press.
 * A category without such a skill uses the skill of its parent.
 * @returns The new assignments, so that the page can take exactly these back, and which lines stay.
 * @example await call(sortByCategory, undefined, session) // => { assignmentIds: [81, 82], skillCount: 2, leftCount: 0, leftCategories: [] }
 */
export const sortByCategory = authMiddleware
  .output(SortByCategoryResultSchema)
  .handler(async ({ context }) => {
    const userId = context.user.id
    return changeLines('sortByCategory', userId, async (tx, treeId) => {
      const skills = await tx
        .select({ id: skillNodeTable.id, name: skillNodeTable.name })
        .from(skillNodeTable)
        .where(eq(skillNodeTable.skillTreeId, treeId))
      const categories = await tx
        .select({
          id: categoryTable.id,
          name: categoryTable.name,
          parentId: categoryTable.parentId,
        })
        .from(categoryTable)
        .where(eq(categoryTable.userId, userId))
      const edges = await tx
        .select({
          fromNodeId: nodeEdgeTable.fromNodeId,
          toNodeId: nodeEdgeTable.toNodeId,
        })
        .from(nodeEdgeTable)
        .where(eq(nodeEdgeTable.skillTreeId, treeId))
      const skillByCategory = matchSkills(categories, skills, edges)

      // The locks let an undo on a Mac wait until its line has a skill, and then take both away.
      const lines = await tx
        .select({
          completedId: completedTable.id,
          todoText: completedTable.title,
          categoryId: completedTable.categoryId,
        })
        .from(completedTable)
        .where(isUnsortedLine(userId))
        .orderBy(asc(completedTable.id))
        .for('key share')
      const tasks = await tx
        .select({
          todoId: todoTable.id,
          todoText: todoTable.text,
          categoryId: todoTable.categoryId,
        })
        .from(todoTable)
        .where(unassignedPoolFilter(userId))
        .orderBy(asc(todoTable.id))
        .for('key share')
      const unsorted = [...lines, ...tasks]
      const sorted = unsorted.flatMap(({ categoryId, ...source }) => {
        const nodeId = skillByCategory.get(categoryId)
        return nodeId === undefined ? [] : [{ nodeId, ...source }]
      })
      const leftCategories = categories
        .filter(
          ({ id }) =>
            !skillByCategory.has(id) &&
            unsorted.some(({ categoryId }) => categoryId === id),
        )
        .map(({ name }) => name)

      const assignmentIds: number[] = []
      const filledSkills = new Set<number>()
      for (let start = 0; start < sorted.length; start += INSERT_CHUNK) {
        const rows = await tx
          .insert(nodeAssignmentTable)
          .values(sorted.slice(start, start + INSERT_CHUNK))
          // Another tab can have sorted the same line a moment ago.
          .onConflictDoNothing()
          .returning({
            id: nodeAssignmentTable.id,
            nodeId: nodeAssignmentTable.nodeId,
          })
        for (const { id, nodeId } of rows) {
          assignmentIds.push(id)
          filledSkills.add(nodeId)
        }
      }
      return {
        assignmentIds,
        skillCount: filledSkills.size,
        leftCount: unsorted.length - sorted.length,
        leftCategories,
      }
    })
  })

/**
 * Takes lines and tasks out of their skills. They are in the list without a skill again.
 *
 * A task whose source is gone stays, because nothing else remembers it.
 * @param input.assignmentIds - Assignments of the caller's tree; others are ignored.
 * @returns The assignments that are gone, so an undo puts back exactly these.
 * @example await call(takeOut, { assignmentIds: [81] }, session) // => { assignmentIds: [81] }
 */
export const takeOut = authMiddleware
  .input(TakeOutInputSchema)
  .output(TakeOutResultSchema)
  .handler(async ({ context, input }) =>
    changeLines('takeOut', context.user.id, async (tx, treeId) => {
      const rows = await tx
        .delete(nodeAssignmentTable)
        .where(
          and(isOneOf(input.assignmentIds), isInTree(treeId), hasLiveSource()),
        )
        .returning({ id: nodeAssignmentTable.id })
      return { assignmentIds: rows.map(({ id }) => id) }
    }),
  )

/** Matches ids with one bound value; Postgres takes no more than 65,535 of them in one statement.
 * @example tx.select().from(nodeAssignmentTable).where(isOneOf([81, 82]))
 */
const isOneOf = (assignmentIds: number[]): SQL =>
  sql`${nodeAssignmentTable.id} = ANY(${sql.param(assignmentIds)}::int[])`

/**
 * Moves lines and tasks to another skill of the same tree, also a task whose source is gone.
 *
 * A moved entry gets a new number, as with `assignTask`. An undo that is pressed later in another tab names
 * the old one, and so it cannot take away what was moved since.
 * @param input.assignmentIds - Assignments of the caller's tree; others are ignored.
 * @param input.nodeId - The skill that gets them.
 * @returns The moved assignments.
 * @throws `NOT_FOUND` for a skill of another account.
 * @example await call(moveAssignments, { assignmentIds: [81], nodeId: 4 }, session)
 */
export const moveAssignments = authMiddleware
  .input(MoveAssignmentsInputSchema)
  .output(NodeAssignmentsSchema)
  .handler(async ({ context, input }) =>
    changeLines('moveAssignments', context.user.id, async (tx, treeId) => {
      await lockSkill(tx, treeId, input.nodeId)
      return tx
        .update(nodeAssignmentTable)
        .set({
          id: sql`nextval(pg_get_serial_sequence('"NodeAssignment"', 'id'))`,
          nodeId: input.nodeId,
        })
        .where(and(isOneOf(input.assignmentIds), isInTree(treeId)))
        .returning()
    }),
  )
