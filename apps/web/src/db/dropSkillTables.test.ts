// @vitest-environment node
import path from 'node:path'

import { sql } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { describeIfDb } from '@/server/procedures/describeIfDb'
import { createScratchDatabase } from '@/test/scratchDatabase'

import { categoryTable, completedTable, todoTable, userTable } from './schema'

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

const MIGRATIONS = readMigrationFiles({
  migrationsFolder: path.resolve('drizzle'),
})
/** The number of this migration, which is also how many come before it. */
const DROP = 11

// Value: protects=writing that stands only in the tables of Skill Tree; fails_when=the migration drops a table while such a text is in it, or stops although there is none; no_claim=what production holds, which the migration itself counts.
describeIfDb('the migration that drops the tables of Skill Tree', () => {
  let scratch: Awaited<ReturnType<typeof createScratchDatabase>>
  let userId: number
  let categoryId: number

  /** Runs the statements of one migration in one transaction, as drizzle-kit does. */
  const drop = async (): Promise<void> =>
    scratch.db.transaction(async (tx) => {
      for (const statement of MIGRATIONS[DROP]!.sql)
        await tx.execute(sql.raw(statement))
    })
  /** The tables of Skill Tree that are still there. */
  const readTables = async (): Promise<string[]> => {
    const { rows } = await scratch.db.execute<{ table_name: string }>(
      sql`SELECT table_name FROM information_schema.tables WHERE table_name IN ('NodeAssignment', 'NodeEdge', 'SkillNode', 'SkillTree') ORDER BY table_name`,
    )
    return rows.map((row) => row.table_name)
  }
  /** Puts a skill into the one tree of the account. */
  const addSkill = async (
    name: string,
    { templateKey = null as string | null, description = '' } = {},
  ): Promise<number> => {
    await scratch.db.execute(
      sql`INSERT INTO "SkillTree" ("userId", name, "templateKey", "updatedAt") VALUES (${userId}, 'Skill Tree', ${templateKey}, now()) ON CONFLICT DO NOTHING`,
    )
    const { rows } = await scratch.db.execute<{ id: number }>(
      sql`INSERT INTO "SkillNode" ("skillTreeId", name, description, x, y) SELECT id, ${name}, ${description}, 0, 0 FROM "SkillTree" WHERE "userId" = ${userId} RETURNING id`,
    )
    return rows[0]!.id
  }

  beforeEach(async () => {
    scratch = await createScratchDatabase({ firstMigrationOnly: true })
    for (const migration of MIGRATIONS.slice(1, DROP))
      for (const statement of migration.sql)
        await scratch.db.execute(sql.raw(statement))
    const [user] = await scratch.db
      .insert(userTable)
      .values({ clerkId: 'drop_skills' })
      .returning({ id: userTable.id })
    userId = user!.id
    const [category] = await scratch.db
      .insert(categoryTable)
      .values({ userId, name: 'Work' })
      .returning({ id: categoryTable.id })
    categoryId = category!.id
  })
  afterEach(async () => scratch.drop())

  test('drops all four when every text stands elsewhere too, and leaves all else as it was', async () => {
    // Arrange
    const [task] = await scratch.db
      .insert(todoTable)
      .values({ userId, categoryId, text: 'Old task', completed: true })
      .returning({ id: todoTable.id })
    const [line] = await scratch.db
      .insert(completedTable)
      .values({ userId, categoryId, title: 'Fix the menu' })
      .returning({ id: completedTable.id })
    const work = await addSkill('Work', {
      templateKey: 'backend-developer-core',
    })
    await addSkill('Docker')
    await scratch.db.execute(
      sql`INSERT INTO "NodeAssignment" ("nodeId", "completedId", "todoText") VALUES (${work}, ${line!.id}, 'Fix the menu')`,
    )
    await scratch.db.execute(
      sql`INSERT INTO "NodeAssignment" ("nodeId", "todoId", "todoText") VALUES (${work}, ${task!.id}, 'Old task')`,
    )
    await scratch.db.execute(
      sql`INSERT INTO "NodeAssignment" ("nodeId", "todoText") VALUES (${work}, '')`,
    )
    const readRest = async () => ({
      categories: await scratch.db.select().from(categoryTable),
      lines: await scratch.db.select().from(completedTable),
      tasks: await scratch.db.select().from(todoTable),
    })
    const before = await readRest()

    // Act
    await drop()

    // Assert
    expect(await readTables()).toEqual([])
    expect(before.lines).toMatchObject([{ title: 'Fix the menu' }])
    expect(before.tasks).toMatchObject([{ text: 'Old task' }])
    expect(await readRest()).toEqual(before)
  })

  test.each([
    [
      'a finished line whose task and line are both gone',
      async (): Promise<void> => {
        const work = await addSkill('Work')
        await scratch.db.execute(
          sql`INSERT INTO "NodeAssignment" ("nodeId", "todoText") VALUES (${work}, 'Only here')`,
        )
      },
      '1 texts of finished lines, 0 skills that a person wrote',
    ],
    [
      'the earlier words of a line that a person has changed since',
      async (): Promise<void> => {
        const work = await addSkill('Work')
        const [line] = await scratch.db
          .insert(completedTable)
          .values({ userId, categoryId, title: 'Final words' })
          .returning({ id: completedTable.id })
        await scratch.db.execute(
          sql`INSERT INTO "NodeAssignment" ("nodeId", "completedId", "todoText") VALUES (${work}, ${line!.id}, 'First words')`,
        )
      },
      '1 texts of finished lines, 0 skills that a person wrote',
    ],
    [
      'the name of a category that only another account has',
      async (): Promise<void> => {
        const [other] = await scratch.db
          .insert(userTable)
          .values({ clerkId: 'drop_skills_other' })
          .returning({ id: userTable.id })
        await scratch.db
          .insert(categoryTable)
          .values({ userId: other!.id, name: 'Garden' })
        await addSkill('Garden')
      },
      '0 texts of finished lines, 1 skills that a person wrote',
    ],
    [
      'a skill with a name of its own',
      async (): Promise<void> => {
        await addSkill('Patience')
      },
      '0 texts of finished lines, 1 skills that a person wrote',
    ],
    [
      'a ready-made name that a person chose in a tree of their own',
      async (): Promise<void> => {
        await addSkill('Docker')
      },
      '0 texts of finished lines, 1 skills that a person wrote',
    ],
    [
      'a description',
      async (): Promise<void> => {
        await addSkill('Work', { description: 'Everything for the shop' })
      },
      '0 texts of finished lines, 1 skills that a person wrote',
    ],
  ])(
    'stops with the numbers, and drops nothing, when %s stands only there',
    async (_case, write, numbers) => {
      // Arrange
      await write()

      // Act
      const dropping = drop()

      // Assert
      await expect(dropping).rejects.toMatchObject({
        cause: {
          message: `Nothing was dropped. Only in these tables: ${numbers}`,
        },
      })
      expect(await readTables()).toEqual([
        'NodeAssignment',
        'NodeEdge',
        'SkillNode',
        'SkillTree',
      ])
    },
  )
})
