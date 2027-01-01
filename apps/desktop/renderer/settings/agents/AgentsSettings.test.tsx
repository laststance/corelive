// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import type {
  AgentChange,
  AgentConnection,
  AgentRow,
} from '@corelive/desktop-contract/agents'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'

import { ElectronSettingsPage } from '../ElectronSettingsPage'
import { renderWithSettings } from '../settingsTestkit'

import { AgentsSettings } from './AgentsSettings'

const claude = (connection: AgentConnection): AgentRow => ({
  id: 'claude',
  name: 'Claude Code',
  connection,
  alsoReads: null,
  hint: null,
})
const devin = (connection: AgentConnection): AgentRow => ({
  id: 'devin',
  name: 'Devin CLI',
  connection,
  alsoReads: 'claude',
  hint: null,
})
const gemini = (connection: AgentConnection): AgentRow => ({
  id: 'gemini',
  name: 'Gemini CLI',
  connection,
  alsoReads: null,
  hint: 'Gemini CLI uses CoreLive in folders that you trust.',
})

/** The line of one agent, found by its name. */
const rowOf = (name: string): HTMLElement => {
  const row = screen
    .getAllByRole('listitem')
    .find((item) => within(item).queryByRole('heading', { name }))
  if (!row) throw new Error(`No row for ${name}`)
  return row
}

// Value: protects=the start of Settings; fails_when=opening Settings starts the login shell or an agent before the person asks for this section; no_claim=what main runs, which agentConnections covers.
test('agents are looked for only when their section opens, and again when the window comes back', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    agents: { agents: [claude({ state: 'off' })] },
  })
  const callsBefore = fake.api.agents.list.mock.calls.length

  // Act
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Current settings section' }),
    'Connections',
  )
  const row = await screen.findByRole('button', { name: 'Connect Claude Code' })
  fake.api.agents.list.mockResolvedValueOnce({
    place: 'ready',
    isShellSilent: false,
    helper: '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
    agents: [claude({ state: 'on' })],
  })
  act(() => void window.dispatchEvent(new Event('focus')))

  // Assert
  expect(callsBefore).toBe(0)
  expect(row).toBeVisible()
  expect(
    await screen.findByRole('button', { name: 'Disconnect Claude Code' }),
  ).toBeVisible()
  expect(fake.api.agents.list).toHaveBeenCalledTimes(2)
})

// Value: protects=what a person reads about each agent; fails_when=a state has the wrong words or a button that cannot work; no_claim=none beyond protects.
test.each<[string, AgentConnection, string, string | null]>([
  ['connected', { state: 'on' }, 'Connected', 'Disconnect Claude Code'],
  ['not connected', { state: 'off' }, 'Not connected', 'Connect Claude Code'],
  [
    'not installed',
    { state: 'missing' },
    'Not installed',
    'Install page of Claude Code',
  ],
  [
    'connected to another copy',
    { state: 'other', app: '~/Downloads/CoreLive.app' },
    'Connected to another copy of CoreLive: ~/Downloads/CoreLive.app',
    'Connect again Claude Code',
  ],
  [
    'using the name for something else',
    { state: 'other', app: null },
    'Claude Code has something else under the name corelive. Connect again puts CoreLive in its place.',
    'Connect again Claude Code',
  ],
  [
    'not readable',
    { state: 'unreadable', file: '~/.claude.json' },
    'CoreLive cannot read ~/.claude.json, so it changes nothing there. Correct the file, and come back to this window.',
    null,
  ],
])(
  'an agent that is %s says so and offers what helps',
  async (_name, connection, text, button) => {
    // Arrange / Act
    await renderWithSettings(<AgentsSettings />, {
      agents: { agents: [claude(connection)] },
    })

    // Assert
    const row = rowOf('Claude Code')
    expect(within(row).getByText(text)).toBeVisible()
    const buttons = within(row).queryAllByRole('button')
    expect(buttons.map((found) => found.getAttribute('aria-label'))).toEqual(
      button === null ? [] : [button],
    )
  },
)

// Value: protects=the press on Connect with the keyboard; fails_when=the focus is lost, the state is not announced, the next step is missing, or the question is not copied; no_claim=none beyond protects.
test('Connect says what comes next, keeps the focus, and copies the question', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />, {
    agents: { agents: [gemini({ state: 'off' })] },
  })
  fake.api.agents.change.mockResolvedValueOnce({
    agent: gemini({ state: 'on' }),
    failure: null,
  })
  const button = screen.getByRole('button', { name: 'Connect Gemini CLI' })
  button.focus()

  // Act
  await user.keyboard('{Enter}')

  // Assert
  expect(fake.api.agents.change).toHaveBeenCalledExactlyOnceWith('gemini', true)
  const disconnect = await screen.findByRole('button', {
    name: 'Disconnect Gemini CLI',
  })
  expect(disconnect).toHaveFocus()
  expect(disconnect).toHaveAccessibleDescription('Connected')
  const announced = within(rowOf('Gemini CLI'))
    .getAllByRole('status')
    .map((region) => region.textContent)
  expect(announced).toContain('Connected')
  expect(announced).toContain('Start a new session in Gemini CLI and ask:')
  const question = within(rowOf('Gemini CLI')).getByRole('code')
  expect(question).toBeVisible()
  expect(question).toHaveTextContent('What did I finish today?')
  expect(
    screen.getByText('Gemini CLI uses CoreLive in folders that you trust.'),
  ).toBeVisible()

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Copy the question for Gemini CLI' }),
  )

  // Assert
  expect(fake.api.agents.copy).toHaveBeenCalledExactlyOnceWith(
    'What did I finish today?',
  )
  expect(await screen.findByText('Copied.')).toBeVisible()
})

// Value: protects=one command for one press; fails_when=a second press while the command runs starts another one, or the row does not say that it works; no_claim=that main runs one command, which agentConnections covers.
test('while a command runs the row says so and takes no second press', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />, {
    agents: { agents: [claude({ state: 'off' })] },
  })
  let answer!: (change: AgentChange) => void
  fake.api.agents.change.mockReturnValueOnce(
    new Promise((resolve) => (answer = resolve)),
  )
  const button = screen.getByRole('button', { name: 'Connect Claude Code' })
  button.focus()

  // Act
  await user.keyboard('{Enter}{Enter}')

  // Assert
  expect(screen.getByText('Connecting…')).toBeVisible()
  expect(button).toHaveAttribute('aria-disabled', 'true')
  expect(button).toHaveFocus()
  expect(fake.api.agents.change).toHaveBeenCalledTimes(1)
  await act(async () =>
    answer({ agent: claude({ state: 'on' }), failure: null }),
  )
  expect(button).toHaveAttribute('aria-disabled', 'false')
})

// Value: protects=the way back; fails_when=Disconnect asks for the wrong thing or hides that an open session goes on; no_claim=none beyond protects.
test('Disconnect says that an open session may keep CoreLive', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />, {
    agents: { agents: [claude({ state: 'on' })] },
  })
  fake.api.agents.change.mockResolvedValueOnce({
    agent: claude({ state: 'off' }),
    failure: null,
  })

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Disconnect Claude Code' }),
  )

  // Assert
  expect(fake.api.agents.change).toHaveBeenCalledExactlyOnceWith(
    'claude',
    false,
  )
  expect(
    await screen.findByText(
      'A session that was open may keep CoreLive until you end it.',
    ),
  ).toBeVisible()
})

// Value: protects=the way out when an agent does not do it; fails_when=the reason or the command is missing, or the message stays after the person did it in Terminal; no_claim=none beyond protects.
test.each<[AgentChange['failure'], string]>([
  [
    { reason: 'refused', command: 'claude mcp add corelive -- /helper' },
    'Claude Code did not make the change. Run this command in Terminal to see why:',
  ],
  [
    { reason: 'timeout', command: 'claude mcp add corelive -- /helper' },
    'Claude Code did not answer in time. Try again, or run this command in Terminal:',
  ],
  [
    { reason: 'shell-silent', command: 'claude mcp add corelive -- /helper' },
    'Your login shell did not answer, so CoreLive does not know where Claude Code keeps its settings. Try again, or run this command in Terminal:',
  ],
])(
  'a change that failed (%o) gives the command, until the agent is connected',
  async (failure, text) => {
    // Arrange
    const user = userEvent.setup()
    const { fake } = await renderWithSettings(<AgentsSettings />, {
      agents: { agents: [claude({ state: 'off' })] },
    })
    fake.api.agents.change.mockResolvedValueOnce({
      agent: claude({ state: 'off' }),
      failure,
    })

    // Act
    await user.click(
      screen.getByRole('button', { name: 'Connect Claude Code' }),
    )
    const message = await screen.findByRole('alert')
    const messageText = message.textContent
    await user.click(
      screen.getByRole('button', { name: 'Copy the command for Claude Code' }),
    )
    fake.api.agents.list.mockResolvedValueOnce({
      place: 'ready',
      isShellSilent: false,
      helper: '/helper',
      agents: [claude({ state: 'on' })],
    })
    act(() => void window.dispatchEvent(new Event('focus')))

    // Assert
    expect(messageText).toBe(text)
    expect(fake.api.agents.copy).toHaveBeenCalledExactlyOnceWith(
      'claude mcp add corelive -- /helper',
    )
    await waitFor(() =>
      expect(screen.queryByRole('alert')).not.toBeInTheDocument(),
    )
    expect(
      screen.getByRole('button', { name: 'Disconnect Claude Code' }),
    ).toBeVisible()
  },
)

// Value: protects=a press that main cannot answer; fails_when=the row works for ever or claims a change; no_claim=none beyond protects.
test('a press without an answer from main can be made again', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />, {
    agents: { agents: [claude({ state: 'off' })] },
  })
  fake.api.agents.change.mockRejectedValueOnce(new Error('IPC'))

  // Act
  await user.click(screen.getByRole('button', { name: 'Connect Claude Code' }))

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'CoreLive could not ask for the change. Please try again.',
  )
  expect(
    screen.getByRole('button', { name: 'Connect Claude Code' }),
  ).toHaveAttribute('aria-disabled', 'false')
})

// Value: protects=the answer of a press; fails_when=a look that began before the press puts the old state back; no_claim=none beyond protects.
test('a slow look that began before Connect does not hide the new state', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />, {
    agents: { agents: [claude({ state: 'off' })] },
  })
  const before = await fake.api.agents.list()
  let endLook!: (list: typeof before) => void
  fake.api.agents.list
    .mockReturnValueOnce(new Promise((resolve) => (endLook = resolve)))
    .mockResolvedValue({ ...before, agents: [claude({ state: 'on' })] })
  fake.api.agents.change.mockResolvedValueOnce({
    agent: claude({ state: 'on' }),
    failure: null,
  })

  // Act
  act(() => void window.dispatchEvent(new Event('focus')))
  await user.click(screen.getByRole('button', { name: 'Connect Claude Code' }))
  await act(async () => endLook(before))

  // Assert
  expect(
    screen.getByRole('button', { name: 'Disconnect Claude Code' }),
  ).toBeVisible()
})

// Value: protects=what "Not connected" means for an agent that also reads the servers of another one; fails_when=the row hides that CoreLive is still reachable; no_claim=none beyond protects.
test('Devin CLI says that it also uses the connection of Claude Code', async () => {
  // Arrange / Act
  await renderWithSettings(<AgentsSettings />, {
    agents: { agents: [claude({ state: 'on' }), devin({ state: 'off' })] },
  })

  // Assert
  expect(
    within(rowOf('Devin CLI')).getByText(
      'Not connected. Devin CLI also uses the connection of Claude Code.',
    ),
  ).toBeVisible()
})

// Value: protects=a CoreLive that runs from Downloads; fails_when=it offers a connection that would be lost, or gives the path that goes away; no_claim=none beyond protects.
test('outside of Applications the section offers the move first and connects nothing', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />, {
    agents: {
      place: 'outside-applications',
      agents: [claude({ state: 'off' })],
    },
    place: {
      needsMove: true,
      isMoving: false,
      message: 'CoreLive is not in your Applications folder yet.',
    },
  })

  // Act
  const move = screen.getByRole('button', { name: 'Move to Applications' })
  await user.click(move)

  // Assert
  expect(fake.api.place.move).toHaveBeenCalledTimes(1)
  expect(fake.api.agents.change).not.toHaveBeenCalled()
  expect(
    screen.getByText('CoreLive is not in your Applications folder yet.'),
  ).toBeVisible()
  expect(
    screen.getByText(
      'An agent would lose CoreLive here. Connect your agents after the move.',
    ),
  ).toBeVisible()
  expect(within(rowOf('Claude Code')).getByText('Not connected')).toBeVisible()
  expect(screen.queryAllByRole('button')).toEqual([move])
})

// Value: protects=what a person has to know before connecting, and every agent that is not in the list; fails_when=a sentence or the command is missing; no_claim=none beyond protects.
test('the section says what an agent can do and has the command for other agents', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />)
  // What an agent may do stands there before anybody presses a button.
  expect(
    screen.getByText(
      'A connected agent can read and change your notes, finished lines (also those from Chrome), categories and settings, and may send what it reads to the company that runs its model. CoreLive does not ask before each step.',
    ),
  ).toBeVisible()

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Copy the command of CoreLive' }),
  )

  // Assert
  expect(fake.api.agents.copy).toHaveBeenCalledExactlyOnceWith(
    '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
  )
})

// Value: protects=copying when macOS refuses it; fails_when=the row says copied, or blames a browser; no_claim=none beyond protects.
test('a command that cannot be copied can be selected by hand', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />)
  fake.api.agents.copy.mockRejectedValueOnce(new Error('IPC'))

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Copy the command of CoreLive' }),
  )

  // Assert
  expect(
    await screen.findByText('Could not copy it. Select the text and copy it.'),
  ).toBeVisible()
})

// Value: protects=the way to an agent that is not installed; fails_when=the press opens the page of another agent or sends an address; no_claim=the address itself, which agentTable holds.
test('Install page opens the page of that agent', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />, {
    agents: { agents: [devin({ state: 'missing' })] },
  })

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Install page of Devin CLI' }),
  )

  // Assert
  expect(fake.api.agents.openInstallPage).toHaveBeenCalledExactlyOnceWith(
    'devin',
  )
})

// Value: protects=the section when main cannot answer; fails_when=it says "Looking" for ever; no_claim=none beyond protects.
test('when the agents cannot be looked for, the section says so and tries again later', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />)
  fake.api.agents.list.mockRejectedValueOnce(new Error('IPC'))

  // Act
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Current settings section' }),
    'Connections',
  )
  const message = await screen.findByText(
    'CoreLive could not look for agents. Come back to this window to try again.',
  )
  act(() => void window.dispatchEvent(new Event('focus')))

  // Assert
  await waitFor(() => expect(message).not.toBeInTheDocument())
  expect(screen.getByText('Another agent')).toBeVisible()
})

// Value: protects=the way to Terminal and back; fails_when=the command or the reason is gone because Settings hides when another app comes to the front; no_claim=none beyond protects.
test('a failed change is still explained after Settings was hidden', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    agents: { agents: [claude({ state: 'off' })] },
  })
  fake.api.agents.change.mockResolvedValueOnce({
    agent: claude({ state: 'off' }),
    failure: { reason: 'refused', command: 'claude mcp add' },
  })
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })
  await user.selectOptions(menu, 'Connections')
  await user.click(
    await screen.findByRole('button', { name: 'Connect Claude Code' }),
  )

  // Act
  act(() => fake.hideWindow())
  await user.selectOptions(menu, 'Connections')

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Claude Code did not make the change. Run this command in Terminal to see why:',
  )
  expect(within(rowOf('Claude Code')).getByRole('code')).toHaveTextContent(
    'claude mcp add',
  )
})

// Value: protects=what a person believes after Disconnect; fails_when=a state that nobody could read counts as disconnected, or the keyboard focus is lost with the button; no_claim=none beyond protects.
test('Disconnect that ends in an unknown state claims nothing and keeps the focus in the row', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />, {
    agents: { agents: [claude({ state: 'on' })] },
  })
  fake.api.agents.change.mockResolvedValueOnce({
    agent: claude({ state: 'unreadable', file: null }),
    failure: null,
  })
  screen.getByRole('button', { name: 'Disconnect Claude Code' }).focus()

  // Act
  await user.keyboard('{Enter}')

  // Assert
  expect(
    await screen.findByText(
      'Claude Code did not say whether it is connected. Come back to this window to ask again.',
    ),
  ).toBeVisible()
  expect(
    screen.queryByText(/A session that was open may keep CoreLive/),
  ).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Claude Code' })).toHaveFocus()
})

// Value: protects=an entry of the agent that nobody has looked at; fails_when=Disconnect without an answer of the shell shows a command, or does not say what happened and what to do; no_claim=when main leaves the command out, which agentConnections.test.ts covers.
test('Disconnect without an answer of the shell says that nothing was changed, and shows no command', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />, {
    agents: { agents: [claude({ state: 'on' })] },
  })
  fake.api.agents.change.mockResolvedValueOnce({
    agent: claude({ state: 'on' }),
    failure: { reason: 'shell-silent', command: null },
  })

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Disconnect Claude Code' }),
  )

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    /^Your login shell did not answer, so CoreLive does not know where Claude Code keeps its settings\. Nothing was changed\. Please try again\.$/,
  )
  expect(within(rowOf('Claude Code')).queryByRole('code')).toBeNull()
  expect(
    screen.queryByRole('button', { name: 'Copy the command for Claude Code' }),
  ).toBeNull()
  expect(
    screen.getByRole('button', { name: 'Disconnect Claude Code' }),
  ).toBeVisible()
})

// Value: protects=the list of someone whose login shell hangs; fails_when=nothing says why an agent may be missing; no_claim=none beyond protects.
test('the section says when it could look in the usual folders only', async () => {
  // Arrange / Act
  await renderWithSettings(<AgentsSettings />, {
    agents: { isShellSilent: true, agents: [claude({ state: 'missing' })] },
  })

  // Assert
  expect(
    screen.getByText(
      'Your login shell did not answer, so CoreLive looked for agents in the usual folders only.',
    ),
  ).toBeVisible()
})

// Value: protects=a row whose agent was changed in Terminal; fails_when=an old failure comes back although nothing failed since; no_claim=none beyond protects.
test('a failure is over as soon as the state of the agent changes', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />, {
    agents: { agents: [claude({ state: 'off' })] },
  })
  fake.api.agents.change.mockResolvedValueOnce({
    agent: claude({ state: 'off' }),
    failure: { reason: 'refused', command: 'claude mcp add' },
  })
  await user.click(screen.getByRole('button', { name: 'Connect Claude Code' }))
  await screen.findByRole('alert')
  const list = await fake.api.agents.list()

  // Act
  for (const state of ['on', 'off'] as const) {
    fake.api.agents.list.mockResolvedValueOnce({
      ...list,
      agents: [claude({ state })],
    })
    act(() => void window.dispatchEvent(new Event('focus')))
    await screen.findByRole('button', {
      name: state === 'on' ? 'Disconnect Claude Code' : 'Connect Claude Code',
    })
  }

  // Assert
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

// Value: protects=the keyboard focus of someone who went on to another row; fails_when=the answer of a slow agent takes it away; no_claim=none beyond protects.
test('an answer that comes late leaves the focus where it is', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<AgentsSettings />, {
    agents: { agents: [claude({ state: 'on' }), devin({ state: 'off' })] },
  })
  let answer!: (change: AgentChange) => void
  fake.api.agents.change.mockReturnValueOnce(
    new Promise((resolve) => (answer = resolve)),
  )
  await user.click(
    screen.getByRole('button', { name: 'Disconnect Claude Code' }),
  )
  const other = screen.getByRole('button', { name: 'Connect Devin CLI' })
  other.focus()

  // Act
  await act(async () =>
    answer({
      agent: claude({ state: 'unreadable', file: null }),
      failure: null,
    }),
  )

  // Assert
  expect(other).toHaveFocus()
})

// Value: protects=the words of a row without a button; fails_when=it names a button that is not there; no_claim=none beyond protects.
test('outside of Applications no row speaks of Connect again', async () => {
  // Arrange / Act
  await renderWithSettings(<AgentsSettings />, {
    agents: {
      place: 'outside-applications',
      agents: [claude({ state: 'other', app: null })],
    },
  })

  // Assert
  expect(
    screen.getByText('Claude Code has something else under the name corelive.'),
  ).toBeVisible()
  expect(screen.queryByText(/Connect again/)).not.toBeInTheDocument()
})
