// @vitest-environment node
/**
 * @fileoverview Finished lines from CoreLive for Mac in the Skill Tree, against a real database: what
 * the list without a skill holds, how lines get into a skill and out of it, and that nobody reaches
 * the lines of another account.
 */
import { randomUUID } from 'node:crypto'

import { call } from '@orpc/server'
import { and, eq, inArray } from 'drizzle-orm'
import { afterEach, expect, test, vi } from 'vitest'

import { db } from '@/db'
import {
  categoryTable,
  completedTable,
  nodeAssignmentTable,
  skillTreeTable,
  skillNodeTable,
  todoTable,
  userTable,
} from '@/db/schema'

import { createCategory, listCategories } from './category'
import { describeIfDb } from './describeIfDb'
import {
  clearStartedSkills,
  addSkill,
  assignTask,
  getMyTree,
  getUnassignedPoolPage,
  removeSkill,
  renameSkill,
  restoreSkill,
  startFromCategories,
} from './skillTree'
import {
  listUnsortedLines,
  moveAssignments,
  sortByCategory,
  sortLines,
  takeOut,
} from './skillTreeLines'

vi.setConfig({ testTimeout: 30_000 })

const createdClerkIds = new Set<string>()

/** Builds the direct-call options every authenticated procedure needs.
 * @example await call(getMyTree, undefined, as('user_1'))
 */
function as(clerkId: string) {
  return {
    context: { headers: new Headers({ Authorization: `Bearer ${clerkId}` }) },
  }
}

/**
 * Creates an account with the skills General, Home and Garden (inside Home), and finished lines.
 * @param lines - Title and category of each line, oldest first; one minute lies between two of them.
 * @returns The account, its skills by name and its lines by title.
 * @example const { clerkId, skills, lines } = await arrangeAccount([['Buy milk', 'Home']])
 */
async function arrangeAccount(lines: [title: string, category: string][] = []) {
  const clerkId = `test_lines_${randomUUID()}`
  createdClerkIds.add(clerkId)
  await call(listCategories, undefined, as(clerkId))
  const home = await call(
    createCategory,
    { name: 'Home', color: 'green' },
    as(clerkId),
  )
  await call(
    createCategory,
    { name: 'Garden', color: 'green', parentId: home.id },
    as(clerkId),
  )
  const tree = await call(getMyTree, undefined, as(clerkId))
  const categories = await db
    .select()
    .from(categoryTable)
    .where(eq(categoryTable.userId, tree.userId))
  const rows =
    lines.length === 0
      ? []
      : await db
          .insert(completedTable)
          .values(
            lines.map(([title, category], index) => ({
              title,
              userId: tree.userId,
              categoryId: categories.find(({ name }) => name === category)!.id,
              completedAt: new Date(Date.UTC(2026, 11, 30, 9, index)),
            })),
          )
          .returning()
  return {
    clerkId,
    userId: tree.userId,
    categories: Object.fromEntries(categories.map((row) => [row.name, row.id])),
    skills: Object.fromEntries(tree.nodes.map((node) => [node.name, node.id])),
    lines: Object.fromEntries(rows.map((row) => [row.title, row.id])),
  }
}

/** Reads what each skill holds, as the page shows it.
 * @example await readSkills(clerkId) // => { General: [], Home: ['Buy milk'], Garden: [] }
 */
async function readSkills(clerkId: string) {
  const tree = await call(getMyTree, undefined, as(clerkId))
  return Object.fromEntries(
    tree.nodes.map(({ name, assignments }) => [
      name,
      assignments.map(({ todoText }) => todoText),
    ]),
  )
}

afterEach(async () => {
  for (const clerkId of createdClerkIds) {
    const [user] = await db
      .select()
      .from(userTable)
      .where(eq(userTable.clerkId, clerkId))
    if (user) {
      await db.delete(skillTreeTable).where(eq(skillTreeTable.userId, user.id))
      await db.delete(todoTable).where(eq(todoTable.userId, user.id))
      await db.delete(completedTable).where(eq(completedTable.userId, user.id))
      await db.delete(categoryTable).where(eq(categoryTable.userId, user.id))
      await db.delete(userTable).where(eq(userTable.id, user.id))
    }
  }
  createdClerkIds.clear()
})

describeIfDb('finished lines from the Mac in the Skill Tree', () => {
  // Value: protects=every line without a skill can be found, page by page; fails_when=a line is missing, double or out of order; no_claim=how fast it is with many thousand lines.
  test('lists the lines without a skill, newest first, over several pages', async () => {
    // Arrange
    const { clerkId, skills, lines } = await arrangeAccount([
      ['Buy milk', 'Home'],
      ['Water the roses', 'Garden'],
      ['Call Mika', 'General'],
      ['Sharpen the knives', 'Home'],
    ])
    await call(
      sortLines,
      { nodeId: skills['Home']!, completedIds: [lines['Buy milk']!] },
      as(clerkId),
    )

    // Act
    const first = await call(listUnsortedLines, { pageSize: 2 }, as(clerkId))
    const second = await call(
      listUnsortedLines,
      { pageSize: 2, cursor: first.nextCursor! },
      as(clerkId),
    )

    // Assert
    expect(first.total).toBe(3)
    expect(
      [...first.lines, ...second.lines].map(({ title, category }) => [
        title,
        category,
      ]),
    ).toEqual([
      ['Sharpen the knives', 'Home'],
      ['Call Mika', 'General'],
      ['Water the roses', 'Home / Garden'],
    ])
    expect(second.nextCursor).toBeNull()
  })

  test('finds lines by their words and takes % as a letter', async () => {
    // Arrange
    const { clerkId } = await arrangeAccount([
      ['Paint 50% of the fence', 'Home'],
      ['Paint 50 stones', 'Home'],
    ])

    // Act
    const found = await call(
      listUnsortedLines,
      { search: 'PAINT 50%' },
      as(clerkId),
    )

    // Assert
    expect(found.total).toBe(1)
    expect(found.lines.map(({ title }) => title)).toEqual([
      'Paint 50% of the fence',
    ])
  })

  test('finds lines by the category that the page shows below them', async () => {
    // Arrange
    const { clerkId } = await arrangeAccount([
      ['Water the roses', 'Garden'],
      ['Call Mika', 'General'],
    ])

    // Act
    const found = await call(
      listUnsortedLines,
      { search: 'home / gar' },
      as(clerkId),
    )

    // Assert
    expect(found.lines.map(({ title }) => title)).toEqual(['Water the roses'])
    expect(found.total).toBe(1)
  })

  // Value: protects=a sorted line shows its words and its day in the skill; fails_when=it stays in the list, or another skill still has it after a move; no_claim=the drawing of the skill.
  test('a line gets a skill, and a second skill takes it over', async () => {
    // Arrange
    const { clerkId, skills, lines } = await arrangeAccount([
      ['Buy milk', 'Home'],
    ])

    // Act
    const [added] = await call(
      sortLines,
      {
        nodeId: skills['General']!,
        completedIds: [lines['Buy milk']!],
      },
      as(clerkId),
    )
    await call(
      moveAssignments,
      { assignmentIds: [added!.id], nodeId: skills['Home']! },
      as(clerkId),
    )

    // Assert
    expect(await readSkills(clerkId)).toEqual({
      General: [],
      Home: ['Buy milk'],
      Garden: [],
    })
    const tree = await call(getMyTree, undefined, as(clerkId))
    const [line] = tree.nodes.find(({ name }) => name === 'Home')!.assignments
    expect(line).toMatchObject({
      todoId: null,
      completedId: lines['Buy milk'],
      completedAt: new Date('2026-12-30T09:00:00.000Z'),
    })
    expect((await call(listUnsortedLines, {}, as(clerkId))).total).toBe(0)
  })

  // Value: protects=the newer choice of another tab; fails_when=an old page takes a line out of the skill it has now, by adding it or by a late undo; no_claim=old web tasks, which the released Mac app assigns with a procedure of its own.
  test('a page that is a moment old does not overwrite what another tab has sorted', async () => {
    // Arrange: both tabs saw the line without a skill, and one sorted it into Home and then moved it.
    const { clerkId, skills, lines } = await arrangeAccount([
      ['Buy milk', 'Home'],
    ])
    const { assignmentIds } = await call(sortByCategory, undefined, as(clerkId))
    await call(
      moveAssignments,
      { assignmentIds, nodeId: skills['Garden']! },
      as(clerkId),
    )

    // Act
    const added = await call(
      sortLines,
      { nodeId: skills['General']!, completedIds: [lines['Buy milk']!] },
      as(clerkId),
    )
    const undone = await call(takeOut, { assignmentIds }, as(clerkId))

    // Assert
    expect(added).toEqual([])
    expect(undone).toEqual({ assignmentIds: [] })
    expect(await readSkills(clerkId)).toEqual({
      General: [],
      Home: [],
      Garden: ['Buy milk'],
    })
  })

  // Value: protects=a group comes back whole or not at all; fails_when=the skills inside, the lines or the place are missing; no_claim=the order of the skills.
  test('a removed skill comes back with its place, the skills inside and its lines', async () => {
    // Arrange
    const { clerkId, skills, lines } = await arrangeAccount([
      ['Buy milk', 'Home'],
      ['Call Mika', 'Home'],
    ])
    await call(
      sortLines,
      { nodeId: skills['Home']!, completedIds: Object.values(lines) },
      as(clerkId),
    )
    await call(
      removeSkill,
      { nodeId: skills['Home']!, takeOutLines: true },
      as(clerkId),
    )
    // Another tab gave one of the lines a skill meanwhile.
    await call(
      sortLines,
      { nodeId: skills['General']!, completedIds: [lines['Call Mika']!] },
      as(clerkId),
    )

    // Act
    const tree = await call(
      restoreSkill,
      {
        name: 'Home',
        parentId: null,
        insideIds: [skills['Garden']!],
        completedIds: Object.values(lines),
        todoIds: [],
      },
      as(clerkId),
    )

    // Assert
    const home = tree.nodes.find(({ name }) => name === 'Home')!
    expect(
      tree.edges.map(({ fromNodeId, toNodeId }) => [fromNodeId, toNodeId]),
    ).toEqual([[home.id, skills['Garden']]])
    expect(await readSkills(clerkId)).toEqual({
      General: ['Call Mika'],
      Garden: [],
      Home: ['Buy milk'],
    })
  })

  // Value: protects=an empty tree can be filled again without typing; fails_when=skills are missing or doubled, or the undo removes one that is in use; no_claim=the places of the skills.
  test('an empty tree gets a skill for each category, and the undo removes them all or none', async () => {
    // Arrange
    const { clerkId, skills, lines } = await arrangeAccount([
      ['Buy milk', 'Home'],
    ])
    await expect(
      call(startFromCategories, undefined, as(clerkId)),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
    for (const nodeId of Object.values(skills))
      await call(removeSkill, { nodeId }, as(clerkId))

    // Act
    const { nodes, edges } = await call(
      startFromCategories,
      undefined,
      as(clerkId),
    )

    // Assert
    const idOf = (name: string) => nodes.find((node) => node.name === name)!.id
    expect(nodes.map(({ name }) => name).sort()).toEqual([
      'Garden',
      'General',
      'Home',
    ])
    expect(
      edges.map(({ fromNodeId, toNodeId }) => [fromNodeId, toNodeId]),
    ).toEqual([[idOf('Home'), idOf('Garden')]])

    // Act: a line is in one of them now.
    const nodeIds = nodes.map(({ id }) => id)
    const [assignment] = await call(
      sortLines,
      { nodeId: idOf('Home'), completedIds: [lines['Buy milk']!] },
      as(clerkId),
    )
    const refused = await call(
      clearStartedSkills,
      { nodeIds },
      as(clerkId),
    ).catch((error: unknown) => error)
    await call(takeOut, { assignmentIds: [assignment!.id] }, as(clerkId))
    const cleared = await call(clearStartedSkills, { nodeIds }, as(clerkId))

    // Assert
    expect(refused).toMatchObject({ code: 'CONFLICT' })
    expect(cleared.nodes).toEqual([])
    expect(cleared.edges).toEqual([])
  })

  // Value: protects=an undo never takes back a newer change of another tab; fails_when=it writes the old name or place over the new one, or removes a skill that is in use; no_claim=the words of the refusal.
  test('an undo of a skill that was changed again is refused', async () => {
    // Arrange
    const { clerkId, skills } = await arrangeAccount()
    const refuse = async (undo: Promise<unknown>): Promise<void> =>
      expect(await undo.catch((error: unknown) => error)).toMatchObject({
        code: 'CONFLICT',
      })
    const added = (
      await call(addSkill, { name: 'Cooking' }, as(clerkId))
    ).nodes.find(({ name }) => name === 'Cooking')!
    await call(renameSkill, { nodeId: added.id, name: 'Baking' }, as(clerkId))
    await call(
      renameSkill,
      { nodeId: added.id, parentId: skills['Home']! },
      as(clerkId),
    )

    // Act and Assert: the name, the place, and the skill as it was added.
    await refuse(
      call(
        renameSkill,
        { nodeId: added.id, name: 'Food', expected: { name: 'Cooking' } },
        as(clerkId),
      ),
    )
    await refuse(
      call(
        renameSkill,
        { nodeId: added.id, parentId: null, expected: { parentId: null } },
        as(clerkId),
      ),
    )
    await refuse(
      call(
        removeSkill,
        {
          nodeId: added.id,
          onlyAsAdded: { name: 'Cooking', parentId: null },
        },
        as(clerkId),
      ),
    )
    const { nodes, edges } = await call(getMyTree, undefined, as(clerkId))
    expect(nodes.find(({ id }) => id === added.id)?.name).toBe('Baking')
    expect(edges).toContainEqual(
      expect.objectContaining({
        fromNodeId: skills['Home'],
        toNodeId: added.id,
      }),
    )
  })

  test('a removal says exactly what went away with the skill', async () => {
    // Arrange
    const { clerkId, skills, lines, categories } = await arrangeAccount([
      ['Buy milk', 'Home'],
      ['Call Mika', 'General'],
    ])
    await call(
      sortLines,
      { nodeId: skills['Home']!, completedIds: [lines['Buy milk']!] },
      as(clerkId),
    )

    // Act
    const { removed } = await call(
      removeSkill,
      { nodeId: skills['Home']!, takeOutLines: true },
      as(clerkId),
    )

    // Assert
    expect(removed).toEqual({
      name: 'Home',
      parentId: null,
      insideIds: [skills['Garden']],
      completedIds: [lines['Buy milk']],
      todoIds: [],
      categoryId: categories['Home'],
    })
  })

  // Value: protects=a task that the Mac app has given a skill stays there; fails_when=putting back an old task takes it from its new skill; no_claim=adding a checked task, which moves it as before.
  test('putting back an old task leaves it in the skill that it got meanwhile', async () => {
    // Arrange
    const { clerkId, skills } = await arrangeAccount()
    const { userId } = await call(getMyTree, undefined, as(clerkId))
    const { categories } = await call(listCategories, undefined, as(clerkId))
    const [task] = await db
      .insert(todoTable)
      .values({
        text: 'Old task',
        completed: true,
        userId,
        categoryId: categories[0]!.id,
      })
      .returning({ id: todoTable.id })
    await call(
      assignTask,
      { nodeId: skills['Garden']!, todoId: task!.id },
      as(clerkId),
    )

    // Act
    const added = await call(
      sortLines,
      { nodeId: skills['Home']!, completedIds: [], todoIds: [task!.id] },
      as(clerkId),
    )

    // Assert
    expect(added).toEqual([])
    expect((await readSkills(clerkId))['Garden']).toEqual(['Old task'])
  })

  test('a category inside another one keeps its skill beside a main category of the same name', async () => {
    // Arrange: "Garden" stands in Home already, and a main category "Garden" is new.
    const { clerkId } = await arrangeAccount([['Water the roses', 'Garden']])
    await call(createCategory, { name: 'Garden', color: 'blue' }, as(clerkId))

    // Act
    await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect((await readSkills(clerkId))['Garden']).toEqual(['Water the roses'])
  })

  // Value: protects=old web tasks come back too, and one account never gets something of another one; fails_when=a task stays without its skill, or a foreign id puts a line, a task or a skill of somebody else into the tree; no_claim=how a page could know a foreign id.
  test('a skill comes back with its old tasks and with nothing of another account', async () => {
    // Arrange
    const own = await arrangeAccount([])
    const other = await arrangeAccount([['Private line', 'Home']])
    const [ownSource, otherSource] = await Promise.all(
      [own.clerkId, other.clerkId].map(async (clerkId) => {
        const [tree, { categories }] = await Promise.all([
          call(getMyTree, undefined, as(clerkId)),
          call(listCategories, undefined, as(clerkId)),
        ])
        return { userId: tree.userId, categoryId: categories[0]!.id }
      }),
    )
    const tasks = await db
      .insert(todoTable)
      .values([
        { text: 'Old task', completed: true, ...ownSource! },
        { text: 'Private task', completed: true, ...otherSource! },
        { text: 'Still open', completed: false, ...ownSource! },
      ])
      .returning({ id: todoTable.id })
    await call(removeSkill, { nodeId: own.skills['Home']! }, as(own.clerkId))

    // Act
    const tree = await call(
      restoreSkill,
      {
        name: 'Home',
        parentId: other.skills['General']!,
        insideIds: [other.skills['Garden']!],
        completedIds: Object.values(other.lines),
        todoIds: tasks.map(({ id }) => id),
      },
      as(own.clerkId),
    )

    // Assert
    expect(tree.edges).toEqual([])
    expect(await readSkills(own.clerkId)).toEqual({
      General: [],
      Garden: [],
      Home: ['Old task'],
    })
    expect(
      (await call(listUnsortedLines, {}, as(other.clerkId))).lines.map(
        ({ title }) => title,
      ),
    ).toEqual(['Private line'])
  })

  // Value: protects=a line that was undone on the Mac is not work that was done; fails_when=the skill still counts it; no_claim=how the undo reaches the server (completionSync.test.ts).
  test('a line that is undone or archived leaves its skill', async () => {
    // Arrange
    const { clerkId, skills, lines } = await arrangeAccount([
      ['Undone', 'Home'],
      ['Archived', 'Home'],
      ['Stays', 'Home'],
    ])
    await call(
      sortLines,
      { nodeId: skills['Home']!, completedIds: Object.values(lines) },
      as(clerkId),
    )

    // Act
    await db
      .delete(completedTable)
      .where(eq(completedTable.id, lines['Undone']!))
    await db
      .update(completedTable)
      .set({ archived: true })
      .where(eq(completedTable.id, lines['Archived']!))

    // Assert
    expect((await readSkills(clerkId))['Home']).toEqual(['Stays'])
  })

  // Value: protects=one press sorts a whole history without a wrong skill; fails_when=a category goes to another skill, a child without a skill is left out, or a sorted line moves; no_claim=names that differ only by accents.
  test('sorting by category fills the skills with the names of the categories', async () => {
    // Arrange: "Garden" has no skill any more, so its lines belong to "Home".
    const { clerkId, userId, categories, skills, lines } = await arrangeAccount(
      [
        ['Buy milk', 'Home'],
        ['Water the roses', 'Garden'],
        ['Call Mika', 'General'],
        ['Sorted by hand', 'Home'],
      ],
    )
    await call(removeSkill, { nodeId: skills['Garden']! }, as(clerkId))
    await call(
      sortLines,
      {
        nodeId: skills['General']!,
        completedIds: [lines['Sorted by hand']!],
      },
      as(clerkId),
    )
    await db.insert(todoTable).values({
      text: 'Old web task',
      completed: true,
      completedAt: new Date('2026-06-03T14:30:00.000Z'),
      userId,
      categoryId: categories['Home']!,
    })

    // Act
    const result = await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect(result).toMatchObject({ skillCount: 2, leftCount: 0 })
    expect(result.assignmentIds).toHaveLength(4)
    expect(await readSkills(clerkId)).toEqual({
      General: ['Sorted by hand', 'Call Mika'],
      Home: ['Buy milk', 'Water the roses', 'Old web task'],
    })
  })

  // Value: protects=the lines of a skill that somebody renamed, as the page asks them to; fails_when=only the name decides, and they stay without a skill; no_claim=a skill that was renamed before the column was there.
  test('a renamed skill still gets the lines of the category that it started from', async () => {
    // Arrange
    const { clerkId, skills } = await arrangeAccount([
      ['Buy milk', 'Home'],
      ['Water the roses', 'Garden'],
    ])
    await call(
      renameSkill,
      { nodeId: skills['Home']!, name: 'Running a home' },
      as(clerkId),
    )
    await call(
      renameSkill,
      { nodeId: skills['Garden']!, name: 'Growing food' },
      as(clerkId),
    )

    // Act
    const result = await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect(result).toMatchObject({ skillCount: 2, leftCount: 0 })
    expect(await readSkills(clerkId)).toMatchObject({
      'Running a home': ['Buy milk'],
      'Growing food': ['Water the roses'],
    })
  })

  test('a skill from before the column learns its category when it gets another name', async () => {
    // Arrange: nothing is written down about any skill.
    const { clerkId, skills } = await arrangeAccount([['Buy milk', 'Home']])
    await db
      .update(skillNodeTable)
      .set({ categoryId: null })
      .where(inArray(skillNodeTable.id, Object.values(skills)))

    // Act
    await call(
      renameSkill,
      { nodeId: skills['Home']!, name: 'Running a home' },
      as(clerkId),
    )
    await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect(await readSkills(clerkId)).toMatchObject({
      'Running a home': ['Buy milk'],
    })
  })

  test('a category that got another name on the Mac still finds its skill', async () => {
    // Arrange
    const { clerkId, categories } = await arrangeAccount([['Buy milk', 'Home']])
    await db
      .update(categoryTable)
      .set({ name: 'House' })
      .where(eq(categoryTable.id, categories['Home']!))

    // Act
    await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect(await readSkills(clerkId)).toMatchObject({ Home: ['Buy milk'] })
  })

  test('a skill that somebody adds with the name of the category goes before the renamed one', async () => {
    // Arrange
    const { clerkId, skills } = await arrangeAccount([['Buy milk', 'Home']])
    await call(
      renameSkill,
      { nodeId: skills['Home']!, name: 'Running a home' },
      as(clerkId),
    )
    await call(addSkill, { name: 'Home' }, as(clerkId))

    // Act
    await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect(await readSkills(clerkId)).toMatchObject({ Home: ['Buy milk'] })
  })

  test('a renamed skill that was removed and brought back gets its lines again', async () => {
    // Arrange
    const { clerkId, skills, categories } = await arrangeAccount([
      ['Buy milk', 'Home'],
    ])
    await call(
      renameSkill,
      { nodeId: skills['Home']!, name: 'Running a home' },
      as(clerkId),
    )
    const { removed } = await call(
      removeSkill,
      { nodeId: skills['Home']!, takeOutLines: true },
      as(clerkId),
    )

    // Act
    await call(restoreSkill, removed!, as(clerkId))
    await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect(removed).toMatchObject({ categoryId: categories['Home']! })
    expect(await readSkills(clerkId)).toMatchObject({
      'Running a home': ['Buy milk'],
    })
  })

  test('the undo of a new name does not tie the skill to a category', async () => {
    // Arrange: "Garden" has no skill, and a skill of another kind bears its name for a moment.
    const { clerkId, skills } = await arrangeAccount([
      ['Water the roses', 'Garden'],
    ])
    await call(removeSkill, { nodeId: skills['Garden']! }, as(clerkId))
    const { nodes } = await call(addSkill, { name: 'Cooking' }, as(clerkId))
    const { id: nodeId } = nodes.find(({ name }) => name === 'Cooking')!
    await call(renameSkill, { nodeId, name: 'Garden' }, as(clerkId))

    // Act
    await call(
      renameSkill,
      { nodeId, name: 'Cooking', expected: { name: 'Garden' } },
      as(clerkId),
    )
    await call(sortByCategory, undefined, as(clerkId))

    // Assert: the line goes to the skill of the parent.
    expect(await readSkills(clerkId)).toMatchObject({
      Cooking: [],
      Home: ['Water the roses'],
    })
  })

  test('a skill that had the name of another category goes on with that one', async () => {
    // Arrange: "Garden" lost its skill, and the skill of General gets its name.
    const { clerkId, skills } = await arrangeAccount([
      ['Water the roses', 'Garden'],
      ['Call Mika', 'General'],
    ])
    await call(removeSkill, { nodeId: skills['Garden']! }, as(clerkId))
    await call(
      renameSkill,
      { nodeId: skills['General']!, name: 'Garden' },
      as(clerkId),
    )

    // Act
    await call(
      renameSkill,
      { nodeId: skills['General']!, name: 'Growing food' },
      as(clerkId),
    )
    const result = await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect(await readSkills(clerkId)).toMatchObject({
      'Growing food': ['Water the roses'],
    })
    expect(result).toMatchObject({ leftCount: 1, leftCategories: ['General'] })
  })

  test('two skills never remember the same category', async () => {
    // Arrange: the first skill of Home has another name, and a second one takes the old name.
    const { clerkId, skills } = await arrangeAccount([['Buy milk', 'Home']])
    await call(
      renameSkill,
      { nodeId: skills['Home']!, name: 'Running a home' },
      as(clerkId),
    )
    const { nodes } = await call(addSkill, { name: 'Home' }, as(clerkId))
    const second = nodes.find(({ name }) => name === 'Home')!

    // Act: the second gets another name as well.
    await call(renameSkill, { nodeId: second.id, name: 'Repairs' }, as(clerkId))
    await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect(await readSkills(clerkId)).toMatchObject({
      'Running a home': ['Buy milk'],
      Repairs: [],
    })
  })

  test('a skill outlives the category that it started from', async () => {
    // Arrange
    const { clerkId, categories } = await arrangeAccount([['Buy milk', 'Home']])
    await call(sortByCategory, undefined, as(clerkId))

    // Act
    await db
      .delete(categoryTable)
      .where(eq(categoryTable.parentId, categories['Home']!))
    await db
      .update(completedTable)
      .set({ categoryId: categories['General']! })
      .where(eq(completedTable.categoryId, categories['Home']!))
    await db
      .delete(categoryTable)
      .where(eq(categoryTable.id, categories['Home']!))

    // Assert
    expect(await readSkills(clerkId)).toMatchObject({ Home: ['Buy milk'] })
  })

  // Value: protects=a line never lands in a part of the tree where it does not belong; fails_when=only the name decides, so "Home / Meetings" fills the skill below Work; no_claim=a skill that a person moved below another one by hand.
  test('two categories with one name go below their own parents', async () => {
    // Arrange: a tree has each name once, so "Meetings" stands below Work only.
    const clerkId = `test_lines_${randomUUID()}`
    createdClerkIds.add(clerkId)
    await call(listCategories, undefined, as(clerkId))
    const parents = [
      await call(createCategory, { name: 'Work', color: 'blue' }, as(clerkId)),
      await call(createCategory, { name: 'Home', color: 'green' }, as(clerkId)),
    ]
    const children = [
      await call(
        createCategory,
        { name: 'Meetings', color: 'blue', parentId: parents[0]!.id },
        as(clerkId),
      ),
      await call(
        createCategory,
        { name: 'Meetings', color: 'green', parentId: parents[1]!.id },
        as(clerkId),
      ),
      await call(
        createCategory,
        { name: 'Work', color: 'green', parentId: parents[1]!.id },
        as(clerkId),
      ),
    ]
    const tree = await call(getMyTree, undefined, as(clerkId))
    await db.insert(completedTable).values(
      ['Talk to the team', 'Talk to the neighbors', 'Repair the desk'].map(
        (title, index) => ({
          title,
          userId: tree.userId,
          categoryId: children[index]!.id,
        }),
      ),
    )

    // Act
    await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect(await readSkills(clerkId)).toEqual({
      General: [],
      Work: [],
      Meetings: ['Talk to the team'],
      Home: ['Talk to the neighbors', 'Repair the desk'],
    })
  })

  test('a skill with another name still leads to the skills inside it', async () => {
    // Arrange
    const { clerkId, skills } = await arrangeAccount([
      ['Water the roses', 'Garden'],
    ])
    await call(
      renameSkill,
      { nodeId: skills['Home']!, name: 'House' },
      as(clerkId),
    )

    // Act
    await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect((await readSkills(clerkId))['Garden']).toEqual(['Water the roses'])
  })

  // Value: protects=an order that a person made by hand; fails_when=a skill that stands inside another one now gets no lines any more; no_claim=two categories with one name.
  test('a skill keeps its category when a person moves it into another skill', async () => {
    // Arrange: the category Garden stands in Home, the skill in General.
    const { clerkId, skills } = await arrangeAccount([
      ['Water the roses', 'Garden'],
    ])
    await call(
      renameSkill,
      {
        nodeId: skills['Garden']!,
        name: 'Garden',
        parentId: skills['General']!,
      },
      as(clerkId),
    )

    // Act
    await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect(await readSkills(clerkId)).toEqual({
      General: [],
      Home: [],
      Garden: ['Water the roses'],
    })
  })

  test('a line whose category has no skill stays in the list and is counted', async () => {
    // Arrange
    const { clerkId, skills } = await arrangeAccount([['Call Mika', 'General']])
    await call(removeSkill, { nodeId: skills['General']! }, as(clerkId))

    // Act
    const result = await call(sortByCategory, undefined, as(clerkId))

    // Assert
    expect(result).toEqual({
      assignmentIds: [],
      skillCount: 0,
      leftCount: 1,
      leftCategories: ['General'],
    })
    expect((await call(listUnsortedLines, {}, as(clerkId))).total).toBe(1)
  })

  // Value: protects=sorting everything can be taken back; fails_when=a line sorted by hand before goes with it; no_claim=lines that were moved between sorting and undo, which leave their skill too.
  test('taking out what was sorted by category keeps what was sorted by hand', async () => {
    // Arrange
    const { clerkId, skills, lines } = await arrangeAccount([
      ['By hand', 'Home'],
      ['By category', 'Home'],
    ])
    await call(
      sortLines,
      { nodeId: skills['Home']!, completedIds: [lines['By hand']!] },
      as(clerkId),
    )
    const { assignmentIds } = await call(sortByCategory, undefined, as(clerkId))

    // Act
    const result = await call(takeOut, { assignmentIds }, as(clerkId))

    // Assert
    expect(result.assignmentIds).toHaveLength(1)
    expect((await readSkills(clerkId))['Home']).toEqual(['By hand'])
  })

  // Value: protects=the only trace of a deleted task; fails_when=taking it out or removing its skill deletes it; no_claim=none beyond protects.
  test('a task whose source is gone cannot be taken out, but it can move', async () => {
    // Arrange
    const { clerkId, userId, categories, skills } = await arrangeAccount()
    const [todo] = await db
      .insert(todoTable)
      .values({
        text: 'Deleted later',
        completed: true,
        userId,
        categoryId: categories['Home']!,
      })
      .returning()
    const { id } = await call(
      assignTask,
      { nodeId: skills['Garden']!, todoId: todo!.id },
      as(clerkId),
    )
    await db.delete(todoTable).where(eq(todoTable.id, todo!.id))

    // Act
    const taken = await call(takeOut, { assignmentIds: [id] }, as(clerkId))
    const removal = await call(
      removeSkill,
      { nodeId: skills['Garden']!, takeOutLines: true },
      as(clerkId),
    ).catch((error: unknown) => error)

    // Assert
    expect(taken).toEqual({ assignmentIds: [] })
    expect(removal).toMatchObject({ code: 'CONFLICT' })
    await call(
      moveAssignments,
      { assignmentIds: [id], nodeId: skills['Home']! },
      as(clerkId),
    )
    expect(await readSkills(clerkId)).toEqual({
      General: [],
      Home: ['Deleted later'],
      Garden: [],
    })
  })

  test('removing a skill with its lines puts them back into the list', async () => {
    // Arrange
    const { clerkId, skills, lines } = await arrangeAccount([
      ['Buy milk', 'Home'],
    ])
    await call(
      sortLines,
      { nodeId: skills['Garden']!, completedIds: [lines['Buy milk']!] },
      as(clerkId),
    )

    // Act
    const tree = await call(
      removeSkill,
      { nodeId: skills['Garden']!, takeOutLines: true },
      as(clerkId),
    )

    // Assert
    expect(tree.nodes.map(({ name }) => name)).toEqual(['General', 'Home'])
    expect((await call(listUnsortedLines, {}, as(clerkId))).total).toBe(1)
  })

  test('a new skill can stand below another one, but not two levels deep', async () => {
    // Arrange
    const { clerkId, skills } = await arrangeAccount()

    // Act
    const tree = await call(
      addSkill,
      { name: 'Kitchen', parentId: skills['Home']! },
      as(clerkId),
    )
    const tooDeep = call(
      addSkill,
      { name: 'Roses', parentId: skills['Garden']! },
      as(clerkId),
    )

    // Assert
    const kitchen = tree.nodes.find(({ name }) => name === 'Kitchen')!
    expect(tree.edges).toContainEqual(
      expect.objectContaining({
        fromNodeId: skills['Home'],
        toNodeId: kitchen.id,
      }),
    )
    await expect(tooDeep).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  // Value: protects=a tree can be put in order later; fails_when=a skill keeps its old place too, or a group ends up two levels deep; no_claim=the drawing.
  test('a skill moves below another one and back, but not with skills of its own', async () => {
    // Arrange
    const { clerkId, skills } = await arrangeAccount()
    const move = async (skill: string, below: string | null) =>
      call(
        renameSkill,
        {
          nodeId: skills[skill]!,
          name: skill,
          parentId: below === null ? null : skills[below]!,
        },
        as(clerkId),
      )

    // Act
    const moved = await move('Garden', 'General')
    const alone = await move('Garden', null)
    await move('Garden', 'Home')
    const tooDeep = await move('Home', 'General').catch(
      (error: unknown) => error,
    )

    // Assert
    expect(
      moved.edges.map(({ fromNodeId, toNodeId }) => [fromNodeId, toNodeId]),
    ).toEqual([[skills['General'], skills['Garden']]])
    expect(alone.edges).toEqual([])
    expect(tooDeep).toMatchObject({ code: 'CONFLICT' })
  })

  // Value: protects=one account never reads or moves the lines of another; fails_when=an id of somebody else is accepted; no_claim=the sign-in itself.
  test('ids of another account change nothing', async () => {
    // Arrange
    const owner = await arrangeAccount([
      ['Private line', 'Home'],
      ['Sorted line', 'Home'],
    ])
    const [sorted] = await call(
      sortLines,
      {
        nodeId: owner.skills['Home']!,
        completedIds: [owner.lines['Sorted line']!],
      },
      as(owner.clerkId),
    )
    const stranger = await arrangeAccount()

    // Act
    const stolen = await call(
      sortLines,
      {
        nodeId: stranger.skills['Home']!,
        completedIds: [owner.lines['Private line']!],
      },
      as(stranger.clerkId),
    )
    const intruding = await call(
      sortLines,
      {
        nodeId: owner.skills['Home']!,
        completedIds: [owner.lines['Private line']!],
      },
      as(stranger.clerkId),
    ).catch((error: unknown) => error)
    const taken = await call(
      takeOut,
      { assignmentIds: [sorted!.id] },
      as(stranger.clerkId),
    )
    const moved = await call(
      moveAssignments,
      { assignmentIds: [sorted!.id], nodeId: stranger.skills['Home']! },
      as(stranger.clerkId),
    )

    // Assert
    expect(stolen).toEqual([])
    expect(intruding).toMatchObject({ code: 'NOT_FOUND' })
    expect(taken).toEqual({ assignmentIds: [] })
    expect(moved).toEqual([])
    expect((await readSkills(owner.clerkId))['Home']).toEqual(['Sorted line'])
    expect(
      (await call(listUnsortedLines, {}, as(stranger.clerkId))).total,
    ).toBe(0)
  })

  // Value: protects=the Mac's agent tools, which know only old web tasks; fails_when=a line shows up there with a number that means another task; no_claim=the released app itself.
  test('the paged list that the Mac app reads has no lines from the Mac', async () => {
    // Arrange
    const { clerkId } = await arrangeAccount([['Buy milk', 'Home']])

    // Act
    const page = await call(getUnassignedPoolPage, {}, as(clerkId))

    // Assert
    expect(page).toEqual({ tasks: [], nextCursor: null })
  })

  test('an assignment never stands for a task and a line at once', async () => {
    // Arrange
    const { userId, categories, skills, lines } = await arrangeAccount([
      ['Buy milk', 'Home'],
    ])
    const [todo] = await db
      .insert(todoTable)
      .values({
        text: 'Old web task',
        completed: true,
        userId,
        categoryId: categories['Home']!,
      })
      .returning()

    // Act
    const both = db.insert(nodeAssignmentTable).values({
      nodeId: skills['Home']!,
      todoId: todo!.id,
      completedId: lines['Buy milk']!,
      todoText: 'Both',
    })

    // Assert
    await expect(both).rejects.toThrow()
    expect(
      await db
        .select()
        .from(nodeAssignmentTable)
        .where(
          and(
            eq(nodeAssignmentTable.nodeId, skills['Home']!),
            eq(nodeAssignmentTable.todoText, 'Both'),
          ),
        ),
    ).toEqual([])
  })
})
