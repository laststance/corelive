/**
 * @fileoverview Connecting agents, with real programs in a home folder of their own.
 *
 * Each stand-in takes the same arguments and keeps the same settings as the agent it stands for.
 * That the real agents do so is checked by hand, because their programs are not on every Mac.
 */
import { spawnSync } from 'node:child_process'
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { log } from '../logger'

import {
  createAgentConnections,
  parseJsonWithComments,
} from './agentConnections'

vi.mock('../logger', () => ({ log: { warn: vi.fn() } }))
vi.setConfig({ testTimeout: 60_000 })

let home: string
beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'corelive-agents-')))
})
afterEach(async () => {
  vi.mocked(log.warn).mockClear()
  await rm(home, { recursive: true, force: true })
})

/** Writes a program that anyone may start. */
async function writeProgram(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, text)
  await chmod(file, 0o755)
}

/** Puts a file into the home folder. */
async function writeAtHome(file: string, text: string): Promise<void> {
  await mkdir(dirname(join(home, file)), { recursive: true })
  await writeFile(join(home, file), text)
}

const readAtHome = async (file: string): Promise<string> =>
  readFile(join(home, file), 'utf8')

/** The arguments of every start of a stand-in, in order. */
const readCalls = async (): Promise<string[][]> =>
  (await readAtHome('calls').catch(() => ''))
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string[])

/**
 * Installs a stand-in for an agent.
 * @param command - What a person types.
 * @param settings - Its settings file, from the home folder or from the folder in `variable`.
 * @param before - Code that runs before its work, for an agent that misbehaves.
 */
async function install(
  command: string,
  settings: string,
  { folder = '.local/bin', variable = '', before = '' } = {},
): Promise<void> {
  await writeProgram(
    join(home, folder, command),
    `#!${process.execPath}
const fs = require('node:fs'), path = require('node:path')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.HOME + '/calls', JSON.stringify(['${command}', ...args]) + '\\n')
const file = path.join(process.env['${variable}'] || process.env.HOME, '${settings}')
const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
const servers = (all.mcpServers ??= {})
const at = args.indexOf('corelive')
const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(all, null, 2)) }
;(async () => {
${before}
if (args[1] === 'get') {
  if (!servers.corelive) { console.error("Error: No MCP server named 'corelive' found."); process.exit(1) }
  console.log(JSON.stringify({ name: 'corelive', enabled: true, transport: { type: 'stdio', ...servers.corelive } }))
}
if (args[1] === 'add') {
  if ('${command}' === 'claude' && servers.corelive) { console.error('already exists'); process.exit(1) }
  const [program, ...rest] = args.slice(at + 1).filter((word) => word !== '--')
  servers.corelive = { command: program, args: rest }
  save()
}
if (args[1] === 'remove') { delete servers.corelive; save() }
})()
`,
  )
}

/** Creates the connections of an app, with a login shell that prints like a real one. */
async function open({
  app = '/Applications/CoreLive.app',
  shell = '',
  ...options
}: {
  app?: string
  /** What the start files of the shell do. */
  shell?: string
} & Partial<Parameters<typeof createAgentConnections>[0]> = {}) {
  const loginShell = join(home, 'shell')
  await writeProgram(
    loginShell,
    // The arguments are -i -l -c and the question.
    `#!/bin/sh\necho "Welcome back"\necho x >> "$HOME/questions"\n${shell}\neval "$4"\n`,
  )
  return createAgentConnections({
    resources: `${app}/Contents/Resources`,
    isPackaged: true,
    isInApplicationsFolder: () => true,
    dataFolder: null,
    home,
    accountHome: home,
    shell: loginShell,
    // What an app gets that was opened in the Finder.
    env: { HOME: home, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
    // Not the Homebrew of the Mac that runs the tests.
    systemFolders: [join(home, 'homebrew/bin')],
    limits: { look: 20_000, change: 20_000 },
    ...options,
  })
}

const stateOf = async (
  agents: Awaited<ReturnType<typeof open>>,
  id: string,
): Promise<unknown> =>
  (await agents.list()).agents.find((agent) => agent.id === id)?.connection

// Value: protects=the one press that connects an agent, and the press that ends it; fails_when=an agent gets other arguments, a second press runs something, or the state is wrong afterwards; no_claim=that the real agent takes these arguments, which the QA of the pull request covers.
test.each([
  {
    id: 'claude',
    command: 'claude',
    settings: '.claude.json',
    connect: 'mcp add --scope user --transport stdio corelive --',
    disconnect: 'mcp remove --scope user corelive',
  },
  {
    id: 'codex',
    command: 'codex',
    settings: '.codex/config.toml',
    connect: 'mcp add corelive --',
    disconnect: 'mcp remove corelive',
  },
  {
    id: 'gemini',
    command: 'gemini',
    settings: '.gemini/settings.json',
    connect: 'mcp add --scope user --transport stdio corelive',
    disconnect: 'mcp remove --scope user corelive',
  },
  {
    id: 'antigravity',
    command: 'agy',
    settings: '.gemini/config/mcp_config.json',
    connect: 'mcp add corelive --',
    disconnect: 'mcp remove corelive',
  },
  {
    id: 'devin',
    command: 'devin',
    settings: '.config/devin/mcp_config.json',
    connect: 'mcp add --scope user corelive --',
    disconnect: 'mcp remove --scope user corelive',
  },
])(
  '$command connects with one press, stays connected with a second one, and disconnects',
  async ({ id, command, settings, connect, disconnect }) => {
    // Arrange
    await install(command, settings)
    const agents = await open()

    // Act
    const before = await stateOf(agents, id)
    const first = await agents.change(id, true)
    const second = await agents.change(id, true)
    const between = await stateOf(agents, id)
    const last = await agents.change(id, false)

    // Assert
    expect(before).toEqual({ state: 'off' })
    expect(first.failure).toBeNull()
    expect(first.agent.connection).toEqual({ state: 'on' })
    expect(second.failure).toBeNull()
    expect(between).toEqual({ state: 'on' })
    expect(last.failure).toBeNull()
    expect(last.agent.connection).toEqual({ state: 'off' })
    const changes = (await readCalls()).filter((call) => call[2] !== 'get')
    expect(changes).toEqual([
      [
        command,
        ...connect.split(' '),
        '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
      ],
      [command, ...disconnect.split(' ')],
    ])
  },
)

// Value: protects=an app in a folder with an unusual name; fails_when=a space or a quote splits or changes the path; no_claim=none beyond protects.
test('a path with spaces and quotes arrives letter by letter', async () => {
  // Arrange
  await install('agy', '.gemini/config/mcp_config.json')
  const agents = await open({
    app: `/Users/ann/Applications/It's "my" $HOME/CoreLive.app`,
  })

  // Act
  const { agent } = await agents.change('antigravity', true)

  // Assert
  expect(agent.connection).toEqual({ state: 'on' })
  expect(
    JSON.parse(await readAtHome('.gemini/config/mcp_config.json')),
  ).toEqual({
    mcpServers: {
      corelive: {
        command: `/Users/ann/Applications/It's "my" $HOME/CoreLive.app/Contents/Helpers/corelive-mcp`,
        args: [],
      },
    },
  })
})

// Value: protects=a Mac without agents; fails_when=a row offers something that cannot work, or CoreLive starts a program; no_claim=none beyond protects.
test('without an installed agent every row says so and nothing runs', async () => {
  // Arrange
  const agents = await open()

  // Act
  const { agents: rows } = await agents.list()
  const { agent, failure } = await agents.change('claude', true)

  // Assert
  expect(rows.map(({ name, connection }) => [name, connection.state])).toEqual([
    ['Claude Code', 'missing'],
    ['Codex', 'missing'],
    ['Gemini CLI', 'missing'],
    ['Antigravity CLI', 'missing'],
    ['Devin CLI', 'missing'],
  ])
  expect(agent.connection.state).toBe('missing')
  expect(failure).toBeNull()
  expect(await readCalls()).toEqual([])
})

// Value: protects=finding agents when CoreLive was opened in the Finder; fails_when=a folder that Terminal knows, ~/.local/bin or Homebrew is not looked at; no_claim=none beyond protects.
test('agents are found in the folders of Terminal, in ~/.local/bin and in Homebrew', async () => {
  // Arrange
  await install('claude', '.claude.json', { folder: '.nvm/bin' })
  await install('devin', '.config/devin/mcp_config.json')
  await install('gemini', '.gemini/settings.json', { folder: 'homebrew/bin' })
  const agents = await open({ shell: 'export PATH="$HOME/.nvm/bin:$PATH"' })

  // Act
  const { agents: rows } = await agents.list()

  // Assert
  expect(rows.map(({ name, connection }) => [name, connection.state])).toEqual([
    ['Claude Code', 'off'],
    ['Codex', 'missing'],
    ['Gemini CLI', 'off'],
    ['Antigravity CLI', 'missing'],
    ['Devin CLI', 'off'],
  ])
})

// Value: protects=an agent that is a script and needs another program, as Gemini CLI needs Node.js; fails_when=it gets the short PATH of the Finder; no_claim=none beyond protects.
test('an agent gets the PATH of Terminal, so a program that it needs is there', async () => {
  // Arrange
  await writeProgram(join(home, 'node/bin/its-runtime'), '#!/bin/sh\n')
  await install('gemini', '.gemini/settings.json', {
    before: `require('node:child_process').execFileSync('its-runtime')`,
  })
  const agents = await open({ shell: 'export PATH="$HOME/node/bin:$PATH"' })

  // Act
  const { agent } = await agents.change('gemini', true)

  // Assert
  expect(agent.connection).toEqual({ state: 'on' })
})

// Value: protects=people who moved the settings of an agent; fails_when=CoreLive reads or changes another place than Terminal; no_claim=none beyond protects.
test.each([
  ['claude', 'claude', '.claude.json', 'CLAUDE_CONFIG_DIR'],
  ['codex', 'codex', 'config.toml', 'CODEX_HOME'],
  ['gemini', 'gemini', '.gemini/settings.json', 'GEMINI_CLI_HOME'],
  ['devin', 'devin', 'devin/mcp_config.json', 'XDG_CONFIG_HOME'],
])(
  'settings of %s in a folder that the shell names are the ones that change',
  async (id, command, settings, variable) => {
    // Arrange
    await install(command, settings, { variable })
    const agents = await open({ shell: `export ${variable}="$HOME/my place"` })

    // Act
    const { agent } = await agents.change(id, true)

    // Assert
    expect(agent.connection).toEqual({ state: 'on' })
    expect(await stateOf(agents, id)).toEqual({ state: 'on' })
    expect(await readAtHome(`my place/${settings}`)).toContain('corelive-mcp')
  },
)

// Value: protects=the look at Settings with a slow shell; fails_when=the shell runs at every look, or one slow start hides agents until CoreLive starts again; no_claim=none beyond protects.
test('the login shell is asked once, and again only when it gave no answer', async () => {
  // Arrange
  const shell = `[ "$(wc -l < "$HOME/questions")" -gt 1 ] || sleep 60\nexport PATH="$HOME/.nvm/bin:$PATH"`
  await install('claude', '.claude.json', { folder: '.nvm/bin' })
  const agents = await open({ shell, limits: { look: 3_000, change: 20_000 } })

  // Act
  const states = [
    await stateOf(agents, 'claude'),
    await stateOf(agents, 'claude'),
    await stateOf(agents, 'claude'),
  ]

  // Assert
  expect(states).toEqual([
    { state: 'missing' },
    { state: 'off' },
    { state: 'off' },
  ])
  expect(await readAtHome('questions')).toBe('x\nx\n')
})

// Value: protects=a registration of another copy of the app; fails_when=the row calls it connected, or Claude Code keeps the old path because it refuses a known name; no_claim=none beyond protects.
test('another copy of CoreLive is named, and Connect again takes its place', async () => {
  // Arrange
  await install('claude', '.claude.json')
  await writeAtHome(
    '.claude.json',
    JSON.stringify({
      numStartups: 7,
      mcpServers: {
        other: { command: 'npx' },
        corelive: {
          command: `${home}/Downloads/CoreLive.app/Contents/Helpers/corelive-mcp`,
          args: [],
        },
      },
    }),
  )
  const agents = await open()

  // Act
  const before = await stateOf(agents, 'claude')
  const { agent, failure } = await agents.change('claude', true)

  // Assert
  expect(before).toEqual({
    state: 'other',
    app: '~/Downloads/CoreLive.app',
  })
  expect(failure).toBeNull()
  expect(agent.connection).toEqual({ state: 'on' })
  expect(JSON.parse(await readAtHome('.claude.json'))).toEqual({
    numStartups: 7,
    mcpServers: {
      other: { command: 'npx' },
      corelive: {
        command: '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
        args: [],
      },
    },
  })
})

// Value: protects=an entry that only shares the name; fails_when=it counts as CoreLive; no_claim=none beyond protects.
test('something else under the name corelive is no copy of CoreLive', async () => {
  // Arrange
  await install('devin', '.config/devin/mcp_config.json')
  await writeAtHome(
    '.config/devin/mcp_config.json',
    '{"mcpServers":{"corelive":{"url":"https://example.com/mcp"}}}',
  )
  const agents = await open()

  // Act
  const state = await stateOf(agents, 'devin')

  // Assert
  expect(state).toEqual({ state: 'other', app: null })
})

// Value: protects=the state of an entry that the person turned off in the agent; fails_when=the row says connected although the agent starts nothing; no_claim=that the real agent turns it on again, which the plan in issue 289 records.
test('an entry that is turned off counts as not connected, and Connect turns it on', async () => {
  // Arrange
  await install('agy', '.gemini/config/mcp_config.json')
  await writeAtHome(
    '.gemini/config/mcp_config.json',
    '{"mcpServers":{"corelive":{"command":"/Applications/CoreLive.app/Contents/Helpers/corelive-mcp","disabled":true}}}',
  )
  const agents = await open()

  // Act
  const before = await stateOf(agents, 'antigravity')
  const { agent } = await agents.change('antigravity', true)

  // Assert
  expect(before).toEqual({ state: 'off' })
  expect(agent.connection).toEqual({ state: 'on' })
})

// Value: protects=settings that a person wrote by hand; fails_when=a comment or a trailing comma makes them unreadable; no_claim=none beyond protects.
test('settings with comments and trailing commas are read', async () => {
  // Arrange
  await install('gemini', '.gemini/settings.json')
  await writeAtHome(
    '.gemini/settings.json',
    `{
  // my servers
  "mcpServers": { "corelive": {
    "command": "/Applications/CoreLive.app/Contents/Helpers/corelive-mcp", /* the app */
    "args": [],
  }, },
}`,
  )
  const agents = await open()

  // Act
  const state = await stateOf(agents, 'gemini')

  // Assert
  expect(state).toEqual({ state: 'on' })
})

// Value: protects=settings with a typing error, and the tokens in them; fails_when=CoreLive runs a command on them, or a part of them leaves the reader; no_claim=none beyond protects.
test('settings with a typing error are named and left alone, and nothing of them is logged', async () => {
  // Arrange
  await install('gemini', '.gemini/settings.json')
  await writeAtHome('.gemini/settings.json', '{ "token": "secret-1" "x" }')
  const agents = await open()

  // Act
  const state = await stateOf(agents, 'gemini')
  const change = await agents.change('gemini', true)

  // Assert
  expect(state).toEqual({
    state: 'unreadable',
    file: '~/.gemini/settings.json',
  })
  expect(change.failure).toBeNull()
  expect(await readCalls()).toEqual([])
  expect(await readAtHome('.gemini/settings.json')).toBe(
    '{ "token": "secret-1" "x" }',
  )
  expect(log.warn).not.toHaveBeenCalled()
})

// Value: protects=the row when Codex cannot read its own settings; fails_when=that looks like "not connected"; no_claim=none beyond protects.
test('Codex that stops at its own settings is not called unconnected', async () => {
  // Arrange
  await install('codex', '.codex/config.toml', {
    before: `console.error('Error: failed to load configuration: ' + file + ':1:5: token = "secret-2"'); process.exit(1)`,
  })
  const agents = await open()

  // Act
  const state = await stateOf(agents, 'codex')

  // Assert
  expect(state).toEqual({ state: 'unreadable', file: '~/.codex/config.toml' })
})

// Value: protects=the row when an agent refuses; fails_when=a success is claimed because the agent ended without an error, or its text is shown or logged; no_claim=none beyond protects.
test('an agent that changes nothing gives the command for Terminal and not its own text', async () => {
  // Arrange
  await install('gemini', '.gemini/settings.json', {
    before: `console.error('token = "secret-3"'); process.exit(0)`,
  })
  const agents = await open()

  // Act
  const { agent, failure } = await agents.change('gemini', true)

  // Assert
  expect(agent.connection).toEqual({ state: 'off' })
  expect(failure).toEqual({
    reason: 'refused',
    // Terminal does not know ~/.local/bin here, so the command has the whole path.
    command: `${home}/.local/bin/gemini mcp add --scope user --transport stdio corelive /Applications/CoreLive.app/Contents/Helpers/corelive-mcp`,
  })
  expect(JSON.stringify(vi.mocked(log.warn).mock.calls)).not.toContain('secret')
})

// Value: protects=the way out after a half done change; fails_when=the command for Terminal removes an entry that is gone and stops there; no_claim=none beyond protects.
test('when Claude Code loses the old entry and refuses the new one, the command adds only the new one', async () => {
  // Arrange
  await install('claude', '.claude.json', {
    before: `if (args[1] === 'add') process.exit(1)`,
  })
  await writeAtHome(
    '.claude.json',
    '{"mcpServers":{"corelive":{"command":"/old/CoreLive.app/Contents/Helpers/corelive-mcp"}}}',
  )
  const agents = await open({ shell: 'export PATH="$HOME/.local/bin:$PATH"' })

  // Act
  const { agent, failure } = await agents.change('claude', true)

  // Assert
  expect(agent.connection).toEqual({ state: 'off' })
  expect(failure).toEqual({
    reason: 'refused',
    command:
      'claude mcp add --scope user --transport stdio corelive -- /Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
  })
})

// Value: protects=a row whose agent never answers; fails_when=it works for ever, the next press does nothing, or something keeps running; no_claim=none beyond protects.
test('an agent that hangs ends with everything it started, and can be pressed again', async () => {
  // Arrange
  await install('devin', '.config/devin/mcp_config.json', {
    before: `if (!fs.existsSync(process.env.HOME + '/hung')) {
  const child = require('node:child_process').spawn('/bin/sleep', ['600'], { stdio: 'inherit' })
  fs.writeFileSync(process.env.HOME + '/hung', String(child.pid))
  await new Promise((resolve) => setTimeout(resolve, 600_000))
}`,
  })
  const agents = await open({ limits: { look: 20_000, change: 4_000 } })

  // Act
  const first = await agents.change('devin', true)
  const sleeper = Number(await readAtHome('hung'))
  const second = await agents.change('devin', true)

  // Assert
  expect(first.failure?.reason).toBe('timeout')
  expect(first.agent.connection).toEqual({ state: 'off' })
  expect(() => process.kill(sleeper, 0)).toThrow('ESRCH')
  expect(second.failure).toBeNull()
  expect(second.agent.connection).toEqual({ state: 'on' })
})

// Value: protects=one change at a time; fails_when=a double press runs the command twice; no_claim=none beyond protects.
test('two presses at once run one command and get the same answer', async () => {
  // Arrange
  await install('claude', '.claude.json')
  const agents = await open()

  // Act
  const [first, second] = await Promise.all([
    agents.change('claude', true),
    agents.change('claude', true),
  ])

  // Assert
  const connected = {
    agent: {
      id: 'claude',
      name: 'Claude Code',
      connection: { state: 'on' },
      alsoReads: null,
      hint: null,
    },
    failure: null,
  }
  expect(first).toEqual(connected)
  expect(second).toEqual(connected)
  expect(await readCalls()).toEqual([
    [
      'claude',
      'mcp',
      'add',
      '--scope',
      'user',
      '--transport',
      'stdio',
      'corelive',
      '--',
      '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
    ],
  ])
})

// Value: protects=the registration of the installed app; fails_when=a run from a checkout, a test build or an app outside of Applications takes an agent over; no_claim=that main hands over these facts, which the QA covers.
test.each([
  ['a run from a checkout', { isPackaged: false }, 'test-build'],
  ['a test build', { dataFolder: '/tmp/qa' }, 'test-build'],
  [
    'an app outside of Applications',
    { isInApplicationsFolder: () => false },
    'outside-applications',
  ],
])(
  '%s shows the state and changes nothing',
  async (_name, options, expected) => {
    // Arrange
    await install('claude', '.claude.json')
    const agents = await open(options)

    // Act
    const list = await agents.list()
    const change = agents.change('claude', true)

    // Assert
    await expect(change).rejects.toThrow(
      'This copy of CoreLive cannot connect agents',
    )
    expect(list.place).toBe(expected)
    expect(list.agents[0]?.connection).toEqual({ state: 'off' })
    expect(await readCalls()).toEqual([])
  },
)

// Value: protects=checks of the real app beside the installed one; fails_when=an isolated run registers a helper that would reach the writing of the installed app; no_claim=none beyond protects.
test('a test build in a home folder of its own registers its own data folder', async () => {
  // Arrange
  await install('devin', '.config/devin/mcp_config.json')
  const agents = await open({
    dataFolder: '/private/tmp/qa data',
    accountHome: '/Users/ann',
  })

  // Act
  const { agent } = await agents.change('devin', true)

  // Assert
  expect(agent.connection).toEqual({ state: 'on' })
  expect((await agents.list()).helper).toBe(
    "/Applications/CoreLive.app/Contents/Helpers/corelive-mcp '--user-data-dir=/private/tmp/qa data'",
  )
  expect((await readCalls()).at(-1)?.slice(-2)).toEqual([
    '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
    '--user-data-dir=/private/tmp/qa data',
  ])
})

// Value: protects=the border to the Settings page; fails_when=an unknown id starts or opens something; no_claim=none beyond protects.
test('an unknown agent changes nothing and has no install page', async () => {
  // Arrange
  const agents = await open()

  // Act
  const change = agents.change('../../bin/sh', true)

  // Assert
  await expect(change).rejects.toThrow('Unknown agent')
  expect(agents.installPage('../../bin/sh')).toBeNull()
  expect(agents.installPage('codex')).toBe(
    'https://developers.openai.com/codex/cli',
  )
})

// Value: protects=text in settings that looks like a comment or a trailing comma; fails_when=a part of a string is taken away; no_claim=none beyond protects.
test('text inside a string stays when comments are taken out', () => {
  // Arrange
  const text = String.raw`{ "url": "https://a.b//c", "say": "a \"b\" /* no */ ,}", /* yes */ "n": [1, 2,], }`

  // Act
  const value = parseJsonWithComments(text)

  // Assert
  expect(value).toEqual({
    url: 'https://a.b//c',
    say: 'a "b" /* no */ ,}',
    n: [1, 2],
  })
})

// Value: protects=people with years of history in the settings of an agent; fails_when=a very long text in them makes them unreadable; no_claim=none beyond protects.
test('settings with a text of many megabytes are read', () => {
  // Arrange
  const text = JSON.stringify({ history: 'ab"c '.repeat(6_000_000), n: 1 })

  // Act
  const value = parseJsonWithComments(text)

  // Assert
  expect(value).toHaveProperty('n', 1)
})

// Value: protects=people who have used Claude Code for long, whose settings are still in its older file; fails_when=CoreLive reads the newer file and says that nothing changed; no_claim=that the real Claude Code writes there, which was tried with 2.1.358.
test.each([
  ['~/.claude', '', '.claude/.config.json'],
  [
    'the folder that the shell names',
    'export CLAUDE_CONFIG_DIR="$HOME/mine"',
    'mine/.config.json',
  ],
])(
  'the older settings file of Claude Code in %s is the one that counts',
  async (_name, shell, settings) => {
    // Arrange
    await install('claude', settings)
    await writeAtHome(settings, '{"numStartups":3}')
    const agents = await open({ shell })

    // Act
    const { agent, failure } = await agents.change('claude', true)

    // Assert
    expect(failure).toBeNull()
    expect(agent.connection).toEqual({ state: 'on' })
  },
)

// Value: protects=the older file when it is empty, which Claude Code passes over; fails_when=CoreLive reads the empty one; no_claim=none beyond protects.
test('an empty older settings file of Claude Code does not count', async () => {
  // Arrange
  await install('claude', '.claude.json')
  await writeAtHome('.claude/.config.json', '')
  const agents = await open()

  // Act
  const { agent } = await agents.change('claude', true)

  // Assert
  expect(agent.connection).toEqual({ state: 'on' })
})

// Value: protects=the row of a slow Codex; fails_when=a correct file gets the blame, or an unknown state counts as a failed or finished change; no_claim=none beyond protects.
test('Codex that does not answer is asked again later, and its file gets no blame', async () => {
  // Arrange
  await install('codex', '.codex/config.toml', {
    before: `if (args[1] === 'get') await new Promise((resolve) => setTimeout(resolve, 600_000))`,
  })
  const agents = await open({ limits: { look: 3_000, change: 20_000 } })

  // Act
  const state = await stateOf(agents, 'codex')
  const { agent, failure } = await agents.change('codex', false)

  // Assert
  expect(state).toEqual({ state: 'unreadable', file: null })
  expect(agent.connection).toEqual({ state: 'unreadable', file: null })
  expect(failure).toBeNull()
})

// Value: protects=a wish that comes while the opposite one runs; fails_when=it gets the answer of the other one and nothing happens; no_claim=none beyond protects.
test('Disconnect during a running Connect waits for it and then disconnects', async () => {
  // Arrange
  await install('devin', '.config/devin/mcp_config.json')
  const agents = await open()

  // Act
  const [connected, disconnected] = await Promise.all([
    agents.change('devin', true),
    agents.change('devin', false),
  ])

  // Assert
  expect(connected.agent.connection).toEqual({ state: 'on' })
  expect(disconnected.agent.connection).toEqual({ state: 'off' })
  expect((await readCalls()).map((call) => call[2])).toEqual(['add', 'remove'])
})

// Value: protects=the person's agents from a check of a test build; fails_when=a variable of the shell leads out of the home folder of the check; no_claim=none beyond protects.
test('a test build in a home folder of its own never follows a variable out of it', async () => {
  // Arrange
  const person = await mkdtemp(join(tmpdir(), 'corelive-person-'))
  await install('codex', 'config.toml', { variable: 'CODEX_HOME' })
  const agents = await open({
    dataFolder: '/private/tmp/qa data',
    accountHome: '/Users/ann',
    shell: `export CODEX_HOME="${person}"`,
    env: {
      HOME: home,
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      CODEX_HOME: person,
    },
  })

  // Act
  const { agent } = await agents.change('codex', true)
  const settings = await readFile(join(person, 'config.toml'), 'utf8').catch(
    () => 'not there',
  )
  await rm(person, { recursive: true })

  // Assert
  expect(agent.connection).toEqual({ state: 'on' })
  expect(settings).toBe('not there')
})

// Value: protects=the installed app; fails_when=the same home folder written with a slash at the end counts as another one; no_claim=none beyond protects.
test('a test build in the home folder of the account stays a test build however the folder is written', async () => {
  // Arrange
  const agents = await open({
    dataFolder: '/private/tmp/qa',
    accountHome: `${home}/`,
  })

  // Act
  const { place } = await agents.list()

  // Assert
  expect(place).toBe('test-build')
})

// Value: protects=someone who just installed an agent; fails_when=its folder, which is new in PATH, is not looked at until CoreLive starts again; no_claim=none beyond protects.
test('after a visit to an install page the folders of Terminal are asked for again', async () => {
  // Arrange
  const agents = await open({
    shell: '[ -d "$HOME/.volta/bin" ] && export PATH="$HOME/.volta/bin:$PATH"',
  })
  const before = await stateOf(agents, 'gemini')

  // Act
  agents.installPage('gemini')
  await install('gemini', '.gemini/settings.json', { folder: '.volta/bin' })
  const after = await stateOf(agents, 'gemini')

  // Assert
  expect(before).toEqual({ state: 'missing' })
  expect(after).toEqual({ state: 'off' })
})

// Value: protects=the list of someone whose shell does not answer; fails_when=nothing says that only the usual folders were looked at; no_claim=none beyond protects.
test('the list says when the login shell gave no answer', async () => {
  // Arrange
  const agents = await open({
    shell: '[ -f "$HOME/quick" ] || exit 1',
  })

  // Act
  const silent = await agents.list()
  await writeAtHome('quick', '')
  const quick = await agents.list()

  // Assert
  expect(silent.isShellSilent).toBe(true)
  expect(quick.isShellSilent).toBe(false)
})

// Value: protects=settings that an editor saved with a byte order mark; fails_when=they count as broken; no_claim=none beyond protects.
test('settings that begin with a byte order mark are read', () => {
  // Arrange
  const text = '\uFEFF{"mcpServers":{}}'

  // Act
  const value = parseJsonWithComments(text)

  // Assert
  expect(value).toEqual({ mcpServers: {} })
})

// Value: protects=the words for an entry with the helper of this app and other arguments; fails_when=this app is called another copy; no_claim=none beyond protects.
test('the helper of this app with other arguments is no other copy of CoreLive', async () => {
  // Arrange
  await install('devin', '.config/devin/mcp_config.json')
  await writeAtHome(
    '.config/devin/mcp_config.json',
    '{"mcpServers":{"corelive":{"command":"/Applications/CoreLive.app/Contents/Helpers/corelive-mcp","args":["--user-data-dir=/tmp/qa"]}}}',
  )
  const agents = await open()

  // Act
  const state = await stateOf(agents, 'devin')

  // Assert
  expect(state).toEqual({ state: 'other', app: null })
})

// Value: protects=the row of a Codex that lacks something it needs; fails_when=its correct file gets the blame; no_claim=none beyond protects.
test('Codex that cannot run is not a Codex with broken settings', async () => {
  // Arrange
  await writeProgram(
    join(home, '.local/bin/codex'),
    '#!/bin/sh\necho "env: node: No such file or directory" >&2\nexit 127\n',
  )
  const agents = await open()

  // Act
  const state = await stateOf(agents, 'codex')

  // Assert
  expect(state).toEqual({ state: 'unreadable', file: null })
})

// Value: protects=moved settings after one slow start of the shell; fails_when=a press uses the usual folder because the shell was silent before, and says connected; no_claim=none beyond protects.
test('a press asks a shell that was silent once more, before anything is written', async () => {
  // Arrange
  await install('codex', 'config.toml', { variable: 'CODEX_HOME' })
  const agents = await open({
    shell:
      '[ "$(wc -l < "$HOME/questions")" -gt 1 ] || exit 1\nexport CODEX_HOME="$HOME/mine"',
  })
  await agents.list()

  // Act
  const { agent } = await agents.change('codex', true)

  // Assert
  expect(agent.connection).toEqual({ state: 'on' })
  expect(await readAtHome('mine/config.toml')).toContain('corelive-mcp')
})

// Value: protects=an older Claude Code, which the shell reaches through an alias and not through PATH; fails_when=it counts as not installed; no_claim=none beyond protects.
test('Claude Code in its own older folder is found', async () => {
  // Arrange
  await install('claude', '.claude.json', { folder: '.claude/local' })
  const agents = await open()

  // Act
  const state = await stateOf(agents, 'claude')

  // Assert
  expect(state).toEqual({ state: 'off' })
})

// Value: protects=a server of the person that is turned off and only shares the name; fails_when=Connect replaces it without a word; no_claim=none beyond protects.
test('something else under the name corelive is named also when it is turned off', async () => {
  // Arrange
  await install('devin', '.config/devin/mcp_config.json')
  await writeAtHome(
    '.config/devin/mcp_config.json',
    '{"mcpServers":{"corelive":{"command":"/usr/bin/true","disabled":true}}}',
  )
  const agents = await open()

  // Act
  const state = await stateOf(agents, 'devin')

  // Assert
  expect(state).toEqual({ state: 'other', app: null })
})

// Value: protects=a CoreLive in a folder with a space, for agents that are not in the list; fails_when=the command falls apart at the space when it is pasted; no_claim=none beyond protects.
test('the command to take along can be pasted, also with a space in the path', async () => {
  // Arrange
  await install('claude', '.claude.json', { before: 'process.exit(1)' })
  const agents = await open({
    app: '/Users/ann/My Apps/CoreLive.app',
    dataFolder: '/private/tmp/qa data',
    accountHome: '/Users/ann',
  })

  // Act
  const { helper } = await agents.list()
  const { failure } = await agents.change('claude', true)

  // Assert
  expect(helper).toBe(
    "'/Users/ann/My Apps/CoreLive.app/Contents/Helpers/corelive-mcp' '--user-data-dir=/private/tmp/qa data'",
  )
  expect(failure?.command).toContain(`-- ${helper}`)
})

// Value: protects=the person's agents from a check of a test build; fails_when=a path that only begins like the home folder of the check counts as inside; no_claim=links, which the check does not follow.
test('a variable that leads out of the home folder of a check by a detour is not followed', async () => {
  // Arrange
  const person = await mkdtemp(join(tmpdir(), 'corelive-person-'))
  await install('codex', 'config.toml', { variable: 'CODEX_HOME' })
  const agents = await open({
    dataFolder: '/private/tmp/qa',
    accountHome: '/Users/ann',
    shell: `export CODEX_HOME="$HOME/../${basename(person)}"`,
  })

  // Act
  await agents.change('codex', true)
  const settings = await readFile(join(person, 'config.toml'), 'utf8').catch(
    () => 'not there',
  )
  await rm(person, { recursive: true })

  // Assert
  expect(settings).toBe('not there')
})

// Value: protects=a check whose home folder ends with a slash; fails_when=its own moved settings count as outside; no_claim=none beyond protects.
test('a home folder with a slash at the end still holds its own settings', async () => {
  // Arrange
  await install('codex', 'config.toml', { variable: 'CODEX_HOME' })
  const agents = await open({
    home: `${home}/`,
    dataFolder: '/private/tmp/qa',
    accountHome: '/Users/ann',
    shell: `export CODEX_HOME="${home}/mine"`,
  })

  // Act
  const { agent } = await agents.change('codex', true)

  // Assert
  expect(agent.connection).toEqual({ state: 'on' })
  expect(await readAtHome('mine/config.toml')).toContain('corelive-mcp')
})

// Value: protects=someone who took a variable out of their shell; fails_when=CoreLive follows the old value that it was started with; no_claim=none beyond protects.
test('a variable that the shell leaves empty is empty, whatever CoreLive was started with', async () => {
  // Arrange
  await install('codex', '.codex/config.toml')
  await writeAtHome('.codex/config.toml', '{}')
  const agents = await open({
    shell: 'unset CODEX_HOME',
    env: {
      HOME: home,
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      CODEX_HOME: join(home, 'old'),
    },
  })
  await writeProgram(
    join(home, '.local/bin/codex'),
    `#!/bin/sh\necho "\${CODEX_HOME-unset}" >> "$HOME/places"\necho "No MCP server named 'corelive' found" >&2\nexit 1\n`,
  )

  // Act
  await agents.list()

  // Assert
  expect(await readAtHome('places')).toBe('unset\n')
})

// Value: protects=the settings of someone whose shell does not answer; fails_when=CoreLive writes into the usual folder and says connected, although Terminal uses another one; no_claim=none beyond protects.
test('without an answer of the shell nothing is written where the settings may be moved', async () => {
  // Arrange
  await install('codex', '.codex/config.toml')
  await install('agy', '.gemini/config/mcp_config.json')
  const agents = await open({ shell: 'exit 1' })

  // Act
  const codex = await agents.change('codex', true)
  const antigravity = await agents.change('antigravity', true)

  // Assert
  expect(codex.agent.connection).toEqual({ state: 'off' })
  expect(codex.failure).toEqual({
    reason: 'shell-silent',
    command: `${home}/.local/bin/codex mcp add corelive -- /Applications/CoreLive.app/Contents/Helpers/corelive-mcp`,
  })
  expect(antigravity.agent.connection).toEqual({ state: 'on' })
  expect(
    (await readCalls())
      .filter((call) => call[2] !== 'get')
      .map(([command]) => command),
  ).toEqual(['agy'])
})

// Value: protects=the way out for someone whose shell never answers; fails_when=Claude Code refuses the command, because it has the old entry or has none; no_claim=none beyond protects.
test.each([
  ['the same folder', '.claude.json', 1],
  ['a folder without an entry', 'mine/.claude.json', 2],
])(
  'without an answer of the shell, the command for Connect again works in %s',
  async (_name, settings, entries) => {
    // Arrange: removing an entry that is not there is an error, as in Claude Code
    await install('claude', '.claude.json', {
      variable: 'CLAUDE_CONFIG_DIR',
      before: `if (args[1] === 'remove' && !servers.corelive) { console.error('No MCP server found'); process.exit(1) }`,
    })
    const old =
      '{"mcpServers":{"corelive":{"command":"/Applications/Old.app/Contents/Helpers/corelive-mcp"}}}'
    await writeAtHome('.claude.json', old)
    const agents = await open({ shell: 'exit 1' })

    // Act: the person runs the command in their Terminal
    const { failure } = await agents.change('claude', true)
    const terminal = spawnSync('/bin/sh', ['-c', failure!.command!], {
      env: {
        HOME: home,
        ...(entries === 2 ? { CLAUDE_CONFIG_DIR: join(home, 'mine') } : {}),
      },
    })

    // Assert
    expect(failure?.reason).toBe('shell-silent')
    expect(terminal.status).toBe(0)
    expect(JSON.parse(await readAtHome(settings))).toEqual({
      mcpServers: {
        corelive: {
          command: '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
          args: [],
        },
      },
    })
  },
)

// Value: protects=an entry that nobody has seen, in the folder that only Terminal knows; fails_when=the command after a plain Connect removes it; no_claim=none beyond protects.
test('without an answer of the shell, the command for Connect removes nothing', async () => {
  // Arrange: the entry in the usual folder is turned off, so the row offers Connect
  await install('claude', '.claude.json')
  await writeAtHome(
    '.claude.json',
    '{"mcpServers":{"corelive":{"command":"/Applications/CoreLive.app/Contents/Helpers/corelive-mcp","disabled":true}}}',
  )
  const agents = await open({ shell: 'exit 1' })

  // Act
  const { failure } = await agents.change('claude', true)

  // Assert
  expect(failure).toEqual({
    reason: 'shell-silent',
    command: `${home}/.local/bin/claude mcp add --scope user --transport stdio corelive -- /Applications/CoreLive.app/Contents/Helpers/corelive-mcp`,
  })
})

// Value: protects=an entry that the person made by hand, in the folder that only Terminal knows; fails_when=Disconnect hands out a command that removes it although nobody has looked at it; no_claim=none beyond protects.
test('without an answer of the shell, Disconnect hands out no command that removes an entry', async () => {
  // Arrange: CoreLive sees its own entry in the usual folder, and Terminal uses another folder
  await install('claude', '.claude.json', { variable: 'CLAUDE_CONFIG_DIR' })
  await writeAtHome(
    '.claude.json',
    '{"mcpServers":{"corelive":{"command":"/Applications/CoreLive.app/Contents/Helpers/corelive-mcp"}}}',
  )
  const byHand =
    '{"mcpServers":{"corelive":{"command":"/Users/ann/bin/notes-server","env":{"MODE":"mine"}}}}'
  await writeAtHome('mine/.claude.json', byHand)
  const agents = await open({ shell: 'exit 1' })

  // Act: the person runs in Terminal whatever the row shows
  const { agent, failure } = await agents.change('claude', false)
  if (failure?.command)
    spawnSync('/bin/sh', ['-c', failure.command], {
      env: { HOME: home, CLAUDE_CONFIG_DIR: join(home, 'mine') },
    })

  // Assert
  expect(await readAtHome('mine/.claude.json')).toBe(byHand)
  expect(failure).toEqual({ reason: 'shell-silent', command: null })
  expect(agent.connection).toEqual({ state: 'on' })
})

// Value: protects=an entry that the person made by hand, in the folder that only Terminal knows; fails_when=Connect again hands out a command that puts CoreLive in its place although nobody has looked at it; no_claim=none beyond protects.
test('without an answer of the shell, Connect again hands out no command that replaces an entry', async () => {
  // Arrange: one agent that needs the old entry removed first, and one that writes over it
  const old =
    '{"mcpServers":{"corelive":{"command":"/Applications/Old.app/Contents/Helpers/corelive-mcp"}}}'
  const byHand =
    '{"mcpServers":{"corelive":{"command":"/Users/ann/bin/notes-server","env":{"MODE":"mine"}}}}'
  await install('claude', '.claude.json', { variable: 'CLAUDE_CONFIG_DIR' })
  await install('gemini', '.gemini/settings.json', {
    variable: 'GEMINI_CLI_HOME',
  })
  for (const settings of ['.claude.json', '.gemini/settings.json']) {
    await writeAtHome(settings, old)
    await writeAtHome(`mine/${settings}`, byHand)
  }
  const agents = await open({ shell: 'exit 1' })

  // Act: the person runs in Terminal whatever the rows show
  const changes = [
    await agents.change('claude', true),
    await agents.change('gemini', true),
  ]
  for (const { failure } of changes)
    if (failure?.command)
      spawnSync('/bin/sh', ['-c', failure.command], {
        env: {
          HOME: home,
          CLAUDE_CONFIG_DIR: join(home, 'mine'),
          GEMINI_CLI_HOME: join(home, 'mine'),
        },
      })

  // Assert
  expect(await readAtHome('mine/.claude.json')).toBe(byHand)
  expect(await readAtHome('mine/.gemini/settings.json')).toBe(byHand)
  expect(changes.map(({ failure }) => failure)).toEqual([
    { reason: 'shell-silent', command: null },
    { reason: 'shell-silent', command: null },
  ])
  expect(changes.map(({ agent }) => agent.connection.state)).toEqual([
    'other',
    'other',
  ])
})

// Value: protects=an entry that the person made by hand, in the folder that only Terminal knows; fails_when=a plain Connect hands out a command of an agent that writes over a name it has; no_claim=that the real agents refuse or write over a name, which was tried by hand with Claude Code and Codex.
test('without an answer of the shell, Connect hands out a command only when it cannot replace an entry', async () => {
  // Arrange: the usual folders have no entry, and the one of Terminal has one
  const byHand =
    '{"mcpServers":{"corelive":{"command":"/Users/ann/bin/notes-server","env":{"MODE":"mine"}}}}'
  await install('claude', '.claude.json', { variable: 'CLAUDE_CONFIG_DIR' })
  await install('codex', 'config.toml', { variable: 'CODEX_HOME' })
  await writeAtHome('mine/.claude.json', byHand)
  await writeAtHome('mine/config.toml', byHand)
  const agents = await open({ shell: 'exit 1' })

  // Act: the person runs in Terminal whatever the rows show
  const claude = await agents.change('claude', true)
  const codex = await agents.change('codex', true)
  for (const { failure } of [claude, codex])
    if (failure?.command)
      spawnSync('/bin/sh', ['-c', failure.command], {
        env: {
          HOME: home,
          CLAUDE_CONFIG_DIR: join(home, 'mine'),
          CODEX_HOME: join(home, 'mine'),
        },
      })

  // Assert
  expect(await readAtHome('mine/.claude.json')).toBe(byHand)
  expect(await readAtHome('mine/config.toml')).toBe(byHand)
  expect(claude.failure).toEqual({
    reason: 'shell-silent',
    command: `${home}/.local/bin/claude mcp add --scope user --transport stdio corelive -- /Applications/CoreLive.app/Contents/Helpers/corelive-mcp`,
  })
  expect(codex.failure).toEqual({ reason: 'shell-silent', command: null })
})
