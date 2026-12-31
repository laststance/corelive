import { and, eq, sql } from 'drizzle-orm'

import { completedTable, nodeAssignmentTable, todoTable } from '@/db/schema'

import type { SkillTransaction } from './skillTree'

/*
 * What a skill can hold: finished lines from the Mac, and tasks of the old web list. `skillTree.ts` and
 * `skillTreeLines.ts` put both into skills with the functions here.
 */

/** When a line was finished, as the journal shows it. */
export const finishedAt =
  sql<Date>`COALESCE(${completedTable.completedAt}, ${completedTable.createdAt})`.mapWith(
    completedTable.createdAt,
  )

/** Rows of one insert. Each binds three values, and Postgres takes 65,535 of them in a statement. */
export const INSERT_CHUNK = 5_000

/**
 * Reads lines and tasks of one account and locks them, so an undo on a Mac waits until they have their
 * skill, and then takes both away. {@link sortLines} and `restoreSkill` put them into a skill.
 * @param ids - What to look for. Ids of another account, undone lines and open tasks are left out.
 * @returns What an assignment needs to know about each.
 * @example await lockSources(tx, 7, { completedIds: [42], todoIds: [] })
 */
export async function lockSources(
  tx: SkillTransaction,
  userId: number,
  { completedIds, todoIds }: { completedIds: number[]; todoIds: number[] },
) {
  const lines = await tx
    .select({
      completedId: completedTable.id,
      todoText: completedTable.title,
      completedAt: finishedAt,
    })
    .from(completedTable)
    .where(
      and(
        // One bound value each; Postgres takes no more than 65,535 of them in one statement.
        sql`${completedTable.id} = ANY(${sql.param(completedIds)}::int[])`,
        eq(completedTable.userId, userId),
        eq(completedTable.archived, false),
      ),
    )
    .for('key share')
  const tasks = await tx
    .select({ todoId: todoTable.id, todoText: todoTable.text })
    .from(todoTable)
    .where(
      and(
        sql`${todoTable.id} = ANY(${sql.param(todoIds)}::int[])`,
        eq(todoTable.userId, userId),
        eq(todoTable.completed, true),
      ),
    )
    .for('key share')
  return [
    ...lines.map((line) => ({ ...line, todoId: null })),
    ...tasks.map((task) => ({ ...task, completedId: null, completedAt: null })),
  ]
}

/**
 * Puts locked lines and tasks into a skill. What has a skill by now stays there: that choice is newer.
 * @param sources - What {@link lockSources} found.
 * @returns The new assignments, with the day of each line.
 * @example await assignSources(tx, 3, await lockSources(tx, userId, input))
 */
export async function assignSources(
  tx: SkillTransaction,
  nodeId: number,
  sources: Awaited<ReturnType<typeof lockSources>>,
) {
  const finished = new Map(
    sources.map(({ completedId, completedAt }) => [completedId, completedAt]),
  )
  const assignments: (typeof nodeAssignmentTable.$inferSelect & {
    completedAt: Date | null
  })[] = []
  for (let start = 0; start < sources.length; start += INSERT_CHUNK) {
    const rows = await tx
      .insert(nodeAssignmentTable)
      .values(
        sources
          .slice(start, start + INSERT_CHUNK)
          .map(({ completedId, todoId, todoText }) => ({
            nodeId,
            completedId,
            todoId,
            todoText,
          })),
      )
      .onConflictDoNothing()
      .returning()
    for (const row of rows)
      assignments.push({
        ...row,
        completedAt: finished.get(row.completedId) ?? null,
      })
  }
  return assignments
}
