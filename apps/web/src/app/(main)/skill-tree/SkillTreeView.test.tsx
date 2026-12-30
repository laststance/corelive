import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { SidebarProvider } from '@/components/ui/sidebar'

import { SkillTreeView } from './SkillTreeView'

// Value: protects=checked tasks end up under the chosen skill, once each, and focus stays usable;
// fails_when=a failure drops, repeats or unchecks a task; no_claim=server concurrency
// (skillTree.assignments.test.ts) and real dragging, which browser QA covers.
const { server, toastError } = vi.hoisted(() => ({
  /** In-memory stand-in for the two lists and the two writes the page uses. */
  server: {
    assigned: [] as { id: number; nodeId: number; todoId: number }[],
    failingTodoId: null as number | null,
    isTreeUnreachable: false,
    received: [] as number[],
    beforePoolAnswer: Promise.resolve<void>(undefined),
  },
  toastError: vi.fn(),
}))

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

vi.mock('sonner', () => ({ toast: { error: toastError } }))
vi.mock('@/hooks/useClerkQueryReady', () => ({
  useClerkQueryReady: () => true,
}))
vi.mock('@/lib/orpc/client-query', () => ({
  orpc: {
    skillTree: {
      getMyTree: {
        key: () => ['tree'],
        queryKey: () => ['tree'],
        queryOptions: () => ({
          queryKey: ['tree'],
          queryFn: async () => {
            if (server.isTreeUnreachable) throw new Error('Network error')
            return {
              edges: [],
              nodes: SKILLS.map((skill) => ({
                ...skill,
                assignments: server.assigned
                  .filter(({ nodeId }) => nodeId === skill.id)
                  .map((assignment) => ({
                    ...assignment,
                    todoText: TASKS.find(({ id }) => id === assignment.todoId)
                      ?.text,
                    createdAt: new Date('2026-12-30T00:00:00Z'),
                  })),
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
        mutationOptions: () => ({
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
      unassignTask: {
        mutationOptions: () => ({ mutationFn: async () => null }),
      },
    },
  },
}))

beforeEach(() => {
  server.assigned = []
  server.failingTodoId = null
  server.isTreeUnreachable = false
  server.received = []
  server.beforePoolAnswer = Promise.resolve()
  toastError.mockClear()
})
afterEach(cleanup)

/** Renders the page and opens the task panel. */
async function openPanel() {
  const user = userEvent.setup()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <SidebarProvider>
        <SkillTreeView />
      </SidebarProvider>
    </QueryClientProvider>,
  )
  await user.click(
    await screen.findByRole('button', { name: '4 unassigned tasks' }),
  )
  const panel = screen.getByRole('complementary', { name: 'Unassigned tasks' })
  return { user, panel }
}

test('tasks checked across two searches are assigned together to the chosen skill', async () => {
  // Arrange
  const { user, panel } = await openPanel()
  const search = within(panel).getByRole('searchbox', {
    name: 'Search unassigned tasks',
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
  await user.click(within(panel).getByRole('combobox', { name: 'Assign to' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))

  // Act
  await user.click(
    within(panel).getByRole('button', { name: 'Assign 2 tasks' }),
  )

  // Assert
  expect(await screen.findByText('2 tasks assigned to Git.')).toBeVisible()
  expect(server.received).toEqual([101, 104])
  expect(
    screen.getByRole('button', { name: 'Git, 2 tasks assigned' }),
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
  await user.click(within(panel).getByRole('combobox', { name: 'Assign to' }))
  await user.click(screen.getByRole('option', { name: 'APIs' }))

  // Act
  await user.click(
    within(panel).getByRole('button', { name: 'Assign 3 tasks' }),
  )

  // Assert
  expect(await screen.findByText('1 task assigned to APIs.')).toBeVisible()
  expect(server.received).toEqual([101, 102])
  expect(toastError).toHaveBeenCalledExactlyOnceWith(
    "Couldn't assign task — try again",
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
    within(panel).getByRole('button', { name: 'Assign 2 tasks' }),
  ).toBeVisible()
})

test('a lost connection keeps the page and the checked tasks for another try', async () => {
  // Arrange
  server.failingTodoId = 101
  const { user, panel } = await openPanel()
  await user.click(
    within(panel).getByRole('checkbox', { name: 'Fix login bug' }),
  )
  await user.click(within(panel).getByRole('combobox', { name: 'Assign to' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  server.isTreeUnreachable = true

  // Act
  await user.click(within(panel).getByRole('button', { name: 'Assign 1 task' }))

  // Assert
  await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1))
  expect(
    await within(panel).findByRole('button', { name: 'Assign 1 task' }),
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
  await user.click(within(panel).getByRole('combobox', { name: 'Assign to' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  server.isTreeUnreachable = true

  // Act
  await user.click(within(panel).getByRole('button', { name: 'Assign 1 task' }))

  // Assert
  expect(await screen.findByText('1 task assigned to Git.')).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Git, 1 task assigned' }),
  ).toBeVisible()
  expect(within(panel).queryByText('Fix login bug')).toBeNull()
})

test('closing the panel after assigning the last task returns focus to its button', async () => {
  // Arrange
  const { user, panel } = await openPanel()
  for (const { text } of TASKS)
    await user.click(within(panel).getByRole('checkbox', { name: text }))
  await user.click(within(panel).getByRole('combobox', { name: 'Assign to' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  await user.click(
    within(panel).getByRole('button', { name: 'Assign 4 tasks' }),
  )
  expect(await screen.findByText('4 tasks assigned to Git.')).toBeVisible()
  expect(within(panel).getByText('Every task has a skill.')).toBeVisible()

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(screen.queryByRole('complementary')).toBeNull()
  expect(
    screen.getByRole('button', { name: '0 unassigned tasks' }),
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
  await user.click(within(panel).getByRole('combobox', { name: 'Assign to' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))

  // Act — the tree answers, the list does not yet.
  await user.click(within(panel).getByRole('button', { name: 'Assign 1 task' }))
  await waitFor(() => expect(server.assigned).toHaveLength(1))

  // Assert
  expect(within(panel).queryByText('Plan the week')).toBeNull()
  expect(
    screen.getByRole('button', { name: 'Git, 1 task assigned' }),
  ).toBeVisible()
  answerPool()
  expect(await screen.findByText('1 task assigned to Git.')).toBeVisible()
  expect(within(panel).queryByText('Plan the week')).toBeNull()
})

test('Escape closes an open skill select first, then the panel, and returns focus to its button', async () => {
  // Arrange
  const { user, panel } = await openPanel()
  await user.click(within(panel).getByRole('combobox', { name: 'Assign to' }))
  expect(screen.getByRole('listbox')).toBeVisible()

  // Act / Assert
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(panel).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('complementary')).toBeNull()
  expect(
    screen.getByRole('button', { name: '4 unassigned tasks' }),
  ).toHaveFocus()
})
