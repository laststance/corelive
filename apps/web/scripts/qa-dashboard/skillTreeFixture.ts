import { ORPCError, os } from '@orpc/server'

import type { CategoryWithCount } from '@/server/schemas/category'
import {
  AddSkillInputSchema,
  AssignTaskInputSchema,
  MoveAssignmentsInputSchema,
  RemoveSkillInputSchema,
  RenameSkillInputSchema,
  RestoreSkillInputSchema,
  SortLinesInputSchema,
  TakeOutInputSchema,
  UnsortedLinesInputSchema,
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
 * `homeFixture.tsx` mounts it beside the activity router. `skills=empty` has nothing finished,
 * `skills=none` has finished lines and no skill, and `skills=old` also has tasks of the old web list.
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
  /** The category that each skill started from; a new name does not change it. */
  const startedAs = new Map(
    [...categories.values()].map(({ id, name }) => [id, name]),
  )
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
                completedAt: new Date(createdAt.getTime() - id * 7_200_000),
                todoText: FINISHED_TASKS[id % FINISHED_TASKS.length]!,
                createdAt: new Date(createdAt.getTime() + id * 60_000),
              }
            },
          ),
        }))
  /** Connects every category with the ones inside it. */
  const linkGroups = (): NodeEdge[] =>
    groups.flatMap((group) =>
      group.slice(1).map((child) => ({
        id: takeId(),
        skillTreeId: 1,
        fromNodeId: group[0]!.id,
        toNodeId: child.id,
      })),
    )
  let edges: NodeEdge[] = mode === 'none' ? [] : linkGroups()
  let pool: { id: number; text: string }[] =
    mode === 'old'
      ? FINISHED_TASKS.slice(0, 3).map((text) => ({ id: takeId(), text }))
      : []
  const flatCategories = groups.flat()
  /** Lines without a skill, newest first; there are enough of them for a second page. */
  let lines = Array.from({ length: mode === 'empty' ? 0 : 128 }, (_, index) => {
    const category = flatCategories[(index * 7) % flatCategories.length]!
    const parent = categories.get(category.parentId ?? 0)
    return {
      id: takeId(),
      title: FINISHED_TASKS[(index * 5) % FINISHED_TASKS.length]!,
      completedAt: new Date(Date.now() - index * 5 * 3_600_000),
      category: parent ? `${parent.name} / ${category.name}` : category.name,
      categoryName: category.name,
    }
  })
  type Line = (typeof lines)[number]
  /** Lines that have a skill now, so taking one out can put it back. */
  const sortedLines = new Map<number, Line>()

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

  /** Puts one line into a skill and takes it out of the list. */
  const sortLine = (line: Line, nodeId: number) => {
    const assignment = {
      id: takeId(),
      nodeId,
      todoId: null,
      completedId: line.id,
      completedAt: line.completedAt,
      todoText: line.title,
      createdAt: new Date(),
    }
    lines = lines.filter(({ id }) => id !== line.id)
    sortedLines.set(assignment.id, line)
    nodes = nodes.map((node) =>
      node.id === nodeId
        ? { ...node, assignments: [...node.assignments, assignment] }
        : node,
    )
    return assignment
  }
  /** Puts one old web task into a skill and takes it out of the list. */
  const sortTask = (task: (typeof pool)[number], nodeId: number) => {
    const assignment = {
      id: takeId(),
      nodeId,
      todoId: task.id,
      todoText: task.text,
      createdAt: new Date(),
    }
    pool = pool.filter(({ id }) => id !== task.id)
    nodes = nodes.map((node) =>
      node.id === nodeId
        ? { ...node, assignments: [...node.assignments, assignment] }
        : node,
    )
    return assignment
  }
  const takeOut = (assignmentIds: readonly number[]): number[] => {
    const taken = nodes
      .flatMap(({ assignments }) => assignments)
      .filter(({ id }) => assignmentIds.includes(id))
    for (const { id, todoId, todoText } of taken) {
      const line = sortedLines.get(id)
      if (line) lines = [line, ...lines]
      else if (todoId !== null) pool = [{ id: todoId, text: todoText }, ...pool]
    }
    lines.sort(
      (left, right) => right.completedAt.getTime() - left.completedAt.getTime(),
    )
    nodes = nodes.map((node) => ({
      ...node,
      assignments: node.assignments.filter(
        ({ id }) => !assignmentIds.includes(id),
      ),
    }))
    return taken.map(({ id }) => id)
  }

  return {
    listUnsortedLines: os
      .input(UnsortedLinesInputSchema)
      .handler(({ input: { search = '', cursor, pageSize } }) => {
        const found = lines.filter(({ title, category }) =>
          [title, category].some((text) =>
            text.toLowerCase().includes(search.toLowerCase()),
          ),
        )
        const start = cursor
          ? found.findIndex(({ id }) => id === cursor.id) + 1
          : 0
        const page = found.slice(start, start + pageSize)
        const last = page.at(-1)
        return {
          lines: page,
          total: found.length,
          nextCursor:
            last && start + pageSize < found.length
              ? { id: last.id, completedAt: last.completedAt.toISOString() }
              : null,
        }
      }),
    sortLines: os.input(SortLinesInputSchema).handler(({ input }) => {
      const node = findNode(input.nodeId)
      return [
        ...lines
          .filter(({ id }) => input.completedIds.includes(id))
          .map((line) => sortLine(line, node.id)),
        ...pool
          .filter(({ id }) => input.todoIds.includes(id))
          .map((task) => sortTask(task, node.id)),
      ]
    }),
    sortByCategory: os.handler(() => {
      const assignmentIds: number[] = []
      const filled = new Set<number>()
      for (const line of lines) {
        const node =
          nodes.find(({ name }) => name === line.categoryName) ??
          nodes.find(({ id }) => startedAs.get(id) === line.categoryName)
        if (!node) continue
        assignmentIds.push(sortLine(line, node.id).id)
        filled.add(node.id)
      }
      // Old tasks have the category General in this data.
      const general = nodes.find(({ name }) => name === 'General')
      if (general)
        for (const task of pool) {
          assignmentIds.push(sortTask(task, general.id).id)
          filled.add(general.id)
        }
      return {
        assignmentIds,
        skillCount: filled.size,
        leftCount: lines.length + pool.length,
        leftCategories: [
          ...new Set(lines.map(({ categoryName }) => categoryName)),
        ],
      }
    }),
    takeOut: os.input(TakeOutInputSchema).handler(({ input }) => ({
      assignmentIds: takeOut(input.assignmentIds),
    })),
    moveAssignments: os
      .input(MoveAssignmentsInputSchema)
      .handler(({ input }) => {
        const target = findNode(input.nodeId)
        const moved = nodes
          .flatMap(({ assignments }) => assignments)
          .filter(({ id }) => input.assignmentIds.includes(id))
          // A moved entry has a new number, like on the server.
          .map((assignment) => {
            const line = sortedLines.get(assignment.id)
            const id = takeId()
            if (line) sortedLines.set(id, line)
            return { ...assignment, id, nodeId: target.id }
          })
        nodes = nodes.map((node) => ({
          ...node,
          assignments: [
            ...node.assignments.filter(
              ({ id }) => !input.assignmentIds.includes(id),
            ),
            ...(node.id === target.id ? moved : []),
          ],
        }))
        return moved
      }),
    getMyTree: os.handler(readTree),
    getUnassignedPool: os.handler(() => pool),
    assignTask: os.input(AssignTaskInputSchema).handler(({ input }) => {
      const node = findNode(input.nodeId)
      const task = pool.find(({ id }) => id === input.todoId)
      if (!task)
        throw new ORPCError('NOT_FOUND', {
          message: 'Completed todo not found',
        })
      return sortTask(task, node.id)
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
    startFromCategories: os.handler(() => {
      nodes = groups.flat().map((category, index) => ({
        id: category.id,
        skillTreeId: 1,
        name: category.name,
        description: null,
        icon: null,
        ...places[index]!,
        assignments: [],
      }))
      edges = linkGroups()
      return readTree()
    }),
    clearStartedSkills: os.handler(() => {
      nodes = []
      edges = []
      return readTree()
    }),
    restoreSkill: os.input(RestoreSkillInputSchema).handler(({ input }) => {
      refuseTakenName(input.name)
      const id = takeId()
      const origin = [...categories.values()].find(
        (category) => category.id === input.categoryId,
      )
      if (origin) startedAs.set(id, origin.name)
      const link = (fromNodeId: number, toNodeId: number) => ({
        id: takeId(),
        skillTreeId: 1,
        fromNodeId,
        toNodeId,
      })
      edges = [
        ...edges,
        ...input.insideIds.map((insideId) => link(id, insideId)),
        ...(input.parentId === null ? [] : [link(input.parentId, id)]),
      ]
      nodes = [
        ...nodes,
        {
          id,
          skillTreeId: 1,
          name: input.name,
          description: null,
          icon: null,
          ...(findFreePlace(nodes) ?? { x: 0.5, y: 0.5 }),
          assignments: [],
        },
      ]
      for (const line of lines.filter((candidate) =>
        input.completedIds.includes(candidate.id),
      ))
        sortLine(line, id)
      for (const task of pool.filter((candidate) =>
        input.todoIds.includes(candidate.id),
      ))
        sortTask(task, id)
      return readTree()
    }),
    addSkill: os.input(AddSkillInputSchema).handler(({ input }) => {
      refuseTakenName(input.name)
      const place = findFreePlace(nodes)
      if (!place)
        throw new ORPCError('CONFLICT', { message: 'The tree is full.' })
      const id = takeId()
      if (input.parentId !== undefined)
        edges = [
          ...edges,
          {
            id: takeId(),
            skillTreeId: 1,
            fromNodeId: findNode(input.parentId).id,
            toNodeId: id,
          },
        ]
      nodes = [
        ...nodes,
        {
          id,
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
      const { name = node.name } = input
      refuseTakenName(name, node.id)
      nodes = nodes.map((existing) =>
        existing.id === node.id ? { ...existing, name } : existing,
      )
      if (input.parentId !== undefined)
        edges = [
          ...edges.filter(({ toNodeId }) => toNodeId !== node.id),
          ...(input.parentId === null
            ? []
            : [
                {
                  id: takeId(),
                  skillTreeId: 1,
                  fromNodeId: findNode(input.parentId).id,
                  toNodeId: node.id,
                },
              ]),
        ]
      return readTree()
    }),
    removeSkill: os.input(RemoveSkillInputSchema).handler(({ input }) => {
      const node = findNode(input.nodeId)
      const removed = {
        name: node.name,
        parentId:
          edges.find(({ toNodeId }) => toNodeId === node.id)?.fromNodeId ??
          null,
        insideIds: edges
          .filter(({ fromNodeId }) => fromNodeId === node.id)
          .map(({ toNodeId }) => toNodeId),
        completedIds: node.assignments.flatMap(
          ({ completedId }) => completedId ?? [],
        ),
        todoIds: node.assignments.flatMap(({ todoId }) => todoId ?? []),
        categoryId: [...categories.values()].find(
          ({ name }) => name === startedAs.get(node.id),
        )?.id,
      }
      if (input.takeOutLines) takeOut(node.assignments.map(({ id }) => id))
      if (findNode(node.id).assignments.length > 0)
        throw new ORPCError('CONFLICT', {
          message: 'Move its tasks to another skill first.',
        })
      nodes = nodes.filter(({ id }) => id !== node.id)
      edges = edges.filter(
        ({ fromNodeId, toNodeId }) =>
          fromNodeId !== node.id && toNodeId !== node.id,
      )
      return { ...readTree(), removed }
    }),
  }
}
