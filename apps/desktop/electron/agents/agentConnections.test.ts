/**
 * @fileoverview Connecting agents, with real programs in a home folder of their own.
 *
 * Each stand-in takes the same arguments and keeps the same settings as the agent it stands for.
 * That the real agents do so is checked by hand, because their programs are not on every Mac.
 */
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
import { dirname, join } from 'node:path'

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
          command:
            '/Users/ann/Downloads/CoreLive.app/Contents/Helpers/corelive-mcp',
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
    app: '/Users/ann/Downloads/CoreLive.app',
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
    before: `console.error('Error: failed to load configuration: token = "secret-2"'); process.exit(1)`,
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
  expect(first).toEqual(second)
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
