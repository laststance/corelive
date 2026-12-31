import { MalformedResponseError, ORPCError } from '@orpc/client'
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import {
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
const { server, toastError } = vi.hoisted(() => ({
  /** In-memory stand-in for the two lists and the writes the page uses. */
  server: {
    skills: [] as { id: number; name: string; x: number; y: number }[],
    assigned: [] as { id: number; nodeId: number; todoId: number }[],
    failingTodoId: null as number | null,
    isTreeUnreachable: false,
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
    edges: [],
    nodes: server.skills.map((skill) => ({ ...skill, assignments: [] })),
  })
  const write =
    <Input extends object>(change: (input: Input) => void) =>
    (options: object) => ({
      ...options,
      mutationFn: async (input: Input) => {
        // Only a removal names a skill and nothing else.
        const { nodeId, name } = input as { nodeId?: number; name?: string }
        if (nodeId !== undefined && name === undefined)
          server.removals.push(nodeId)
        await server.beforeSkillAnswer
        change(input)
        const made = answer()
        await server.afterSkillAnswer
        return made
      },
    })
  return {
    skillWrites: {
      addSkill: {
        mutationOptions: write(({ name }: { name: string }) => {
          const taken = server.skills.find(
            (skill) => skill.name.toLowerCase() === name.toLowerCase(),
          )
          if (taken) server.refuse(`There's already a skill called "Git".`)
          server.skills.push({ id: 9, name, x: 0.4, y: 0.4 })
        }),
      },
      renameSkill: {
        mutationOptions: write((input: { nodeId: number; name: string }) => {
          server.skills = server.skills.map((skill) =>
            skill.id === input.nodeId ? { ...skill, name: input.name } : skill,
          )
        }),
      },
      removeSkill: {
        mutationOptions: write(({ nodeId }: { nodeId: number }) => {
          if (server.assigned.some((task) => task.nodeId === nodeId))
            server.refuse('Move its tasks to another skill first.')
          server.skills = server.skills.filter(({ id }) => id !== nodeId)
        }),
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
            return {
              edges: [],
              nodes: server.skills.map((skill) => ({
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
  server.skills = [...SKILLS]
  server.assigned = []
  server.failingTodoId = null
  server.isTreeUnreachable = false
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
  await screen.findByRole('button', { name: '4 unassigned tasks' })
  return user
}

/** Renders the page and opens the task panel. */
async function openPanel() {
  const user = await openPage()
  await user.click(screen.getByRole('button', { name: '4 unassigned tasks' }))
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
    await screen.findByRole('button', { name: '3 unassigned tasks' }),
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Git, 1 task assigned' }),
  ).toBeVisible()
})

// Value: protects=a task assigned while a skill is being removed; fails_when=the older answer takes it off the page and nothing brings it back; no_claim=none beyond protects.
test('an answer about skills does not hide a task that was assigned meanwhile', async () => {
  // Arrange — the lists cannot be read again after the assignment.
  const { user, panel } = await openPanel()
  await user.click(within(panel).getByRole('checkbox', { name: /Fix login/ }))
  await user.click(within(panel).getByRole('combobox', { name: 'Assign to' }))
  await user.click(screen.getByRole('option', { name: 'Git' }))
  server.isTreeUnreachable = true
  await user.click(within(panel).getByRole('button', { name: 'Assign 1 task' }))
  await screen.findByText('1 task assigned to Git.')

  // Act — the answer to the removal knows nothing of the task.
  await user.click(screen.getByRole('button', { name: /^APIs,/ }))
  await user.click(screen.getByRole('button', { name: 'Remove' }))
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: /^APIs,/ })).toBeNull(),
  )

  // Assert
  expect(
    screen.getByRole('button', { name: 'Git, 1 task assigned' }),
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
    await screen.findByText('0 unassigned tasks', { ignore: false }),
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
  await user.click(within(panel).getByRole('combobox', { name: 'Assign to' }))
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
  await user.click(within(panel).getByRole('button', { name: 'Assign 1 task' }))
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
