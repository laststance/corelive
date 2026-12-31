import { ORPCError, os } from '@orpc/server'

import type { CategoryWithCount } from '@/server/schemas/category'
import {
  AddSkillInputSchema,
  AssignTaskInputSchema,
  RemoveSkillInputSchema,
  RenameSkillInputSchema,
  type NodeEdge,
  type SkillNode,
} from '@/server/schemas/skillTree'
import { findFreePlace, placeGroups } from '@/server/skillPlaces'

const FINISHED_TASKS = [
  'Read the chapter on type',
  'Learn two chords',
  'Bake the first bread',
  'Repair the bicycle light',
  'Write the thank-you letter',
  '英語で日記を書く',
  'Draw the plan of the garden',
  'Sort the photos of the summer',
  'Practice the talk in front of a mirror and write down every place where it was too fast',
  'Swim ten lanes',
  'Learn the names of five trees',
  'Sew the button back on',
] as const

/** How many finished tasks each skill already holds, in the order of the skills. */
const HELD_TASKS = [4, 18, 34, 9, 0, 6, 52, 21, 0, 12] as const

/**
 * Keeps an editable Skill Tree in the page for `?view=skill-tree`.
 * `homeFixture.tsx` mounts it beside the activity router. `skills=empty` has no finished task from the
 * old to-do list, `skills=none` has tasks and no skill.
 * @param categories - The account's categories; every one starts as a skill, like on the server.
 * @example createSkillTreeFixture(categories, new URLSearchParams('skills=none'))
 */
export function createSkillTreeFixture(
  categories: ReadonlyMap<number, CategoryWithCount>,
  parameters: URLSearchParams,
) {
  const mode = parameters.get('skills')
  const createdAt = new Date('2026-11-01T09:00:00.000Z')
  let nextId = 1000
  const takeId = (): number => (nextId += 1)
  const roots = [...categories.values()].filter(
    (category) => category.parentId === null,
  )
  const groups = roots.map((root) => [
    root,
    ...[...categories.values()].filter(
      (category) => category.parentId === root.id,
    ),
  ])
  const places = placeGroups(groups.map((group) => group.length))
  let nodes: SkillNode[] =
    mode === 'none'
      ? []
      : groups.flat().map((category, index) => ({
          id: category.id,
          skillTreeId: 1,
          name: category.name,
          description: null,
          icon: null,
          ...places[index]!,
          assignments: Array.from(
            {
              length:
                mode === 'empty'
                  ? 0
                  : (HELD_TASKS[index % HELD_TASKS.length] ?? 0),
            },
            () => {
              const id = takeId()
              return {
                id,
                nodeId: category.id,
                todoId: id,
                todoText: FINISHED_TASKS[id % FINISHED_TASKS.length]!,
                createdAt: new Date(createdAt.getTime() + id * 60_000),
              }
            },
          ),
        }))
  let edges: NodeEdge[] =
    mode === 'none'
      ? []
      : groups.flatMap((group) =>
          group.slice(1).map((child, index) => ({
            id: takeId(),
            skillTreeId: 1,
            fromNodeId: group[index]!.id,
            toNodeId: child.id,
          })),
        )
  let pool: { id: number; text: string }[] =
    mode === 'empty'
      ? []
      : FINISHED_TASKS.map((text) => ({ id: takeId(), text }))

  const readTree = () => ({
    id: 1,
    userId: 1,
    name: 'My skills',
    templateKey: null,
    nodes,
    edges,
    createdAt,
    updatedAt: createdAt,
  })
  const findNode = (nodeId: number): SkillNode => {
    const node = nodes.find(({ id }) => id === nodeId)
    if (!node)
      throw new ORPCError('NOT_FOUND', { message: 'That skill is gone.' })
    return node
  }
  const refuseTakenName = (name: string, ownId?: number): void => {
    if (nodes.some((node) => node.name === name && node.id !== ownId))
      throw new ORPCError('CONFLICT', {
        message: `There’s already a skill named “${name}”.`,
      })
  }

  return {
    getMyTree: os.handler(readTree),
    getUnassignedPool: os.handler(() => pool),
    assignTask: os.input(AssignTaskInputSchema).handler(({ input }) => {
      const node = findNode(input.nodeId)
      const task = pool.find(({ id }) => id === input.todoId)
      if (!task)
        throw new ORPCError('NOT_FOUND', {
          message: 'Completed todo not found',
        })
      const assignment = {
        id: takeId(),
        nodeId: node.id,
        todoId: task.id,
        todoText: task.text,
        createdAt: new Date(),
      }
      pool = pool.filter(({ id }) => id !== task.id)
      nodes = nodes.map((existing) =>
        existing.id === node.id
          ? { ...existing, assignments: [...existing.assignments, assignment] }
          : existing,
      )
      return assignment
    }),
    unassignTask: os.input(AssignTaskInputSchema).handler(({ input }) => {
      const node = findNode(input.nodeId)
      const assignment = node.assignments.find(
        ({ todoId }) => todoId === input.todoId,
      )
      if (!assignment) return null
      nodes = nodes.map((existing) =>
        existing.id === node.id
          ? {
              ...existing,
              assignments: existing.assignments.filter(
                ({ id }) => id !== assignment.id,
              ),
            }
          : existing,
      )
      pool = [{ id: input.todoId, text: assignment.todoText }, ...pool]
      return assignment
    }),
    addSkill: os.input(AddSkillInputSchema).handler(({ input }) => {
      refuseTakenName(input.name)
      const place = findFreePlace(nodes)
      if (!place)
        throw new ORPCError('CONFLICT', { message: 'The tree is full.' })
      nodes = [
        ...nodes,
        {
          id: takeId(),
          skillTreeId: 1,
          name: input.name,
          description: null,
          icon: null,
          ...place,
          assignments: [],
        },
      ]
      return readTree()
    }),
    renameSkill: os.input(RenameSkillInputSchema).handler(({ input }) => {
      const node = findNode(input.nodeId)
      refuseTakenName(input.name, node.id)
      nodes = nodes.map((existing) =>
        existing.id === node.id ? { ...existing, name: input.name } : existing,
      )
      return readTree()
    }),
    removeSkill: os.input(RemoveSkillInputSchema).handler(({ input }) => {
      const node = findNode(input.nodeId)
      if (node.assignments.length > 0)
        throw new ORPCError('CONFLICT', {
          message: 'Move its tasks to another skill first.',
        })
      nodes = nodes.filter(({ id }) => id !== node.id)
      edges = edges.filter(
        ({ fromNodeId, toNodeId }) =>
          fromNodeId !== node.id && toNodeId !== node.id,
      )
      return readTree()
    }),
  }
}
