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

/** The skills that the first version put into every new tree. Nobody wrote them. */
const READY_MADE = [
  'Auth',
  'Caching',
  'CI/CD',
  'DNS',
  'Docker',
  'Git',
  'Go',
  'GraphQL',
  'gRPC',
  'HTTP',
  'Integration Tests',
  'Internet',
  'JavaScript',
  'Kubernetes',
  'Message Queues',
  'Microservices',
  'MongoDB',
  'Monitoring',
  'PostgreSQL',
  'Python',
  'Redis',
  'REST APIs',
  'Rust',
  'Scaling',
  'Security',
  'SQL',
  'Terminal',
  'Unit Tests',
]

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
    { description = '', tree = 'Skill Tree' } = {},
  ): Promise<number> => {
    await scratch.db.execute(
      sql`INSERT INTO "SkillTree" ("userId", name, "updatedAt") VALUES (${userId}, ${tree}, now()) ON CONFLICT DO NOTHING`,
    )
    const { rows } = await scratch.db.execute<{ id: number }>(
      sql`INSERT INTO "SkillNode" ("skillTreeId", name, description, x, y) SELECT id, ${name}, ${description}, 0, 0 FROM "SkillTree" WHERE "userId" = ${userId} RETURNING id`,
    )
    return rows[0]!.id
  }

  /** Puts one skill under another one of the account. */
  const putUnder = async (parentId: number, childId: number): Promise<void> => {
    await scratch.db.execute(
      sql`INSERT INTO "NodeEdge" ("skillTreeId", "fromNodeId", "toNodeId") SELECT "skillTreeId", id, ${childId} FROM "SkillNode" WHERE id = ${parentId}`,
    )
  }
  /** Gives another account a tree of the first version, with these skills. */
  const addReadyMadeTree = async (names: readonly string[]): Promise<void> => {
    const [owner] = await scratch.db
      .insert(userTable)
      .values({ clerkId: 'drop_skills_ready_made' })
      .returning({ id: userTable.id })
    await scratch.db.execute(
      sql`INSERT INTO "SkillTree" ("userId", name, "templateKey", "updatedAt") VALUES (${owner!.id}, 'Backend Developer Core', 'backend-developer-core', now())`,
    )
    for (const name of names)
      await scratch.db.execute(
        sql`INSERT INTO "SkillNode" ("skillTreeId", name, icon, x, y) SELECT id, ${name}, 'box', 0, 0 FROM "SkillTree" WHERE "userId" = ${owner!.id}`,
      )
    // The program drew lines in it too.
    await scratch.db.execute(
      sql`INSERT INTO "NodeEdge" ("skillTreeId", "fromNodeId", "toNodeId") SELECT tree.id, internet.id, http.id FROM "SkillTree" tree JOIN "SkillNode" internet ON internet."skillTreeId" = tree.id AND internet.name = 'Internet' JOIN "SkillNode" http ON http."skillTreeId" = tree.id AND http.name = 'HTTP' WHERE tree."userId" = ${owner!.id}`,
    )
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
    const work = await addSkill('Work')
    await addReadyMadeTree(READY_MADE)
    await scratch.db.execute(
      sql`INSERT INTO "NodeAssignment" ("nodeId", "completedId", "todoText") VALUES (${work}, ${line!.id}, 'Fix the menu')`,
    )
    await scratch.db.execute(
      sql`INSERT INTO "NodeAssignment" ("nodeId", "todoId", "todoText") VALUES (${work}, ${task!.id}, 'Old task')`,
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
      '1 texts of finished lines, 0 skills, names of trees and places that a person made',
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
      '1 texts of finished lines, 0 skills, names of trees and places that a person made',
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
      '0 texts of finished lines, 1 skills, names of trees and places that a person made',
    ],
    [
      'a skill with a name of its own',
      async (): Promise<void> => {
        await addSkill('Patience')
      },
      '0 texts of finished lines, 1 skills, names of trees and places that a person made',
    ],
    [
      'a ready-made name that a person chose in a tree of their own',
      async (): Promise<void> => {
        await addSkill('Docker')
      },
      '0 texts of finished lines, 1 skills, names of trees and places that a person made',
    ],
    [
      'a skill that somebody added to a ready-made tree, with a ready-made name',
      async (): Promise<void> => addReadyMadeTree([...READY_MADE, 'Docker']),
      '0 texts of finished lines, 29 skills, names of trees and places that a person made',
    ],
    [
      'a ready-made skill that got the name of another one',
      async (): Promise<void> =>
        addReadyMadeTree(
          READY_MADE.map((name) => (name === 'Git' ? 'Docker' : name)),
        ),
      '0 texts of finished lines, 28 skills, names of trees and places that a person made',
    ],
    [
      'the name of a tree',
      async (): Promise<void> => {
        await addSkill('Work', { tree: 'My apprenticeship' })
      },
      '0 texts of finished lines, 1 skills, names of trees and places that a person made',
    ],
    [
      'the place of a skill under another one, also where the categories do the same',
      async (): Promise<void> => {
        await scratch.db
          .insert(categoryTable)
          .values({ userId, name: 'Client site', parentId: categoryId })
        await putUnder(await addSkill('Work'), await addSkill('Client site'))
      },
      '0 texts of finished lines, 1 skills, names of trees and places that a person made',
    ],
    [
      'a line that is gone and left no words',
      async (): Promise<void> => {
        const work = await addSkill('Work')
        await scratch.db.execute(
          sql`INSERT INTO "NodeAssignment" ("nodeId", "todoText") VALUES (${work}, '')`,
        )
      },
      '1 texts of finished lines, 0 skills, names of trees and places that a person made',
    ],
    [
      'a description',
      async (): Promise<void> => {
        await addSkill('Work', { description: 'Everything for the shop' })
      },
      '0 texts of finished lines, 1 skills, names of trees and places that a person made',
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
