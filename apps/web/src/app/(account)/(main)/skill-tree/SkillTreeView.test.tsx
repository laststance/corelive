import { MalformedResponseError, ORPCError } from '@orpc/client'
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { SidebarProvider } from '@/components/ui/sidebar'

import { explainRefusal } from './components/SkillNameDialog'
import { SkillTreeView } from './SkillTreeView'

// Value: protects=checked tasks end up under the chosen skill, once each, and focus stays usable;
// fails_when=a failure drops, repeats or unchecks a task; no_claim=server concurrency
// (skillTree.assignments.test.ts) and real dragging, which browser QA covers.
type MacLine = {
  id: number
  title: string
  completedAt: Date
  category: string
}
const { server, toastError } = vi.hoisted(() => ({
  /** In-memory stand-in for the two lists and the writes the page uses. */
  server: {
    skills: [] as { id: number; name: string; x: number; y: number }[],
    edges: [] as { id: number; fromNodeId: number; toNodeId: number }[],
    assigned: [] as { id: number; nodeId: number; todoId: number }[],
    /** Finished lines from CoreLive for Mac, whose ids can be those of tasks. */
    macLines: [] as MacLine[],
    /** `moves` counts how often a line went to another skill; each time it gets a new number. */
    sortedLines: [] as { lineId: number; nodeId: number; moves?: number }[],
    /** Lines that one answer has; the page then has to ask for the others. */
    linesPerPage: 100,
    /** Holds back the finished lines without a skill until it resolves, like a slow network. */
    beforeLines: Promise.resolve(),
    isSearchUnreachable: false,
    isUndoUnreachable: false,
    isSortUnreachable: false,
    takeOutRequests: 0,
    /** The ids of every request that sorted lines. */
    lineRequests: [] as number[][],
    failingTodoId: null as number | null,
    isTreeUnreachable: false,
    /** The server answers, and says that it failed. */
    hasTreeFailed: false,
    received: [] as number[],
    /** Skills that the page asked to remove, in order. */
    removals: [] as number[],
    beforePoolAnswer: Promise.resolve<void>(undefined),
    beforeSkillAnswer: Promise.resolve<void>(undefined),
    /** Holds an answer back that the server has made already. */
    afterSkillAnswer: Promise.resolve<void>(undefined),
    refuse: (message: string): void => {
      throw new Error(message)
    },
  },
  toastError: vi.fn(),
}))
/** Changes the skills like the server: each write answers with the whole tree. */
const { skillWrites } = vi.hoisted(() => {
  const answer = () => ({
    edges: server.edges,
    nodes: server.skills.map((skill) => ({
      ...skill,
      assignments: server.sortedLines
        .filter(({ nodeId }) => nodeId === skill.id)
        .map(toLineAssignment),
    })),
  })
  const write =
    <Input extends object>(change: (input: Input) => object | void) =>
    (options: object) => ({
      ...options,
      mutationFn: async (input: Input) => {
        // Only a removal names a skill and nothing else.
        const { nodeId, name } = (input ?? {}) as {
          nodeId?: number
          name?: string
        }
        if (nodeId !== undefined && name === undefined)
          server.removals.push(nodeId)
        await server.beforeSkillAnswer
        const extra = change(input) ?? {}
        const made = { ...answer(), ...extra }
        await server.afterSkillAnswer
        return made
      },
    })
  return {
    skillWrites: {
      addSkill: {
        mutationOptions: write((input: { name: string; parentId?: number }) => {
          const { name, parentId } = input
          const taken = server.skills.find(
            (skill) => skill.name.toLowerCase() === name.toLowerCase(),
          )
          if (taken) server.refuse(`There's already a skill called "Git".`)
          server.skills.push({ id: 9, name, x: 0.4, y: 0.4 })
          if (parentId !== undefined)
            server.edges.push({ id: 90, fromNodeId: parentId, toNodeId: 9 })
        }),
      },
      renameSkill: {
        mutationOptions: write(
          (input: {
            nodeId: number
            name?: string
            parentId?: number | null
            expected?: { name?: string }
          }) => {
            const { name, expected } = input
            const now = server.skills.find(({ id }) => id === input.nodeId)
            if (expected?.name !== undefined && expected.name !== now?.name)
              server.refuse('It was changed again since then.')
            server.skills = server.skills.map((skill) =>
              skill.id === input.nodeId && name !== undefined
                ? { ...skill, name }
                : skill,
            )
            if (input.parentId === undefined) return
            server.edges = server.edges.filter(
              ({ toNodeId }) => toNodeId !== input.nodeId,
            )
            if (input.parentId !== null)
              server.edges.push({
                id: 91,
                fromNodeId: input.parentId,
                toNodeId: input.nodeId,
              })
          },
        ),
      },
      restoreSkill: {
        mutationOptions: write(
          (input: {
            name: string
            insideIds: number[]
            completedIds: number[]
          }) => {
            server.skills.push({ id: 9, name: input.name, x: 0.4, y: 0.4 })
            for (const toNodeId of input.insideIds)
              server.edges.push({ id: 92, fromNodeId: 9, toNodeId })
            for (const lineId of input.completedIds)
              server.sortedLines.push({ lineId, nodeId: 9 })
          },
        ),
      },
      startFromCategories: {
        mutationOptions: write(() => {
          server.skills = [
            { id: 21, name: 'General', x: 0.2, y: 0.2 },
            { id: 22, name: 'Home', x: 0.4, y: 0.2 },
          ]
        }),
      },
      clearStartedSkills: {
        mutationOptions: write(({ nodeIds }: { nodeIds: number[] }) => {
          if (server.skills.some(({ id }) => !nodeIds.includes(id)))
            server.refuse('It was changed again since then.')
          server.skills = []
        }),
      },
      removeSkill: {
        mutationOptions: write(
          (input: { nodeId: number; takeOutLines?: boolean }) => {
            const { nodeId } = input
            const removed = {
              name: server.skills.find(({ id }) => id === nodeId)?.name ?? '',
              parentId:
                server.edges.find(({ toNodeId }) => toNodeId === nodeId)
                  ?.fromNodeId ?? null,
              insideIds: server.edges
                .filter(({ fromNodeId }) => fromNodeId === nodeId)
                .map(({ toNodeId }) => toNodeId),
              completedIds: server.sortedLines
                .filter((line) => line.nodeId === nodeId)
                .map(({ lineId }) => lineId),
              todoIds: [],
            }
            if (input.takeOutLines)
              server.sortedLines = server.sortedLines.filter(
                (line) => line.nodeId !== nodeId,
              )
            if (server.assigned.some((task) => task.nodeId === nodeId))
              server.refuse('Move its tasks to another skill first.')
            server.skills = server.skills.filter(({ id }) => id !== nodeId)
            server.edges = server.edges.filter(
              ({ fromNodeId, toNodeId }) =>
                fromNodeId !== nodeId && toNodeId !== nodeId,
            )
            return { removed }
          },
        ),
      },
    },
  }
})

const TASKS = [
  { id: 101, text: 'Fix login bug' },
  { id: 102, text: 'Write the changelog' },
  { id: 103, text: 'Fix flaky test' },
  { id: 104, text: 'Plan the week' },
]
const SKILLS = [
  { id: 1, name: 'Git', x: 0.2, y: 0.2 },
  { id: 2, name: 'APIs', x: 0.6, y: 0.6 },
]

/** The assignment of a sorted line, as the server answers with it.
 * @example toLineAssignment({ lineId: 101, nodeId: 1 }).completedId // => 101
 */
function toLineAssignment({
  lineId,
  nodeId,
  moves = 0,
}: {
  lineId: number
  nodeId: number
  moves?: number
}) {
  return {
    id: 5000 + lineId + moves * 1000,
    nodeId,
    todoId: null,
    completedId: lineId,
    completedAt: new Date('2026-12-30T00:00:00Z'),
    todoText: server.macLines.find(({ id }) => id === lineId)?.title ?? '',
    createdAt: new Date('2026-12-30T00:00:00Z'),
  }
}

/** The assignment of an old web task, as the server answers with it.
 * @example toTaskAssignment({ id: 8104, nodeId: 1, todoId: 104 }).todoText // => 'Plan the week'
 */
function toTaskAssignment(task: {
  id: number
  nodeId: number
  todoId: number
}) {
  return {
    ...task,
    todoText: TASKS.find(({ id }) => id === task.todoId)?.text ?? '',
    createdAt: new Date('2026-12-30T00:00:00Z'),
  }
}

vi.mock('sonner', () => ({ toast: { error: toastError } }))
vi.mock('@/hooks/useClerkQueryReady', () => ({
  useClerkQueryReady: () => true,
}))
vi.mock('@/lib/orpc/client-query', () => ({
  orpc: {
    skillTree: {
      ...skillWrites,
      getMyTree: {
        key: () => ['tree'],
        queryKey: () => ['tree'],
        queryOptions: () => ({
          queryKey: ['tree'],
          queryFn: async () => {
            if (server.isTreeUnreachable) throw new Error('Network error')
            if (server.hasTreeFailed)
              throw new ORPCError('INTERNAL_SERVER_ERROR')
            return {
              edges: server.edges,
              nodes: server.skills.map((skill) => ({
                ...skill,
                assignments: [
                  ...server.assigned
                    .filter(({ nodeId }) => nodeId === skill.id)
                    .map((assignment) => ({
                      ...assignment,
                      todoText: TASKS.find(({ id }) => id === assignment.todoId)
                        ?.text,
                      createdAt: new Date('2026-12-30T00:00:00Z'),
                    })),
                  ...server.sortedLines
                    .filter(({ nodeId }) => nodeId === skill.id)
                    .map(toLineAssignment),
                ],
              })),
            }
          },
        }),
      },
      getUnassignedPool: {
        key: () => ['pool'],
        queryKey: () => ['pool'],
        queryOptions: () => ({
          queryKey: ['pool'],
          queryFn: async () => {
            await server.beforePoolAnswer
            return TASKS.filter(
              ({ id }) => !server.assigned.some(({ todoId }) => todoId === id),
            )
          },
        }),
      },
      assignTask: {
        mutationOptions: (options: object) => ({
          ...options,
          mutationFn: async (input: { nodeId: number; todoId: number }) => {
            server.received.push(input.todoId)
            if (input.todoId === server.failingTodoId)
              throw new Error('Network error')
            server.assigned.push({ id: input.todoId, ...input })
            return {
              id: input.todoId,
              ...input,
              todoText: TASKS.find(({ id }) => id === input.todoId)?.text,
              createdAt: new Date('2026-12-30T00:00:00Z'),
            }
          },
        }),
      },
      listUnsortedLines: {
        key: () => ['lines'],
        infiniteOptions: ({
          input,
        }: {
          input: (cursor: undefined) => { search?: string }
        }) => ({
          queryKey: ['lines', input(undefined)],
          initialPageParam: undefined,
          getNextPageParam: ({ nextCursor }: { nextCursor: string | null }) =>
            nextCursor ?? undefined,
          queryFn: async () => {
            const { search = '' } = input(undefined)
            await server.beforeLines
            if (search && server.isSearchUnreachable)
              throw new Error('Network error')
            const lines = server.macLines.filter(
              ({ id, title }) =>
                title.includes(search) &&
                !server.sortedLines.some(({ lineId }) => lineId === id),
            )
            return {
              lines: lines.slice(0, server.linesPerPage),
              total: lines.length,
              nextCursor:
                lines.length > server.linesPerPage ? 'more lines' : null,
            }
          },
        }),
      },
      sortLines: {
        mutationOptions: (options: object) => ({
          ...options,
          mutationFn: async (input: {
            nodeId: number
            completedIds: number[]
            todoIds: number[]
          }) => {
            if (server.isSortUnreachable) throw new Error('Network error')
            server.lineRequests.push(input.completedIds)
            // A line that was undone on a Mac is not there any more.
            const added = input.completedIds
              .filter((lineId) =>
                server.macLines.some(({ id }) => id === lineId),
              )
              .map((lineId) => ({ lineId, nodeId: input.nodeId }))
            server.sortedLines.push(...added)
            // A task that has another skill by now stays there.
            const tasks = input.todoIds
              .filter(
                (todoId) =>
                  !server.assigned.some((task) => task.todoId === todoId),
              )
              .map((todoId) => ({
                id: 8000 + todoId,
                nodeId: input.nodeId,
                todoId,
              }))
            server.assigned.push(...tasks)
            return [
              ...added.map(toLineAssignment),
              ...tasks.map(toTaskAssignment),
            ]
          },
        }),
      },
      takeOut: {
        mutationOptions: (options: object) => ({
          ...options,
          mutationFn: async ({
            assignmentIds,
          }: {
            assignmentIds: number[]
          }) => {
            server.takeOutRequests += 1
            if (server.isUndoUnreachable) throw new Error('Network error')
            const isTaken = ({ id }: { id: number }): boolean =>
              assignmentIds.includes(id)
            const taken = [
              ...server.sortedLines.map(toLineAssignment),
              ...server.assigned,
            ].filter(isTaken)
            server.sortedLines = server.sortedLines.filter(
              (line) => !isTaken(toLineAssignment(line)),
            )
            server.assigned = server.assigned.filter((task) => !isTaken(task))
            return { assignmentIds: taken.map(({ id }) => id) }
          },
        }),
      },
      moveAssignments: {
        mutationOptions: (options: object) => ({
          ...options,
          mutationFn: async (input: {
            nodeId: number
            assignmentIds: number[]
          }) => {
            const moved = server.sortedLines
              .filter((line) =>
                input.assignmentIds.includes(toLineAssignment(line).id),
              )
              .map((line) => ({
                lineId: line.lineId,
                nodeId: input.nodeId,
                moves: (line.moves ?? 0) + 1,
              }))
            server.sortedLines = [
              ...server.sortedLines.filter(
                ({ lineId }) => !moved.some((line) => line.lineId === lineId),
              ),
              ...moved,
            ]
            return moved.map(toLineAssignment)
          },
        }),
      },
      sortByCategory: {
        mutationOptions: (options: object) => ({
          ...options,
          mutationFn: async () => {
            // Every line has the category "Git" in this stand-in.
            const added = server.macLines
              .filter(
                ({ id }) =>
                  !server.sortedLines.some(({ lineId }) => lineId === id),
              )
              .map(({ id }) => ({ lineId: id, nodeId: 1 }))
            server.sortedLines.push(...added)
            return {
              assignmentIds: added.map((line) => toLineAssignment(line).id),
              skillCount: 1,
              leftCount: 0,
              leftCategories: [],
            }
          },
        }),
      },
    },
  },
}))

beforeEach(() => {
  window.sessionStorage.clear()
  server.skills = [...SKILLS]
  server.assigned = []
  server.edges = []
  server.macLines = []
  server.sortedLines = []
  server.lineRequests = []
  server.linesPerPage = 100
  server.beforeLines = Promise.resolve()
  server.isSearchUnreachable = false
  server.isUndoUnreachable = false
  server.isSortUnreachable = false
  server.takeOutRequests = 0
  server.failingTodoId = null
  server.isTreeUnreachable = false
  server.hasTreeFailed = false
  server.received = []
  server.removals = []
  server.beforePoolAnswer = Promise.resolve()
  server.beforeSkillAnswer = Promise.resolve()
  server.afterSkillAnswer = Promise.resolve()
  server.refuse = (message) => {
    throw new ORPCError('CONFLICT', { message })
  }
  toastError.mockClear()
})
afterEach(() => {
  onlineManager.setOnline(true)
  cleanup()
})

/** An answer that a host or gateway sends instead of the app.
 * @example gatewayAnswer(504)
 */
function gatewayAnswer(status: number): MalformedResponseError {
  return new MalformedResponseError({
    response: { status, headers: {}, body: undefined },
  })
}

let client: QueryClient
/** Renders the page and waits for its skills. */
async function openPage() {
  const user = userEvent.setup()
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <SidebarProvider>
        <SkillTreeView />
      </SidebarProvider>
    </QueryClientProvider>,
  )
  await screen.findByRole('button', {
    name: '4 finished lines without a skill',
  })
  return user
}

/** Renders the page and opens the task panel. */
async function openPanel() {
  const user = await openPage()
  await user.click(
    screen.getByRole('button', { name: '4 finished lines without a skill' }),
  )
  const panel = screen.getByRole('complementary', {
    name: 'Finished lines without a skill',
  })
  return { user, panel }
}

test('tasks checked across two searches are assigned together to the chosen skill', async () => {
  // Arrange
  const { user, panel } = await openPanel()
  const search = within(panel).getByRole('searchbox', {
    name: 'Search finished lines without a skill',
  })
  expect(search).toHaveFocus()
  await user.type(search, 'FIX')
  expect(within(panel).queryByText('Plan the week')).toBeNull()
  await user.click(
    within(panel).getByRole('checkbox', { name: 'Fix login bug' }),
  )
  await user.clear(search)
  await user.type(search, 'week')
  await user.click(
    within(panel).getByRole('checkbox', { name: 'Plan the week' }),
  )
  await user.clear(search)
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))

  // Act
  await user.click(
    within(panel).getByRole('button', { name: 'Add 2 finished lines' }),
  )

  // Assert
  expect(
    await screen.findByText('2 finished lines added to Git.'),
  ).toBeVisible()
  expect(server.received).toEqual([101, 104])
  expect(
    screen.getByRole('button', { name: 'Git, 2 finished lines' }),
  ).toBeVisible()
  expect(
    within(within(panel).getByRole('list')).getAllByRole('listitem'),
  ).toHaveLength(2)
})

test('a failed request stops the rest, reports once and keeps the unassigned tasks checked', async () => {
  // Arrange
  server.failingTodoId = 102
  const { user, panel } = await openPanel()
  for (const name of ['Fix login bug', 'Write the changelog', 'Fix flaky test'])
    await user.click(within(panel).getByRole('checkbox', { name }))
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'APIs' }))

  // Act
  await user.click(
    within(panel).getByRole('button', { name: 'Add 3 finished lines' }),
  )

  // Assert
  expect(
    await screen.findByText('1 finished line added to APIs.'),
  ).toBeVisible()
  expect(server.received).toEqual([101, 102])
  expect(toastError).toHaveBeenCalledExactlyOnceWith(
    'That did not work. Try again.',
  )
  // The refused task returns to the list one render after the message.
  expect(
    await within(panel).findByRole('checkbox', { name: 'Write the changelog' }),
  ).toBeChecked()
  expect(
    within(panel).getByRole('checkbox', { name: 'Fix flaky test' }),
  ).toBeChecked()
  expect(
    within(panel).getByRole('checkbox', { name: 'Plan the week' }),
  ).not.toBeChecked()
  expect(
    within(panel).getByRole('button', { name: 'Add 2 finished lines' }),
  ).toBeVisible()
})

test('a lost connection keeps the page and the checked tasks for another try', async () => {
  // Arrange
  server.failingTodoId = 101
  const { user, panel } = await openPanel()
  await user.click(
    within(panel).getByRole('checkbox', { name: 'Fix login bug' }),
  )
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  server.isTreeUnreachable = true

  // Act
  await user.click(
    within(panel).getByRole('button', { name: 'Add 1 finished line' }),
  )

  // Assert
  await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1))
  expect(
    await within(panel).findByRole('button', { name: 'Add 1 finished line' }),
  ).toBeVisible()
  expect(
    within(panel).getByRole('checkbox', { name: 'Fix login bug' }),
  ).toBeChecked()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('an assigned task shows under its skill even when the tree cannot be read again', async () => {
  // Arrange
  const { user, panel } = await openPanel()
  await user.click(
    within(panel).getByRole('checkbox', { name: 'Fix login bug' }),
  )
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  server.isTreeUnreachable = true

  // Act
  await user.click(
    within(panel).getByRole('button', { name: 'Add 1 finished line' }),
  )

  // Assert
  expect(await screen.findByText('1 finished line added to Git.')).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Git, 1 finished line' }),
  ).toBeVisible()
  expect(within(panel).queryByText('Fix login bug')).toBeNull()
})

test('closing the panel after assigning the last task returns focus to its button', async () => {
  // Arrange
  const { user, panel } = await openPanel()
  for (const { text } of TASKS)
    await user.click(within(panel).getByRole('checkbox', { name: text }))
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  await user.click(
    within(panel).getByRole('button', { name: 'Add 4 finished lines' }),
  )
  expect(
    await screen.findByText('4 finished lines added to Git.'),
  ).toBeVisible()
  expect(
    within(panel).getByText('Every finished line has a skill.'),
  ).toBeVisible()

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(screen.queryByRole('complementary')).toBeNull()
  expect(
    screen.getByRole('button', { name: '0 finished lines without a skill' }),
  ).toHaveFocus()
})

test('an assigned task does not come back while the list is still being read', async () => {
  // Arrange
  const { user, panel } = await openPanel()
  let answerPool = (): void => undefined
  server.beforePoolAnswer = new Promise((resolve) => {
    answerPool = resolve
  })
  await user.click(
    within(panel).getByRole('checkbox', { name: 'Plan the week' }),
  )
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))

  // Act — the tree answers, the list does not yet.
  await user.click(
    within(panel).getByRole('button', { name: 'Add 1 finished line' }),
  )
  await waitFor(() => expect(server.assigned).toHaveLength(1))

  // Assert
  expect(within(panel).queryByText('Plan the week')).toBeNull()
  expect(
    screen.getByRole('button', { name: 'Git, 1 finished line' }),
  ).toBeVisible()
  answerPool()
  expect(await screen.findByText('1 finished line added to Git.')).toBeVisible()
  expect(within(panel).queryByText('Plan the week')).toBeNull()
})

test('Escape closes an open skill select first, then the panel, and returns focus to its button', async () => {
  // Arrange
  const { user, panel } = await openPanel()
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  expect(screen.getByRole('listbox')).toBeVisible()

  // Act / Assert
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(panel).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('complementary')).toBeNull()
  expect(
    screen.getByRole('button', { name: '4 finished lines without a skill' }),
  ).toHaveFocus()
})

// Value: protects=making the list one's own; fails_when=the new skill is not shown or the keyboard position is lost; no_claim=what the server saves (skillTree.skills.test.ts).
test('a typed name becomes a new skill, and focus returns to "Add skill"', async () => {
  // Arrange
  const user = await openPage()

  // Act
  await user.click(screen.getByRole('button', { name: 'Add skill' }))
  await user.keyboard('Cooking{Enter}')

  // Assert
  expect(await screen.findByRole('button', { name: /^Cooking,/ })).toBeVisible()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Add skill' })).toHaveFocus()
})

// Value: protects=tasks that another tab sorted meanwhile; fails_when=the page offers one again as unassigned, or shows its skill empty; no_claim=none beyond protects.
test('after a change of skills both lists show what another tab has sorted', async () => {
  // Arrange
  const user = await openPage()
  server.assigned.push({ id: 101, nodeId: 1, todoId: 101 })

  // Act
  await user.click(screen.getByRole('button', { name: 'Add skill' }))
  await user.keyboard('Cooking{Enter}')

  // Assert
  expect(
    await screen.findByRole('button', {
      name: '3 finished lines without a skill',
    }),
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Git, 1 finished line' }),
  ).toBeVisible()
})

// Value: protects=a task assigned while a skill is being removed; fails_when=the older answer takes it off the page and nothing brings it back; no_claim=none beyond protects.
test('an answer about skills does not hide a task that was assigned meanwhile', async () => {
  // Arrange — the lists cannot be read again after the assignment.
  const { user, panel } = await openPanel()
  await user.click(within(panel).getByRole('checkbox', { name: /Fix login/ }))
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  server.isTreeUnreachable = true
  await user.click(
    within(panel).getByRole('button', { name: 'Add 1 finished line' }),
  )
  await screen.findByText('1 finished line added to Git.')

  // Act — the answer to the removal knows nothing of the task.
  await user.click(screen.getByRole('button', { name: /^APIs,/ }))
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /^APIs,/ })).toBeNull(),
  )

  // Assert
  expect(
    screen.getByRole('button', { name: 'Git, 1 finished line' }),
  ).toBeVisible()
})

// Value: protects=a typed name while the lists change; fails_when=the page turns into "Nothing to assign yet" and takes the dialog with it; no_claim=none beyond protects.
test('a refused name stays although no task is left in the lists', async () => {
  // Arrange — another tab assigned every task, and only that list can be read again.
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: 'Add skill' }))
  server.assigned = TASKS.map(({ id }) => ({ id, nodeId: 1, todoId: id }))
  server.isTreeUnreachable = true

  // Act
  await user.keyboard('git{Enter}')

  // Assert
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(
    await screen.findByText('0 finished lines without a skill', {
      ignore: false,
    }),
  ).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('git')
})

// Value: protects=a refused name; fails_when=the dialog closes, the typed text is gone, or nobody says why; no_claim=when the server refuses.
test('a name that is taken stays in the field with the reason below it', async () => {
  // Arrange
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: 'Add skill' }))

  // Act
  await user.keyboard('git')
  await user.click(screen.getByRole('button', { name: 'Add' }))

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'There\'s already a skill called "Git".',
  )
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('git')
  expect(
    screen.getByRole('textbox', { name: 'Name' }),
  ).toHaveAccessibleDescription('There\'s already a skill called "Git".')
})

// Value: protects=renaming from the skill itself; fails_when=the old name is not offered, another skill changes, or focus is lost; no_claim=the tasks of the skill (skillTree.skills.test.ts).
test('a skill is renamed from its popover, and focus returns to it', async () => {
  // Arrange
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: /^Git,/ }))

  // Act
  await user.click(screen.getByRole('button', { name: 'Rename' }))
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Git')
  await user.keyboard('Reviews{Enter}')

  // Assert
  const renamed = await screen.findByRole('button', { name: /^Reviews,/ })
  await waitFor(() => expect(renamed).toHaveFocus())
  expect(screen.getByRole('button', { name: /^APIs,/ })).toBeVisible()
  expect(screen.queryByRole('button', { name: /^Git,/ })).toBeNull()
})

// Value: protects=removing a skill; fails_when=it stays, or the keyboard position is lost with it; no_claim=none beyond protects.
test('a skill without tasks is removed from its popover, and focus goes to "Add skill"', async () => {
  // Arrange
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: /^Git,/ }))

  // Act
  await user.click(screen.getByRole('button', { name: 'Remove' }))

  // Assert
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /^Git,/ })).toBeNull(),
  )
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: 'Add skill' })).toHaveFocus()
})

// Value: protects=the skill a person opened while another one was being removed; fails_when=the late answer closes it or takes the focus; no_claim=none beyond protects.
test('a late answer to a removal leaves the skill that was opened meanwhile', async () => {
  // Arrange
  const user = await openPage()
  const { promise, resolve: answer } = Promise.withResolvers<void>()
  server.beforeSkillAnswer = promise
  await user.click(screen.getByRole('button', { name: /^Git,/ }))
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: /^APIs,/ }))

  // Act
  answer()

  // Assert
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /^Git,/ })).toBeNull(),
  )
  expect(screen.getByRole('dialog', { name: 'APIs' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Add skill' })).not.toHaveFocus()
})

// Value: protects=what is typed while a name is saved; fails_when=the field takes letters that the closing dialog then drops; no_claim=none beyond protects.
test('the name cannot change while it is being saved', async () => {
  // Arrange
  const user = await openPage()
  const { promise, resolve: answer } = Promise.withResolvers<void>()
  server.beforeSkillAnswer = promise
  await user.click(screen.getByRole('button', { name: 'Add skill' }))

  // Act
  await user.keyboard('Cooking{Enter}')
  await user.keyboard(' and baking')

  // Assert
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Cooking')
  answer()
  expect(await screen.findByRole('button', { name: /^Cooking,/ })).toBeVisible()
})

// Value: protects=a task that another tab gave the skill meanwhile; fails_when=the skill leaves the page although the server kept it; no_claim=none beyond protects.
test('a refused removal says why and keeps the skill', async () => {
  // Arrange
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: /^Git,/ }))
  server.assigned.push({ id: 101, nodeId: 1, todoId: 101 })

  // Act
  await user.click(screen.getByRole('button', { name: 'Remove' }))

  // Assert
  await waitFor(() =>
    expect(toastError).toHaveBeenCalledExactlyOnceWith(
      'Move its tasks to another skill first.',
    ),
  )
  expect(screen.getByRole('dialog', { name: 'Git' })).toBeVisible()
})

// Value: protects=a page without skills; fails_when=it is blank, or tasks can be sent to a skill that is gone; no_claim=none beyond protects.
test('without skills the page says what to do, and checked tasks cannot be assigned', async () => {
  // Arrange
  const { user, panel } = await openPanel()
  await user.click(within(panel).getByRole('checkbox', { name: /Fix login/ }))
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))

  // Act
  for (const name of [/^Git,/, /^APIs,/]) {
    await user.click(screen.getByRole('button', { name }))
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name })).toBeNull(),
    )
  }

  // Assert
  expect(screen.getByText('No skills yet.')).toBeVisible()
  await user.click(
    within(panel).getByRole('button', { name: 'Add 1 finished line' }),
  )
  expect(server.received).toEqual([])
})

// Value: protects=closing the dialog and knowing what happened without a connection; fails_when=the name waits for a connection or a sign-in token, with no word about it; no_claim=how the browser notices that it is offline.
test('without a connection a new name is not sent, the dialog says so and can be closed', async () => {
  // Arrange — nothing would ever answer.
  const user = await openPage()
  server.beforeSkillAnswer = new Promise(() => undefined)
  await user.click(screen.getByRole('button', { name: 'Add skill' }))
  onlineManager.setOnline(false)

  // Act
  await user.keyboard('Cooking{Enter}')

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    "You're offline, so nothing was saved. Try again when you're back online.",
  )
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

// Value: protects=noticing that a skill was not removed; fails_when=the press does nothing and says nothing; no_claim=none beyond protects.
test('without a connection "Remove" says that nothing was saved', async () => {
  // Arrange
  const user = await openPage()
  server.beforeSkillAnswer = new Promise(() => undefined)
  await user.click(screen.getByRole('button', { name: /^Git,/ }))
  onlineManager.setOnline(false)

  // Act
  await user.click(screen.getByRole('button', { name: 'Remove' }))

  // Assert
  await waitFor(() =>
    expect(toastError).toHaveBeenCalledExactlyOnceWith(
      "You're offline, so nothing was saved. Try again when you're back online.",
    ),
  )
})

// Value: protects=removing a second skill while the first answer hangs; fails_when=the press is ignored without a word; no_claim=none beyond protects.
test('another skill can be removed while one is still being removed', async () => {
  // Arrange
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: /^Git,/ }))
  server.beforeSkillAnswer = new Promise(() => undefined)
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  await user.keyboard('{Escape}')
  server.beforeSkillAnswer = Promise.resolve()

  // Act
  await user.click(screen.getByRole('button', { name: /^APIs,/ }))
  await user.click(screen.getByRole('button', { name: 'Remove' }))

  // Assert
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /^APIs,/ })).toBeNull(),
  )
  // The first one is still being removed, so another press asks for nothing.
  await user.click(screen.getByRole('button', { name: /^Git,/ }))
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  expect(server.removals).toEqual([1, 2])
})

// Value: protects=knowing whether a change was saved; fails_when=a refusal sounds like a lost answer, or the other way round; no_claim=which server sends which answer.
test.each([
  {
    answer: 'no answer',
    failure: new TypeError('Failed to fetch'),
    message: "Couldn't confirm that change. Check your skills, then try again.",
  },
  {
    answer: 'a gateway that gave up',
    failure: gatewayAnswer(504),
    message: "Couldn't confirm that change. Check your skills, then try again.",
  },
  {
    answer: 'a host that refuses',
    failure: gatewayAnswer(429),
    message: "Couldn't save that change — try again.",
  },
])('after $answer it says: $message', ({ failure, message }) => {
  // Arrange / Act / Assert
  expect(explainRefusal(failure)).toBe(message)
})

// Value: protects=leaving a dialog whose answer never comes; fails_when=Escape is ignored, the late answer closes the next dialog, or its refusal is lost; no_claim=how long a browser waits.
test('a dialog can be closed while it saves, and its late refusal leaves the next one open', async () => {
  // Arrange
  const user = await openPage()
  const { promise, resolve: answer } = Promise.withResolvers<void>()
  server.beforeSkillAnswer = promise
  await user.click(screen.getByRole('button', { name: 'Add skill' }))
  await user.keyboard('Git{Enter}')

  // Act
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Add skill' }))
  await user.keyboard('Cooking')
  answer()

  // Assert — without the stored name: somebody else can be signed in by then.
  await waitFor(() =>
    expect(toastError).toHaveBeenCalledExactlyOnceWith(
      "Couldn't save that change — try again.",
    ),
  )
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Cooking')
  expect(screen.queryByRole('alert')).toBeNull()
})

// Value: protects=a name that is half typed; fails_when=coming back to the window selects it all, so the next key deletes it; no_claim=when a browser sends the focus event.
test('a half typed name keeps the caret when the window gets the focus again', async () => {
  // Arrange
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: 'Add skill' }))
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' })
  await user.keyboard('Cook')

  // Act
  fireEvent.focus(field)
  await user.keyboard('ing')

  // Assert
  expect(field).toHaveValue('Cooking')
})

// Value: protects=correcting a refused name with the keyboard; fails_when=the focus stays on the page after the button went off; no_claim=that Chrome drops the focus of a button that goes off, which browser QA covers.
test('after a refused name the field has the focus', async () => {
  // Arrange
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: 'Add skill' }))
  await user.keyboard('git')

  // Act
  await user.click(screen.getByRole('button', { name: 'Add' }))
  await screen.findByRole('alert')

  // Assert
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
})

// Value: protects=closing the dialog with the keyboard; fails_when=a refusal takes the focus from "Cancel", so Enter sends the name again; no_claim=none beyond protects.
test('a refusal leaves the focus on "Cancel"', async () => {
  // Arrange
  const user = await openPage()
  const { promise, resolve: answer } = Promise.withResolvers<void>()
  server.beforeSkillAnswer = promise
  await user.click(screen.getByRole('button', { name: 'Add skill' }))
  await user.keyboard('git{Enter}')
  await user.tab()
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()

  // Act
  answer()
  await screen.findByRole('alert')

  // Assert
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
})

// Value: protects=a skill that is gone; fails_when=the answer to an earlier change arrives last and brings it back, while the lists cannot be read; no_claim=the order in which the server saves.
test('an answer that arrives late does not bring back a skill that was removed since', async () => {
  // Arrange — the answer to the first removal was made before the second one, and is still on its way.
  const user = await openPage()
  const { promise, resolve: answer } = Promise.withResolvers<void>()
  server.afterSkillAnswer = promise
  await user.click(screen.getByRole('button', { name: /^Git,/ }))
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  await user.keyboard('{Escape}')
  server.afterSkillAnswer = Promise.resolve()
  server.isTreeUnreachable = true
  await user.click(screen.getByRole('button', { name: /^APIs,/ }))
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /^APIs,/ })).toBeNull(),
  )

  // Act
  answer()
  await waitFor(() => expect(client.isMutating()).toBe(0))

  // Assert
  expect(screen.queryByRole('button', { name: /^Git,/ })).toBeNull()
  expect(screen.queryByRole('button', { name: /^APIs,/ })).toBeNull()
})

/** Finished lines from CoreLive for Mac. One has the number of a task on purpose. */
const MAC_LINES: MacLine[] = [
  { id: 101, title: 'Water the roses' },
  { id: 202, title: 'Bake bread' },
  { id: 203, title: 'Call Mika' },
].map((line) => ({
  ...line,
  completedAt: new Date('2026-12-30T09:00:00Z'),
  category: 'Git',
}))

/** Renders the page with lines from the Mac beside the four old tasks. */
async function openPageWithLines({ unsortedCount = 7 } = {}) {
  const user = userEvent.setup()
  server.macLines = [...MAC_LINES]
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <SidebarProvider>
        <SkillTreeView />
      </SidebarProvider>
    </QueryClientProvider>,
  )
  await screen.findByRole('button', {
    name: `${unsortedCount} finished lines without a skill`,
  })
  return user
}

// Value: protects=people who only use CoreLive for Mac can use this page; fails_when=a line is missing, or a line and a task with the same number are taken for one; no_claim=what the server saves (skillTree.lines.test.ts).
test('lines from the Mac and old tasks are added together, and each stays what it is', async () => {
  // Arrange
  const user = await openPageWithLines()
  await user.click(
    screen.getByRole('button', { name: '7 finished lines without a skill' }),
  )
  const panel = screen.getByRole('complementary', {
    name: 'Finished lines without a skill',
  })
  for (const name of ['Water the roses', 'Bake bread', 'Fix login bug'])
    await user.click(within(panel).getByRole('checkbox', { name }))
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))

  // Act
  await user.click(
    within(panel).getByRole('button', { name: 'Add 3 finished lines' }),
  )

  // Assert
  expect(
    await screen.findByText('3 finished lines added to Git.'),
  ).toBeVisible()
  expect(server.lineRequests).toEqual([[101, 202]])
  expect(server.received).toEqual([101])
  expect(
    screen.getByRole('button', { name: 'Git, 3 finished lines' }),
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: '4 finished lines without a skill' }),
  ).toBeVisible()
})

// Value: protects=one press sorts a history, and one press takes it back; fails_when=Undo is missing or takes something else out; no_claim=which skill a category means (skillTree.lines.test.ts).
test('Add all by category fills the skills, and Undo empties exactly these again', async () => {
  // Arrange
  const user = await openPageWithLines()

  // Act
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))

  // Assert
  expect(
    await screen.findByText('3 finished lines added to 1 skill.'),
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Git, 3 finished lines' }),
  ).toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await screen.findByText('3 finished lines have no skill again.'),
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Git, No finished line yet' }),
  ).toBeVisible()
})

// Value: protects=a wrong press on the cross; fails_when=the line is gone without a word or a way back, or the keyboard loses its place; no_claim=none beyond protects.
test('a line taken out of a skill can be put back, and the keyboard stays in the list', async () => {
  // Arrange
  server.sortedLines = [
    { lineId: 202, nodeId: 1 },
    { lineId: 203, nodeId: 1 },
  ]
  server.macLines = [...MAC_LINES]
  const user = userEvent.setup()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <SidebarProvider>
        <SkillTreeView />
      </SidebarProvider>
    </QueryClientProvider>,
  )
  await user.click(
    await screen.findByRole('button', { name: 'Git, 2 finished lines' }),
  )

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Take Bake bread out of Git' }),
  )

  // Assert
  expect(
    await screen.findByText('1 finished line taken out of Git.'),
  ).toBeVisible()
  expect(server.sortedLines).toEqual([{ lineId: 203, nodeId: 1 }])
  expect(
    screen.getByRole('button', { name: 'Take Call Mika out of Git' }),
  ).toHaveFocus()

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('1 finished line added to Git.')).toBeVisible()
  expect(server.sortedLines).toEqual([
    { lineId: 203, nodeId: 1 },
    { lineId: 202, nodeId: 1 },
  ])
})

test('a line moves to another skill without going back to the list', async () => {
  // Arrange
  const user = await openPageWithLines()
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))
  await user.click(
    await screen.findByRole('button', { name: 'Git, 3 finished lines' }),
  )

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Move Bake bread to another skill' }),
  )
  await user.click(screen.getByRole('menuitem', { name: 'APIs' }))

  // Assert
  expect(await screen.findByText('“Bake bread” is in APIs now.')).toBeVisible()
  expect(server.sortedLines).toContainEqual(
    expect.objectContaining({ lineId: 202, nodeId: 2 }),
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('“Bake bread” is in Git now.')).toBeVisible()
  expect(server.sortedLines).toContainEqual(
    expect.objectContaining({ lineId: 202, nodeId: 1 }),
  )
})

// Value: protects=lines are never lost with a skill, and nobody removes one with lines by accident; fails_when=there is no question, or it does not say what happens to the lines; no_claim=what the server does with them.
test('removing a skill that holds lines asks first and says where they go', async () => {
  // Arrange
  const user = await openPageWithLines()
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))
  await user.click(
    await screen.findByRole('button', { name: 'Git, 3 finished lines' }),
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Remove' }))

  // Assert
  expect(screen.getByRole('alertdialog')).toHaveTextContent(
    'Its 3 finished lines go back to the ones without a skill. They are not deleted.',
  )
  expect(server.removals).toEqual([])

  // Act
  await user.click(screen.getByRole('button', { name: 'Remove skill' }))

  // Assert
  expect(server.removals).toEqual([1])
})

// Value: protects=knowing that nothing was saved; fails_when=the line looks added while there is no connection; no_claim=how the browser notices that it is offline.
test('without a connection a line is not added, and the page says so', async () => {
  // Arrange
  const user = await openPageWithLines()
  onlineManager.setOnline(false)

  // Act
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))

  // Assert
  await waitFor(() =>
    expect(toastError).toHaveBeenCalledExactlyOnceWith(
      "You're offline, so nothing was saved. Try again when you're back online.",
    ),
  )
  expect(server.sortedLines).toEqual([])
})

// Value: protects=a page that could not load comes back without a reload of the browser; fails_when=there is only a message; no_claim=none beyond protects.
test('a page that could not load is asked for again with its button', async () => {
  // Arrange
  server.isTreeUnreachable = true
  const user = userEvent.setup()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <SidebarProvider>
        <SkillTreeView />
      </SidebarProvider>
    </QueryClientProvider>,
  )
  const retry = await screen.findByRole('button', { name: 'Retry Skill Tree' })
  server.isTreeUnreachable = false

  // Act
  await user.click(retry)

  // Assert
  expect(await screen.findByRole('button', { name: /^Git,/ })).toBeVisible()
})

test.each([
  [
    'the connection failed',
    'isTreeUnreachable',
    'Check your connection. Nothing was changed.',
  ],
  [
    'the server failed',
    'hasTreeFailed',
    'CoreLive had a problem. It is not your connection. Nothing was changed.',
  ],
] as const)(
  'a page that could not load says when %s',
  async (_, failure, sentence) => {
    // Arrange
    server[failure] = true
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    // Act
    render(
      <QueryClientProvider client={client}>
        <SidebarProvider>
          <SkillTreeView />
        </SidebarProvider>
      </QueryClientProvider>,
    )

    // Assert
    expect(await screen.findByText(sentence)).toBeVisible()
  },
)

test('a second press on "Add all by category" says that nothing is left, and keeps the undo', async () => {
  // Arrange
  server.assigned = TASKS.map(({ id }) => ({ id, todoId: id, nodeId: 1 }))
  const user = await openPageWithLines({ unsortedCount: 3 })
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))
  await screen.findByText('3 finished lines added to 1 skill.')

  // Act
  await user.click(
    await screen.findByRole('button', { name: 'Add all by category' }),
  )

  // Assert
  expect(
    await screen.findByText('Every finished line has a skill already.'),
  ).toBeVisible()
  expect(screen.getByRole('button', { name: /^Undo/ })).toBeVisible()
})

/** Opens the panel of a page with lines from the Mac. */
async function openPanelWithLines() {
  const user = await openPageWithLines()
  await user.click(
    screen.getByRole('button', { name: '7 finished lines without a skill' }),
  )
  const panel = screen.getByRole('complementary', {
    name: 'Finished lines without a skill',
  })
  return { user, panel }
}

// Value: protects=lines that were sorted a moment ago; fails_when=they stay checked, so the next press moves them out of the skill they are in; no_claim=none beyond protects.
test('a checked line that gets a skill another way is not checked any more', async () => {
  // Arrange
  const { user, panel } = await openPanelWithLines()
  await user.click(within(panel).getByRole('checkbox', { name: 'Bake bread' }))
  expect(
    within(panel).getByRole('button', { name: 'Add 1 finished line' }),
  ).toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))

  // Assert
  expect(
    await screen.findByText('3 finished lines added to 1 skill.'),
  ).toBeVisible()
  expect(within(panel).getByRole('button', { name: 'Add' })).toBeVisible()
})

// Value: protects=nothing is added that a person cannot see; fails_when=a line found by a search disappears from the list with the search, and is added all the same; no_claim=how many lines one answer has.
test('a line found by a search stays in view while it is checked', async () => {
  // Arrange: the first answer has one line, so "Call Mika" comes only with the search.
  server.linesPerPage = 1
  const { user, panel } = await openPanelWithLines()
  const search = within(panel).getByRole('searchbox', {
    name: 'Search finished lines without a skill',
  })
  await user.type(search, 'Mika')
  await user.click(
    await within(panel).findByRole('checkbox', { name: 'Call Mika' }),
  )

  // Act: the page forgets the answer of the search a moment after the field is empty.
  await user.clear(search)
  await act(async () => new Promise((resolve) => setTimeout(resolve, 400)))

  // Assert
  expect(
    within(panel).getByRole('checkbox', { name: 'Water the roses' }),
  ).toBeVisible()
  expect(
    within(panel).getByRole('checkbox', { name: 'Call Mika' }),
  ).toBeChecked()
})

// Value: protects=knowing whether a line is there; fails_when=a search that failed reads as "no line"; no_claim=none beyond protects.
test('a search that did not work says so and can be asked again', async () => {
  // Arrange
  server.linesPerPage = 1
  server.isSearchUnreachable = true
  const { user, panel } = await openPanelWithLines()

  // Act
  await user.type(
    within(panel).getByRole('searchbox', {
      name: 'Search finished lines without a skill',
    }),
    'Mika',
  )

  // Assert
  expect(
    await within(panel).findByText(
      'The search did not work. Check your connection.',
    ),
  ).toBeVisible()
  expect(
    within(panel).queryByText('No finished line without a skill matches.'),
  ).toBeNull()

  // Act
  server.isSearchUnreachable = false
  await user.click(within(panel).getByRole('button', { name: 'Search again' }))

  // Assert
  expect(
    await within(panel).findByRole('checkbox', { name: 'Call Mika' }),
  ).toBeVisible()
})

// Value: protects=the only way back from sorting a whole history; fails_when=opening a skill, or a lost connection, takes the Undo away; no_claim=none beyond protects.
test('Undo of "Add all by category" stays after a look into a skill and after a failed try', async () => {
  // Arrange
  const user = await openPageWithLines()
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))
  await screen.findByText('3 finished lines added to 1 skill.')
  await user.click(screen.getByRole('button', { name: /^Git,/ }))
  await user.keyboard('{Escape}')
  server.isUndoUnreachable = true

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1))

  // Assert
  server.isUndoUnreachable = false
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  expect(
    await screen.findByText('3 finished lines have no skill again.'),
  ).toBeVisible()
  expect(server.sortedLines).toEqual([])
})

test('Undo of several lines is one request', async () => {
  // Arrange
  const { user, panel } = await openPanelWithLines()
  for (const name of ['Water the roses', 'Bake bread', 'Call Mika'])
    await user.click(within(panel).getByRole('checkbox', { name }))
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  await user.click(
    within(panel).getByRole('button', { name: 'Add 3 finished lines' }),
  )
  await screen.findByText('3 finished lines added to Git.')

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await screen.findByText('3 finished lines taken out of Git.'),
  ).toBeVisible()
  expect(server.takeOutRequests).toBe(1)
})

// Value: protects=the page says what the server did; fails_when=a line that was undone on a Mac meanwhile counts as added; no_claim=when the page learns about the undo.
test('a line that was undone on the Mac meanwhile is not reported as added', async () => {
  // Arrange
  const { user, panel } = await openPanelWithLines()
  await user.click(within(panel).getByRole('checkbox', { name: 'Bake bread' }))
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  server.macLines = server.macLines.filter(({ id }) => id !== 202)

  // Act
  await user.click(
    within(panel).getByRole('button', { name: 'Add 1 finished line' }),
  )

  // Assert
  expect(
    await screen.findByText(
      '1 finished line is not added: undone on a Mac, or in another skill by now.',
    ),
  ).toBeVisible()
  expect(screen.queryByText('1 finished line added to Git.')).toBeNull()
  // It is no choice any more, so the next press does not send it again.
  expect(within(panel).getByRole('button', { name: 'Add' })).toBeVisible()
})

test('Cancel in the question of removal returns to the skill', async () => {
  // Arrange
  const user = await openPageWithLines()
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))
  await user.click(
    await screen.findByRole('button', { name: 'Git, 3 finished lines' }),
  )
  await user.click(screen.getByRole('button', { name: 'Remove' }))

  // Act
  await user.click(screen.getByRole('button', { name: 'Cancel' }))

  // Assert
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Git, 3 finished lines' }),
    ).toHaveFocus(),
  )
})

// Value: protects=a wrong name, a wrong skill and a wrong removal can be taken back; fails_when=there is no Undo, or it changes something else; no_claim=the place that a skill gets when it comes back.
test('changes of the skills themselves can be undone', async () => {
  // Arrange
  const user = await openPage()

  // Act: add, and take it back.
  await user.click(screen.getByRole('button', { name: 'Add skill' }))
  await user.keyboard('Cooking{Enter}')
  await screen.findByText('Cooking is added.')
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('Cooking is removed again.')).toBeVisible()
  expect(server.skills.map(({ name }) => name)).toEqual(['Git', 'APIs'])

  // Act: rename, and take it back.
  await user.click(screen.getByRole('button', { name: /^Git,/ }))
  await user.click(screen.getByRole('button', { name: 'Rename' }))
  await user.clear(screen.getByRole('textbox', { name: 'Name' }))
  await user.keyboard('Reviews{Enter}')
  await screen.findByText('Git is called Reviews now.')
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('Reviews is called Git again.')).toBeVisible()
  expect(server.skills.map(({ name }) => name)).toEqual(['Git', 'APIs'])

  // Act: remove, and take it back.
  await user.click(screen.getByRole('button', { name: /^APIs,/ }))
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  await screen.findByText('APIs is removed.')
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('APIs is back.')).toBeVisible()
  expect(server.skills.map(({ name }) => name)).toEqual(['Git', 'APIs'])
})

// Value: protects=a group survives a removal by mistake; fails_when=the question hides what happens to the skills inside, or Undo brings back an empty skill alone; no_claim=the order of the skills afterwards.
test('a removed skill comes back with its lines and the skills inside it', async () => {
  // Arrange: APIs stands in Git, and Git holds a line.
  server.edges = [{ id: 1, fromNodeId: 1, toNodeId: 2 }]
  server.sortedLines = [{ lineId: 202, nodeId: 1 }]
  const user = await openPageWithLines({ unsortedCount: 6 })
  await user.click(screen.getByRole('button', { name: 'Git, 1 finished line' }))
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  expect(screen.getByRole('alertdialog')).toHaveTextContent(
    'Its finished line goes back to the ones without a skill. It is not deleted. APIs then stands on its own.',
  )
  await user.click(screen.getByRole('button', { name: 'Remove skill' }))
  await screen.findByText('Git is removed.')
  expect(server.edges).toEqual([])

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('Git is back.')).toBeVisible()
  const git = server.skills.find(({ name }) => name === 'Git')!
  expect(server.edges).toEqual([
    expect.objectContaining({ fromNodeId: git.id, toNodeId: 2 }),
  ])
  expect(server.sortedLines).toEqual([{ lineId: 202, nodeId: git.id }])
})

// Value: protects=the number of a skill means the same as the number of a category; fails_when=a skill with lines only in the skills inside it shows 0; no_claim=none beyond protects.
test('a skill counts the lines of the skills inside it', async () => {
  // Arrange
  server.edges = [{ id: 1, fromNodeId: 1, toNodeId: 2 }]
  server.sortedLines = [
    { lineId: 202, nodeId: 1 },
    { lineId: 203, nodeId: 2 },
  ]

  // Act
  const user = await openPageWithLines({ unsortedCount: 5 })

  // Assert
  await user.click(
    screen.getByRole('button', { name: 'Git, 2 finished lines' }),
  )
  expect(screen.getByRole('dialog', { name: 'Git' })).toHaveTextContent(
    '1 finished line in the skills inside it',
  )
})

test('an Undo that is refused says why once', async () => {
  // Arrange: another tab gave the new skill a task meanwhile.
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: 'Add skill' }))
  await user.keyboard('Cooking{Enter}')
  await screen.findByText('Cooking is added.')
  server.assigned.push({ id: 77, nodeId: 9, todoId: 104 })

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  await waitFor(() => expect(toastError).toHaveBeenCalled())
  expect(toastError).toHaveBeenCalledExactlyOnceWith(
    'Move its tasks to another skill first.',
  )
})

// Value: protects=a skill that came back shows its lines; fails_when=the page waits for lists that it cannot read; no_claim=none beyond protects.
test('a skill that came back shows its lines when the lists cannot be read again', async () => {
  // Arrange
  server.sortedLines = [{ lineId: 202, nodeId: 1 }]
  const user = await openPageWithLines({ unsortedCount: 6 })
  await user.click(screen.getByRole('button', { name: 'Git, 1 finished line' }))
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  await user.click(screen.getByRole('button', { name: 'Remove skill' }))
  await screen.findByText('Git is removed.')
  server.isTreeUnreachable = true

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('Git is back.')).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Git, 1 finished line' }),
  ).toBeVisible()
})

test('a move that does not work says so beside the lines', async () => {
  // Arrange
  server.sortedLines = [{ lineId: 202, nodeId: 1 }]
  const user = await openPageWithLines({ unsortedCount: 6 })
  await user.click(screen.getByRole('button', { name: 'Git, 1 finished line' }))
  const list = screen.getByRole('dialog', { name: 'Git' })
  server.isUndoUnreachable = true

  // Act
  await user.click(
    within(list).getByRole('button', { name: 'Take Bake bread out of Git' }),
  )

  // Assert
  expect(
    await within(list).findByText(
      'That did not work. What you see here is saved. Try again.',
    ),
  ).toBeVisible()
  expect(await within(list).findByText('Bake bread')).toBeVisible()
})

// Value: protects=the newer choice of another tab; fails_when=saving a name also sends the place that the skill had when the dialog opened; no_claim=two tabs that change the same name.
test('a new name leaves the skill where another tab has put it', async () => {
  // Arrange
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: /^Git,/ }))
  await user.click(screen.getByRole('button', { name: 'Rename' }))
  server.edges = [{ id: 1, fromNodeId: 2, toNodeId: 1 }]

  // Act
  await user.clear(screen.getByRole('textbox', { name: 'Name' }))
  await user.keyboard('Reviews{Enter}')

  // Assert
  expect(await screen.findByText('Git is called Reviews now.')).toBeVisible()
  expect(server.edges).toEqual([{ id: 1, fromNodeId: 2, toNodeId: 1 }])
})

// Value: protects=a sentence and the number beside it never contradict each other; fails_when=the news of an undo come before the lists; no_claim=how long the lists take.
test('the news of "Undo" wait for the new number', async () => {
  // Arrange
  const user = await openPageWithLines()
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))
  await screen.findByText('3 finished lines added to 1 skill.')
  let sendLines = (): void => {}
  server.beforeLines = new Promise((resolve) => {
    sendLines = resolve
  })

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(() => expect(server.sortedLines).toEqual([]))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 100)))

  // Assert
  expect(screen.queryByText('3 finished lines have no skill again.')).toBeNull()

  // Act
  sendLines()

  // Assert
  expect(
    await screen.findByText('3 finished lines have no skill again.'),
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: '7 finished lines without a skill' }),
  ).toBeVisible()
})

/** Opens the list of Git, which holds the three lines of the Mac. */
async function openListOfGit() {
  server.sortedLines = [101, 202, 203].map((lineId) => ({ lineId, nodeId: 1 }))
  const user = await openPageWithLines({ unsortedCount: 4 })
  await user.click(
    screen.getByRole('button', { name: 'Git, 3 finished lines' }),
  )
  return { user, list: screen.getByRole('dialog', { name: 'Git' }) }
}

// Value: protects=several lines go to another skill in one step and back; fails_when=each line needs its own menu, or Undo brings back one of them; no_claim=how the server moves them.
test('checked lines of a skill move together, and Undo brings them all back', async () => {
  // Arrange
  const { user, list } = await openListOfGit()
  await user.click(within(list).getByRole('checkbox', { name: 'Bake bread' }))
  await user.click(within(list).getByRole('checkbox', { name: 'Call Mika' }))

  // Act
  await user.click(
    within(list).getByRole('button', {
      name: 'Move 2 finished lines to another skill',
    }),
  )
  await user.click(screen.getByRole('menuitem', { name: 'APIs' }))

  // Assert
  expect(
    await within(list).findByText('2 finished lines are in APIs now.'),
  ).toBeVisible()
  expect(
    server.sortedLines
      .filter(({ nodeId }) => nodeId === 2)
      .map(({ lineId }) => lineId),
  ).toEqual([202, 203])

  // Act
  await user.click(within(list).getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await within(list).findByText('2 finished lines are in Git now.'),
  ).toBeVisible()
  expect(server.sortedLines.map(({ nodeId }) => nodeId)).toEqual([1, 1, 1])
})

test('checked lines of a skill are taken out in one request', async () => {
  // Arrange
  const { user, list } = await openListOfGit()
  await user.click(within(list).getByRole('checkbox', { name: 'Check all 3' }))

  // Act
  await user.click(
    within(list).getByRole('button', {
      name: 'Take 3 finished lines out of Git',
    }),
  )

  // Assert
  expect(
    await within(list).findByText('3 finished lines taken out of Git.'),
  ).toBeVisible()
  expect(server.takeOutRequests).toBe(1)
  expect(server.sortedLines).toEqual([])
})

// Value: protects=the way back from adding a whole history; fails_when=a small change afterwards takes the Undo away; no_claim=none beyond protects.
test('after another change, everything added by category can still be taken back', async () => {
  // Arrange
  const user = await openPageWithLines()
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))
  await user.click(
    await screen.findByRole('button', { name: 'Git, 3 finished lines' }),
  )
  await user.click(
    screen.getByRole('button', { name: 'Take Bake bread out of Git' }),
  )
  await screen.findByText('1 finished line taken out of Git.')
  await user.keyboard('{Escape}')

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo add all' }))

  // Assert
  expect(
    await screen.findByText('2 finished lines have no skill again.'),
  ).toBeVisible()
  expect(server.sortedLines).toEqual([])
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull()
})

test('the Undo of a line that was taken out is still there after the list is closed', async () => {
  // Arrange
  const { user } = await openListOfGit()
  await user.click(
    screen.getByRole('button', { name: 'Take Bake bread out of Git' }),
  )
  await screen.findByText('1 finished line taken out of Git.')
  await user.keyboard('{Escape}')

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('1 finished line added to Git.')).toBeVisible()
  expect(server.sortedLines).toHaveLength(3)
})

// Value: protects=adding many lines without a mouse in a few presses; fails_when=every line is one Tab and one Space, and the button a long way back; no_claim=other keys.
test('arrow keys, Shift and Command Enter add a range of lines', async () => {
  // Arrange
  const { user, panel } = await openPanelWithLines()
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  within(panel).getByRole('checkbox', { name: 'Water the roses' }).focus()

  // Act
  await user.keyboard(' {ArrowDown}{ArrowDown}{Shift>} {/Shift}')

  // Assert
  expect(
    within(panel).getByRole('checkbox', { name: 'Call Mika' }),
  ).toHaveFocus()
  expect(
    within(panel).getByRole('button', { name: 'Add 3 finished lines' }),
  ).toBeVisible()

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  expect(
    await screen.findByText('3 finished lines added to Git.'),
  ).toBeVisible()
  expect(server.lineRequests).toEqual([[101, 202, 203]])
})

test('without a skill the button that adds lines asks for the first one', async () => {
  // Arrange
  server.skills = []
  const { user, panel } = await openPanelWithLines()
  await user.click(within(panel).getByRole('checkbox', { name: 'Bake bread' }))

  // Act
  await user.click(
    within(panel).getByRole('button', { name: 'Add 1 finished line' }),
  )

  // Assert
  expect(screen.getByRole('dialog', { name: 'Add skill' })).toBeVisible()
})

test('a skill goes into another one and back', async () => {
  // Arrange
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: /^APIs,/ }))
  await user.click(screen.getByRole('button', { name: 'Move APIs' }))

  // Act
  await user.click(screen.getByRole('combobox', { name: 'Inside' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(await screen.findByText('APIs is inside Git now.')).toBeVisible()
  expect(server.edges).toEqual([
    expect.objectContaining({ fromNodeId: 1, toNodeId: 2 }),
  ])

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await screen.findByText('APIs is in its old place again.'),
  ).toBeVisible()
  expect(server.edges).toEqual([])
})

test('a skill that holds others says why it cannot go into another one', async () => {
  // Arrange
  server.edges = [{ id: 1, fromNodeId: 1, toNodeId: 2 }]
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: /^Git,/ }))

  // Act
  await user.click(screen.getByRole('button', { name: 'Move Git' }))

  // Assert
  expect(screen.getByRole('dialog', { name: 'Move Git' })).toHaveTextContent(
    'Git has skills inside, so it cannot go into another one.',
  )
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
})

// Value: protects=an undo takes back only what its own press did; fails_when=the same line, added again by another tab, goes away; no_claim=when this page learns about the other tab.
test('Undo leaves a line that another tab has taken out and added again', async () => {
  // Arrange
  const { user, panel } = await openPanelWithLines()
  await user.click(within(panel).getByRole('checkbox', { name: 'Bake bread' }))
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  await user.click(
    within(panel).getByRole('button', { name: 'Add 1 finished line' }),
  )
  await screen.findByText('1 finished line added to Git.')
  server.sortedLines = [{ lineId: 202, nodeId: 1, moves: 1 }]

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('It was not in Git any more.')).toBeVisible()
  expect(server.sortedLines).toEqual([{ lineId: 202, nodeId: 1, moves: 1 }])
})

test('Undo puts back only the lines that this press has taken out', async () => {
  // Arrange: another tab takes "Bake bread" out while this list still shows it.
  const { user, list } = await openListOfGit()
  await user.click(within(list).getByRole('checkbox', { name: 'Bake bread' }))
  await user.click(within(list).getByRole('checkbox', { name: 'Call Mika' }))
  server.sortedLines = server.sortedLines.filter(({ lineId }) => lineId !== 202)

  // Act
  await user.click(
    within(list).getByRole('button', {
      name: 'Take 2 finished lines out of Git',
    }),
  )

  // Assert
  expect(
    await within(list).findByText('1 finished line taken out of Git.'),
  ).toBeVisible()

  // Act
  await user.click(within(list).getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await within(list).findByText('1 finished line added to Git.'),
  ).toBeVisible()
  expect(server.sortedLines.map(({ lineId }) => lineId)).toEqual([101, 203])
})

test('an Undo that did not work can be pressed again', async () => {
  // Arrange
  const { user, list } = await openListOfGit()
  await user.click(
    within(list).getByRole('button', { name: 'Take Bake bread out of Git' }),
  )
  await within(list).findByText('1 finished line taken out of Git.')
  server.isSortUnreachable = true

  // Act
  await user.click(within(list).getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await within(list).findByText(
      'That did not work. What you see here is saved. Try again.',
    ),
  ).toBeVisible()

  // Act
  server.isSortUnreachable = false
  await user.click(within(list).getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await within(list).findByText('1 finished line added to Git.'),
  ).toBeVisible()
  expect(server.sortedLines).toHaveLength(3)
})

test('pressing "Add all by category" again keeps the way back for the first press', async () => {
  // Arrange: the old tasks have no skill of their category, so the button is still there.
  const user = await openPageWithLines()
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))
  await screen.findByText('3 finished lines added to 1 skill.')

  // Act
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))

  // Assert
  await user.click(await screen.findByRole('button', { name: 'Undo add all' }))
  expect(
    await screen.findByText('3 finished lines have no skill again.'),
  ).toBeVisible()
})

test('a skill comes back with what the server removed, not with what this page still showed', async () => {
  // Arrange: another tab has put one line more into Git.
  server.sortedLines = [{ lineId: 101, nodeId: 1 }]
  const user = await openPageWithLines({ unsortedCount: 6 })
  await user.click(screen.getByRole('button', { name: 'Git, 1 finished line' }))
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  server.sortedLines.push({ lineId: 203, nodeId: 1 })
  await user.click(screen.getByRole('button', { name: 'Remove skill' }))
  await screen.findByText('Git is removed.')

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('Git is back.')).toBeVisible()
  expect(server.sortedLines.map(({ lineId }) => lineId)).toEqual([101, 203])
})

test('the Undo of a new name is refused when another tab has changed the name since', async () => {
  // Arrange
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: /^Git,/ }))
  await user.click(screen.getByRole('button', { name: 'Rename' }))
  await user.clear(screen.getByRole('textbox', { name: 'Name' }))
  await user.keyboard('Reviews{Enter}')
  await screen.findByText('Git is called Reviews now.')
  server.skills = server.skills.map((skill) =>
    skill.id === 1 ? { ...skill, name: 'Code reviews' } : skill,
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await screen.findByText('It was changed again since then.'),
  ).toBeVisible()
  expect(server.skills.map(({ name }) => name)).toEqual([
    'Code reviews',
    'APIs',
  ])
})

test('a panel that was opened empty lets a line be added as soon as there is one', async () => {
  // Arrange
  server.assigned = TASKS.map(({ id }) => ({
    id: 8000 + id,
    nodeId: 2,
    todoId: id,
  }))
  server.sortedLines = [101, 202, 203].map((lineId) => ({ lineId, nodeId: 1 }))
  const user = await openPageWithLines({ unsortedCount: 0 })
  await user.click(
    screen.getByRole('button', { name: '0 finished lines without a skill' }),
  )
  const panel = screen.getByRole('complementary', {
    name: 'Finished lines without a skill',
  })
  expect(within(panel).queryByRole('searchbox')).toBeNull()

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Git, 3 finished lines' }),
  )
  await user.click(
    screen.getByRole('button', { name: 'Take Bake bread out of Git' }),
  )

  // Assert
  expect(await within(panel).findByRole('searchbox')).toBeVisible()
  expect(
    within(panel).getByRole('checkbox', { name: 'Bake bread' }),
  ).toBeVisible()
})

// Value: protects=only lines that a person sees in between are checked; fails_when=the range starts at the old place of a line that a search has moved; no_claim=a range with the mouse, which takes the same way.
test('a range with Shift starts at the line of the last press, also after a search', async () => {
  // Arrange: with "a" typed, "Water the roses" is no longer the first of all lines.
  const { user, panel } = await openPanelWithLines()
  await user.click(within(panel).getByRole('checkbox', { name: 'Call Mika' }))
  await user.type(within(panel).getByRole('searchbox'), 'a')

  // Act
  within(panel).getByRole('checkbox', { name: 'Bake bread' }).focus()
  await user.keyboard('{Shift>} {/Shift}')

  // Assert
  expect(
    within(panel).getByRole('button', { name: 'Add 2 finished lines' }),
  ).toBeVisible()
  expect(
    within(panel).getByRole('checkbox', { name: 'Water the roses' }),
  ).not.toBeChecked()
})

test('lines that could not load say so beside the button', async () => {
  // Arrange: the first answer has one of three lines.
  server.linesPerPage = 1
  const { user, panel } = await openPanelWithLines()
  server.beforeLines = Promise.reject(new Error('Network error'))
  server.beforeLines.catch(() => undefined)

  // Act
  await user.click(within(panel).getByRole('button', { name: 'Show 2 more' }))

  // Assert
  expect(
    await within(panel).findByText('More lines could not load. Try again.'),
  ).toBeVisible()
  expect(
    within(panel).getByRole('button', { name: 'Show 2 more' }),
  ).toBeVisible()
})

// Value: protects=the keys that Help names; fails_when=the menu with the skills takes the same press and covers the result; no_claim=other browsers.
test('Command Enter on the choice of a skill adds the lines and leaves its menu closed', async () => {
  // Arrange
  const { user, panel } = await openPanelWithLines()
  await user.click(within(panel).getByRole('checkbox', { name: 'Bake bread' }))
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  within(panel).getByRole('combobox', { name: 'Skill' }).focus()

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  expect(await screen.findByText('1 finished line added to Git.')).toBeVisible()
  expect(screen.queryByRole('option')).toBeNull()
})

test('the checks in the list of a skill are still there when it opens again', async () => {
  // Arrange
  const { user, list } = await openListOfGit()
  await user.click(within(list).getByRole('checkbox', { name: 'Bake bread' }))

  // Act
  await user.keyboard('{Escape}')
  await user.click(
    screen.getByRole('button', { name: 'Git, 3 finished lines' }),
  )

  // Assert
  expect(screen.getByRole('checkbox', { name: 'Bake bread' })).toBeChecked()
})

// Value: protects=a skill can be split in one go; fails_when=the new skill stays empty, or the lines get lost with a cancelled dialog; no_claim=the place of the new skill.
test('checked lines go into a new skill, and Undo brings them back', async () => {
  // Arrange
  const { user, list } = await openListOfGit()
  await user.click(within(list).getByRole('checkbox', { name: 'Bake bread' }))
  await user.click(within(list).getByRole('checkbox', { name: 'Call Mika' }))
  await user.click(
    within(list).getByRole('button', {
      name: 'Move 2 finished lines to another skill',
    }),
  )

  // Act
  await user.click(screen.getByRole('menuitem', { name: 'New skill…' }))
  await user.keyboard('Cooking{Enter}')

  // Assert
  expect(
    await screen.findByText('2 finished lines are in Cooking now.'),
  ).toBeVisible()
  expect(
    server.sortedLines
      .filter(({ nodeId }) => nodeId === 9)
      .map(({ lineId }) => lineId),
  ).toEqual([202, 203])

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await screen.findByText('2 finished lines are in Git now.'),
  ).toBeVisible()
  expect(server.sortedLines.every(({ nodeId }) => nodeId === 1)).toBe(true)
})

test('a cancelled new skill leaves the lines where they are, still checked', async () => {
  // Arrange
  const { user, list } = await openListOfGit()
  await user.click(within(list).getByRole('checkbox', { name: 'Bake bread' }))
  await user.click(
    within(list).getByRole('button', {
      name: 'Move 1 finished line to another skill',
    }),
  )

  // Act
  await user.click(screen.getByRole('menuitem', { name: 'New skill…' }))
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await user.click(
    screen.getByRole('button', { name: 'Git, 3 finished lines' }),
  )

  // Assert
  expect(screen.getByRole('checkbox', { name: 'Bake bread' })).toBeChecked()
})

test('without a skill, one press makes a skill for each category, and Undo takes them away', async () => {
  // Arrange
  server.skills = []
  const user = await openPageWithLines()

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Make a skill for each category' }),
  )

  // Assert
  expect(
    await screen.findByText('2 skills are made from your categories.'),
  ).toBeVisible()
  expect(screen.getByRole('button', { name: /^Home,/ })).toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('The skills are gone again.')).toBeVisible()
  expect(screen.getByText('No skills yet.')).toBeVisible()
})

// Value: protects=the way back for a whole history; fails_when=a look at another page ends it, or it takes out lines that somebody has moved since; no_claim=a closed tab.
test('after leaving the page, everything added by category can still be taken back', async () => {
  // Arrange
  const user = await openPageWithLines()
  await user.click(screen.getByRole('button', { name: 'Add all by category' }))
  await screen.findByText('3 finished lines added to 1 skill.')
  cleanup()
  server.sortedLines = server.sortedLines.map((line) =>
    line.lineId === 202 ? { lineId: 202, nodeId: 2, moves: 1 } : line,
  )
  await openPageWithLines({ unsortedCount: 4 })

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo add all' }))

  // Assert
  expect(
    await screen.findByText('2 finished lines have no skill again.'),
  ).toBeVisible()
  expect(server.sortedLines).toEqual([{ lineId: 202, nodeId: 2, moves: 1 }])
  expect(screen.queryByRole('button', { name: 'Undo add all' })).toBeNull()
})

// Value: protects=a wrong skill is corrected without checking every line again; fails_when=the undo of an add leaves the lines unchecked; no_claim=lines that somebody checks meanwhile.
test('after the undo of an add the same lines are checked again', async () => {
  // Arrange
  const { user, panel } = await openPanelWithLines()
  await user.click(within(panel).getByRole('checkbox', { name: 'Bake bread' }))
  await user.click(within(panel).getByRole('checkbox', { name: 'Call Mika' }))
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  await user.click(
    within(panel).getByRole('button', { name: 'Add 2 finished lines' }),
  )
  await screen.findByText('2 finished lines added to Git.')

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await screen.findByText('2 finished lines taken out of Git.'),
  ).toBeVisible()
  expect(
    within(panel).getByRole('checkbox', { name: 'Bake bread' }),
  ).toBeChecked()
  expect(
    within(panel).getByRole('button', { name: 'Add 2 finished lines' }),
  ).toBeVisible()
})

// Value: protects=a line that is gone is not offered as checked; fails_when=an undo checks every line of the add, also the one that somebody undid on the Mac; no_claim=the words of the notice.
test('the undo of an add checks only the lines that it took out', async () => {
  // Arrange
  const { user, panel } = await openPanelWithLines()
  await user.click(within(panel).getByRole('checkbox', { name: 'Bake bread' }))
  await user.click(within(panel).getByRole('checkbox', { name: 'Call Mika' }))
  await user.click(within(panel).getByRole('combobox', { name: 'Skill' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  await user.click(
    within(panel).getByRole('button', { name: 'Add 2 finished lines' }),
  )
  await screen.findByText('2 finished lines added to Git.')
  server.sortedLines = server.sortedLines.slice(0, 1)

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await within(panel).findByRole('button', { name: 'Add 1 finished line' }),
  ).toBeVisible()
})
