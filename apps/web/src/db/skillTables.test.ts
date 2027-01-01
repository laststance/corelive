// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { call } from '@orpc/server'
import { eq } from 'drizzle-orm'
import { afterEach, expect, test, vi } from 'vitest'

import { db } from '@/db'
import {
  categoryTable,
  completedTable,
  nodeAssignmentTable,
  skillNodeTable,
  skillTreeTable,
  todoTable,
  userTable,
} from '@/db/schema'
import { createCategory, deleteCategory } from '@/server/procedures/category'
import { describeIfDb } from '@/server/procedures/describeIfDb'

vi.setConfig({ testTimeout: 30_000 })

// Value: protects=what the tables of the former Skill Tree hold until they are counted and dropped; fails_when=a row
// gets lost, or one line counts twice, while no code of the app looks at them any more; no_claim=a screen or an answer.

const owners: string[] = []

/** Makes an account with the category Work, and a skill that started from it. */
async function createAccount() {
  const clerkId = `test_skill_tables_${randomUUID()}`
  owners.push(clerkId)
  const options = {
    context: { headers: new Headers({ Authorization: `Bearer ${clerkId}` }) },
  }
  const work = await call(createCategory, { name: 'Work' }, options)
  const [tree] = await db
    .insert(skillTreeTable)
    .values({ userId: work.userId, name: 'Earlier tree' })
    .returning({ id: skillTreeTable.id })
  const [skill] = await db
    .insert(skillNodeTable)
    .values({
      skillTreeId: tree!.id,
      categoryId: work.id,
      name: 'Work',
      x: 0,
      y: 0,
    })
    .returning({ id: skillNodeTable.id })
  return { options, work, skillId: skill!.id }
}

/** Finishes a line in Work. */
async function finishLine({
  work,
}: Awaited<ReturnType<typeof createAccount>>): Promise<number> {
  const [line] = await db
    .insert(completedTable)
    .values({
      userId: work.userId,
      categoryId: work.id,
      title: 'Fix the menu',
      completedAt: new Date('2026-12-30T03:00:00.000Z'),
    })
    .returning({ id: completedTable.id })
  return line!.id
}

afterEach(async () => {
  for (const clerkId of owners.splice(0)) {
    const [user] = await db
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.clerkId, clerkId))
    if (!user) continue
    await db.delete(completedTable).where(eq(completedTable.userId, user.id))
    await db.delete(todoTable).where(eq(todoTable.userId, user.id))
    await db.delete(categoryTable).where(eq(categoryTable.userId, user.id))
    await db.delete(userTable).where(eq(userTable.id, user.id))
  }
})

describeIfDb('the tables of the former Skill Tree (real PostgreSQL)', () => {
  test('an assignment never stands for a task and a line at once', async () => {
    // Arrange
    const account = await createAccount()
    const { work, skillId } = account
    const [todo] = await db
      .insert(todoTable)
      .values({
        text: 'Old web task',
        completed: true,
        userId: work.userId,
        categoryId: work.id,
      })
      .returning({ id: todoTable.id })

    // Act
    const both = db.insert(nodeAssignmentTable).values({
      nodeId: skillId,
      todoId: todo!.id,
      completedId: await finishLine(account),
      todoText: 'Both',
    })

    // Assert
    await expect(both).rejects.toThrow()
    expect(
      await db
        .select()
        .from(nodeAssignmentTable)
        .where(eq(nodeAssignmentTable.nodeId, skillId)),
    ).toEqual([])
  })

  test('a line that is undone takes its assignment along, and an old task leaves its text', async () => {
    // Arrange
    const account = await createAccount()
    const { work, skillId } = account
    const lineId = await finishLine(account)
    const [todo] = await db
      .insert(todoTable)
      .values({
        text: 'Old web task',
        completed: true,
        userId: work.userId,
        categoryId: work.id,
      })
      .returning({ id: todoTable.id })
    await db.insert(nodeAssignmentTable).values([
      { nodeId: skillId, completedId: lineId, todoText: 'Fix the menu' },
      { nodeId: skillId, todoId: todo!.id, todoText: 'Old web task' },
    ])

    // Act
    await db.delete(completedTable).where(eq(completedTable.id, lineId))
    await db.delete(todoTable).where(eq(todoTable.id, todo!.id))

    // Assert
    expect(
      await db
        .select({
          todoId: nodeAssignmentTable.todoId,
          completedId: nodeAssignmentTable.completedId,
          todoText: nodeAssignmentTable.todoText,
        })
        .from(nodeAssignmentTable)
        .where(eq(nodeAssignmentTable.nodeId, skillId)),
    ).toEqual([{ todoId: null, completedId: null, todoText: 'Old web task' }])
  })

  test('a skill outlives the category that it started from', async () => {
    // Arrange
    const { options, work, skillId } = await createAccount()

    // Act
    await call(deleteCategory, { id: work.id }, options)

    // Assert
    expect(
      await db
        .select({
          name: skillNodeTable.name,
          categoryId: skillNodeTable.categoryId,
        })
        .from(skillNodeTable)
        .where(eq(skillNodeTable.id, skillId)),
    ).toEqual([{ name: 'Work', categoryId: null }])
  })
})
