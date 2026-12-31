// @vitest-environment node
/**
 * @fileoverview A person's own skills (#267): where they come from on the first visit, how a tree
 * with the old fixed skills is turned into one, and adding, renaming and removing them.
 */
import { randomUUID } from 'node:crypto'

import { call } from '@orpc/server'
import { eq } from 'drizzle-orm'
import { afterEach, expect, test, vi } from 'vitest'

import { db } from '@/db'
import {
  categoryTable,
  nodeAssignmentTable,
  nodeEdgeTable,
  skillNodeTable,
  skillTreeTable,
  todoTable,
  userTable,
} from '@/db/schema'
import { settleBehindHeldTransaction } from '@/test/heldTransaction'

import { createCategory, listCategories } from './category'
import { describeIfDb } from './describeIfDb'
import {
  addSkill,
  assignTask,
  getMyTree,
  removeSkill,
  renameSkill,
} from './skillTree'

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
 * Creates an account with "General" and the given categories, without a tree.
 * @param categories - Names; `inside` puts one into an earlier category.
 * @returns The Clerk id and the user id.
 * @example await arrangeAccount([{ name: 'Home' }, { name: 'Garden', inside: 'Home' }])
 */
async function arrangeAccount(
  categories: { name: string; inside?: string }[] = [],
) {
  const clerkId = `test_skills_${randomUUID()}`
  createdClerkIds.add(clerkId)
  await call(listCategories, undefined, as(clerkId))
  const idByName = new Map<string, number>()
  for (const { name, inside } of categories) {
    const { id } = await call(
      createCategory,
      {
        name,
        color: 'blue',
        ...(inside ? { parentId: idByName.get(inside)! } : {}),
      },
      as(clerkId),
    )
    idByName.set(name, id)
  }
  const [user] = await db
    .select()
    .from(userTable)
    .where(eq(userTable.clerkId, clerkId))
  return { clerkId, userId: user!.id }
}

/**
 * Gives an account a tree as it was before #267: fixed skills in fixed places, joined by lines.
 * @returns The ids of its skills by name.
 * @example const { Git } = await arrangeOldTree(userId)
 */
async function arrangeOldTree(userId: number) {
  const [tree] = await db
    .insert(skillTreeTable)
    .values({
      userId,
      name: 'Backend Developer Core',
      templateKey: 'backend-developer-core',
    })
    .returning()
  const nodes = await db
    .insert(skillNodeTable)
    .values([
      { skillTreeId: tree!.id, name: 'Internet', x: 0.1, y: 0.1 },
      { skillTreeId: tree!.id, name: 'Git', x: 0.25, y: 0.32 },
      { skillTreeId: tree!.id, name: 'SQL', x: 0.1, y: 0.5 },
    ])
    .returning()
  const [internet, git, sql] = nodes.map(({ id }) => id)
  await db.insert(nodeEdgeTable).values([
    { skillTreeId: tree!.id, fromNodeId: internet!, toNodeId: git! },
    { skillTreeId: tree!.id, fromNodeId: git!, toNodeId: sql! },
  ])
  return { treeId: tree!.id, internet: internet!, git: git!, sql: sql! }
}

/** Finishes a task and returns its id.
 * @example const todoId = await arrangeTask(userId, 'Fix the tap')
 */
async function arrangeTask(userId: number, text: string): Promise<number> {
  const [category] = await db
    .select()
    .from(categoryTable)
    .where(eq(categoryTable.userId, userId))
  const [todo] = await db
    .insert(todoTable)
    .values({
      text,
      completed: true,
      completedAt: new Date('2026-06-03T14:30:00.000Z'),
      userId,
      categoryId: category!.id,
    })
    .returning()
  return todo!.id
}

/** Lists the names of a tree's skills in the order they were made. */
const namesOf = (tree: { nodes: { name: string }[] }): string[] =>
  tree.nodes.map(({ name }) => name)

afterEach(async () => {
  for (const clerkId of createdClerkIds) {
    const [user] = await db
      .select()
      .from(userTable)
      .where(eq(userTable.clerkId, clerkId))
    if (!user) continue
    // SkillTree deletion cascades to nodes, edges and assignments.
    await db.delete(skillTreeTable).where(eq(skillTreeTable.userId, user.id))
    await db.delete(todoTable).where(eq(todoTable.userId, user.id))
    // Children first: a category with children cannot be deleted.
    const categories = await db
      .select()
      .from(categoryTable)
      .where(eq(categoryTable.userId, user.id))
    for (const { id } of categories.filter(({ parentId }) => parentId !== null))
      await db.delete(categoryTable).where(eq(categoryTable.id, id))
    await db.delete(categoryTable).where(eq(categoryTable.userId, user.id))
    await db.delete(userTable).where(eq(userTable.id, user.id))
  }
  createdClerkIds.clear()
})

describeIfDb("a person's own skills (real PostgreSQL)", () => {
  // Value: protects=a tree in the person's own words; fails_when=fixed skills appear, a category is missing, or the line to a child is wrong; no_claim=the look of the page.
  test('the first visit shows the categories as skills, a line to each child, and the second visit the same tree', async () => {
    // Arrange
    const { clerkId } = await arrangeAccount([
      { name: 'Home' },
      { name: 'Work' },
      { name: 'Garden', inside: 'Home' },
    ])

    // Act
    const firstVisit = await call(getMyTree, undefined, as(clerkId))
    const secondVisit = await call(getMyTree, undefined, as(clerkId))

    // Assert
    expect(firstVisit).toMatchObject({ name: 'Skill Tree', templateKey: null })
    expect(namesOf(firstVisit).toSorted()).toEqual([
      'Garden',
      'General',
      'Home',
      'Work',
    ])
    const nameById = new Map(firstVisit.nodes.map(({ id, name }) => [id, name]))
    expect(
      firstVisit.edges.map(({ fromNodeId, toNodeId }) => [
        nameById.get(fromNodeId),
        nameById.get(toNodeId),
      ]),
    ).toEqual([['Home', 'Garden']])
    expect(secondVisit).toEqual(firstVisit)
  })

  // Value: protects=a main category whose name is also used inside another one; fails_when=it is left out and its children stand alone; no_claim=none beyond protects.
  test('a main category goes before one of the same name inside another', async () => {
    // Arrange
    const { clerkId } = await arrangeAccount([
      { name: 'Home' },
      { name: 'Work', inside: 'Home' },
      { name: 'WORK' },
      { name: 'Reports', inside: 'WORK' },
    ])

    // Act
    const tree = await call(getMyTree, undefined, as(clerkId))

    // Assert
    const nameById = new Map(tree.nodes.map(({ id, name }) => [id, name]))
    expect(namesOf(tree)).toEqual(['General', 'Home', 'WORK', 'Reports'])
    expect(
      tree.edges.map(({ fromNodeId, toNodeId }) => [
        nameById.get(fromNodeId),
        nameById.get(toNodeId),
      ]),
    ).toEqual([['WORK', 'Reports']])
  })

  // Value: protects=an account with very many categories; fails_when=the first visit fails or two skills share a place; no_claim=none beyond protects.
  test('the first visit takes 42 categories when there are more', async () => {
    // Arrange
    const { clerkId, userId } = await arrangeAccount()
    await db.insert(categoryTable).values(
      Array.from({ length: 50 }, (_, index) => ({
        name: `Category ${index + 1}`,
        userId,
      })),
    )

    // Act
    const tree = await call(getMyTree, undefined, as(clerkId))

    // Assert
    expect(tree.nodes).toHaveLength(42)
    expect(new Set(tree.nodes.map(({ x, y }) => `${x} ${y}`)).size).toBe(42)
  })

  // Value: protects=tasks that were sorted into the old skills; fails_when=one is lost, an untouched fixed skill stays, or the change happens twice; no_claim=none beyond protects.
  test('a tree with the old fixed skills keeps the ones with tasks and gets the categories', async () => {
    // Arrange — one finished task under Git, one under SQL whose task was deleted since.
    const { clerkId, userId } = await arrangeAccount([
      { name: 'Home' },
      { name: 'git' },
    ])
    const old = await arrangeOldTree(userId)
    const todoId = await arrangeTask(userId, 'Learn to rebase')
    await db.insert(nodeAssignmentTable).values([
      { nodeId: old.git, todoId, todoText: 'Learn to rebase' },
      { nodeId: old.sql, todoId: null, todoText: 'Write a join' },
    ])

    // Act
    const converted = await call(getMyTree, undefined, as(clerkId))
    const nextVisit = await call(getMyTree, undefined, as(clerkId))

    // Assert — "git" is not added beside "Git".
    expect(converted).toMatchObject({
      id: old.treeId,
      name: 'Skill Tree',
      templateKey: null,
      edges: [],
    })
    expect(
      converted.nodes.map(({ name, assignments }) => [
        name,
        assignments.map(({ todoText }) => todoText),
      ]),
    ).toEqual([
      ['Git', ['Learn to rebase']],
      ['SQL', ['Write a join']],
      ['General', []],
      ['Home', []],
    ])
    expect(new Set(converted.nodes.map(({ x, y }) => `${x} ${y}`)).size).toBe(4)
    expect(nextVisit).toEqual(converted)
  })

  // Value: protects=the lines between a category and its children when one of them was a fixed skill with tasks; fails_when=a line is missing, or the skill stands in another column than its family; no_claim=none beyond protects.
  test('an old skill with tasks takes the place and the lines of the category with its name', async () => {
    // Arrange — "Git" is the parent of "Reviews", "SQL" a child of "Home".
    const { clerkId, userId } = await arrangeAccount([
      { name: 'git' },
      { name: 'Reviews', inside: 'git' },
      { name: 'Home' },
      { name: 'sql', inside: 'Home' },
    ])
    const old = await arrangeOldTree(userId)
    const todoId = await arrangeTask(userId, 'Learn to rebase')
    await db.insert(nodeAssignmentTable).values([
      { nodeId: old.git, todoId, todoText: 'Learn to rebase' },
      { nodeId: old.sql, todoId: null, todoText: 'Write a join' },
    ])

    // Act
    const { nodes, edges } = await call(getMyTree, undefined, as(clerkId))

    // Assert
    const nodeById = new Map(nodes.map((node) => [node.id, node]))
    const families = edges.map(({ fromNodeId, toNodeId }) => {
      const parent = nodeById.get(fromNodeId)!
      const child = nodeById.get(toNodeId)!
      return `${parent.name} > ${child.name}, ${parent.x === child.x ? 'one column' : 'apart'}`
    })
    expect(families).toEqual([
      'Git > Reviews, one column',
      'Home > SQL, one column',
    ])
    expect(namesOf({ nodes })).toEqual([
      'Git',
      'SQL',
      'General',
      'Reviews',
      'Home',
    ])
  })

  // Value: protects=a skill typed on a page that still shows the old tree from its cache; fails_when=the next visit removes it with the untouched fixed skills; no_claim=how long a page keeps its cache.
  test('a skill added to an old tree is still there after the next visit', async () => {
    // Arrange
    const { clerkId, userId } = await arrangeAccount([{ name: 'Home' }])
    const old = await arrangeOldTree(userId)

    // Act
    await call(addSkill, { name: 'Cooking' }, as(clerkId))
    const lateRename = call(
      renameSkill,
      { nodeId: old.git, name: 'Reviews' },
      as(clerkId),
    )

    // Assert — "Git" was untouched and went away with the change.
    await expect(lateRename).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Skill not found',
    })
    expect(namesOf(await call(getMyTree, undefined, as(clerkId)))).toEqual([
      'General',
      'Home',
      'Cooking',
    ])
  })

  // Value: protects=the first change on a page that still shows the old tree; fails_when=the skill to rename or remove is gone before it is changed; no_claim=none beyond protects.
  test('an untouched fixed skill can still be renamed or removed as the first change', async () => {
    // Arrange
    const renaming = await arrangeAccount()
    const renamed = await arrangeOldTree(renaming.userId)
    const removing = await arrangeAccount()
    const removed = await arrangeOldTree(removing.userId)

    // Act
    const afterRename = await call(
      renameSkill,
      { nodeId: renamed.git, name: 'Reviews' },
      as(renaming.clerkId),
    )
    const afterRemove = await call(
      removeSkill,
      { nodeId: removed.git },
      as(removing.clerkId),
    )

    // Assert
    expect(namesOf(afterRename)).toEqual(['Reviews', 'General'])
    expect(namesOf(afterRemove)).toEqual(['General'])
  })

  // Value: protects=two tabs that open the page together; fails_when=every category appears twice; no_claim=none beyond protects.
  test('two visits at the same moment change an old tree only once', async () => {
    // Arrange
    const { clerkId, userId } = await arrangeAccount([{ name: 'Home' }])
    await arrangeOldTree(userId)

    // Act
    const visits = await Promise.all([
      call(getMyTree, undefined, as(clerkId)),
      call(getMyTree, undefined, as(clerkId)),
    ])

    // Assert
    expect(visits.map(namesOf)).toEqual([
      ['General', 'Home'],
      ['General', 'Home'],
    ])
  })

  // Value: protects=a task that is being sorted while an old tree changes; fails_when=its skill is deleted together with it; no_claim=none beyond protects.
  test('a task assigned while an old tree changes keeps its skill', async () => {
    // Arrange
    const { clerkId, userId } = await arrangeAccount()
    const old = await arrangeOldTree(userId)
    const todoId = await arrangeTask(userId, 'Learn to rebase')

    // Act — the assignment is written but not committed when the visit begins.
    const settled = await settleBehindHeldTransaction({
      holdLocks: async (tx) => {
        await tx
          .insert(nodeAssignmentTable)
          .values({ nodeId: old.git, todoId, todoText: 'Learn to rebase' })
      },
      startCall: async () => call(getMyTree, undefined, as(clerkId)),
    })

    // Assert
    expect(settled).toMatchObject({
      value: {
        nodes: [
          { name: 'Git', assignments: [{ todoText: 'Learn to rebase' }] },
          { name: 'General', assignments: [] },
        ],
      },
    })
  })

  // Value: protects=changing the list; fails_when=a change is not kept, another skill moves, or its tasks are lost; no_claim=none beyond protects.
  test('a skill can be added, renamed with its tasks, and removed, and the others stay in place', async () => {
    // Arrange
    const { clerkId, userId } = await arrangeAccount([
      { name: 'Home' },
      { name: 'Garden', inside: 'Home' },
    ])
    const start = await call(getMyTree, undefined, as(clerkId))
    const todoId = await arrangeTask(userId, 'Bake bread')

    // Act
    const added = await call(addSkill, { name: '  Cooking ' }, as(clerkId))
    const cooking = added.nodes.find(({ name }) => name === 'Cooking')!
    await call(assignTask, { nodeId: cooking.id, todoId }, as(clerkId))
    const renamed = await call(
      renameSkill,
      { nodeId: cooking.id, name: 'Baking' },
      as(clerkId),
    )
    const garden = start.nodes.find(({ name }) => name === 'Garden')!
    await call(removeSkill, { nodeId: garden.id }, as(clerkId))
    const end = await call(getMyTree, undefined, as(clerkId))

    // Assert
    expect(renamed.nodes.find(({ id }) => id === cooking.id)).toMatchObject({
      name: 'Baking',
      assignments: [{ todoText: 'Bake bread' }],
    })
    expect(namesOf(end)).toEqual(['General', 'Home', 'Baking'])
    expect(end.edges).toEqual([])
    for (const { id, x, y } of end.nodes)
      expect(added.nodes).toContainEqual(expect.objectContaining({ id, x, y }))
  })

  // Value: protects=skills that can be told apart; fails_when=a second "Home" is saved, or a skill cannot change the letters of its own name; no_claim=none beyond protects.
  test('a name that another skill has is refused, in whatever letters', async () => {
    // Arrange
    const { clerkId } = await arrangeAccount([{ name: 'Home' }])
    const tree = await call(getMyTree, undefined, as(clerkId))
    const [general, home] = tree.nodes

    // Act + Assert
    const refusal = {
      code: 'CONFLICT',
      message: 'There\'s already a skill called "Home".',
    }
    await expect(
      call(addSkill, { name: ' home ' }, as(clerkId)),
    ).rejects.toMatchObject(refusal)
    await expect(
      call(renameSkill, { nodeId: general!.id, name: 'HOME' }, as(clerkId)),
    ).rejects.toMatchObject(refusal)
    expect(
      namesOf(
        await call(
          renameSkill,
          { nodeId: home!.id, name: 'HOME' },
          as(clerkId),
        ),
      ),
    ).toEqual(['General', 'HOME'])
  })

  // Value: protects=the size of the canvas; fails_when=a 43rd skill is saved without a place; no_claim=none beyond protects.
  test('the 43rd skill is refused with a reason', async () => {
    // Arrange
    const { clerkId, userId } = await arrangeAccount()
    await db.insert(categoryTable).values(
      Array.from({ length: 41 }, (_, index) => ({
        name: `Category ${index + 1}`,
        userId,
      })),
    )
    await call(getMyTree, undefined, as(clerkId))

    // Act
    const added = call(addSkill, { name: 'One more' }, as(clerkId))

    // Assert
    await expect(added).rejects.toMatchObject({
      code: 'CONFLICT',
      message: "There's room for 42 skills. Remove one to add another.",
    })
  })

  // Value: protects=tasks of a skill that is being removed; fails_when=one disappears with the skill, also one that is assigned at that moment; no_claim=none beyond protects.
  test('a skill with a task is not removed, also when the task arrives at the same moment', async () => {
    // Arrange
    const { clerkId, userId } = await arrangeAccount()
    const tree = await call(getMyTree, undefined, as(clerkId))
    const nodeId = tree.nodes[0]!.id
    const todoId = await arrangeTask(userId, 'Bake bread')

    // Act — the assignment is written but not committed when the skill is to be removed.
    const settled = await settleBehindHeldTransaction({
      holdLocks: async (tx) => {
        await tx
          .insert(nodeAssignmentTable)
          .values({ nodeId, todoId, todoText: 'Bake bread' })
      },
      startCall: async () => call(removeSkill, { nodeId }, as(clerkId)),
    })

    // Assert
    expect(settled).toMatchObject({
      error: {
        code: 'CONFLICT',
        message: 'Move its tasks to another skill first.',
      },
    })
    expect(await call(getMyTree, undefined, as(clerkId))).toMatchObject({
      nodes: [{ id: nodeId, assignments: [{ todoText: 'Bake bread' }] }],
    })
  })

  // Value: protects=a tree against other accounts; fails_when=a foreign skill is renamed or removed; no_claim=none beyond protects.
  test("another account's skill cannot be renamed or removed", async () => {
    // Arrange
    const owner = await arrangeAccount()
    const stranger = await arrangeAccount()
    const tree = await call(getMyTree, undefined, as(owner.clerkId))
    await call(getMyTree, undefined, as(stranger.clerkId))
    const nodeId = tree.nodes[0]!.id

    // Act + Assert
    const refusal = { code: 'NOT_FOUND', message: 'Skill not found' }
    await expect(
      call(renameSkill, { nodeId, name: 'Mine' }, as(stranger.clerkId)),
    ).rejects.toMatchObject(refusal)
    await expect(
      call(removeSkill, { nodeId }, as(stranger.clerkId)),
    ).rejects.toMatchObject(refusal)
    expect(await call(getMyTree, undefined, as(owner.clerkId))).toEqual(tree)
  })

  // Value: protects=a person who removed every skill; fails_when=the next visit brings the categories back; no_claim=what the page shows then.
  test('a tree without skills stays empty', async () => {
    // Arrange
    const { clerkId } = await arrangeAccount()
    const tree = await call(getMyTree, undefined, as(clerkId))

    // Act
    await call(removeSkill, { nodeId: tree.nodes[0]!.id }, as(clerkId))

    // Assert
    expect(await call(getMyTree, undefined, as(clerkId))).toMatchObject({
      nodes: [],
      edges: [],
    })
  })
})
