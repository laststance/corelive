/**
 * Connects the agents of {@link AGENTS} with this CoreLive, for Settings ▸ AI agents.
 *
 * The state comes from the agent's own settings. Every change goes through the agent's own command,
 * so CoreLive never writes a file that belongs to an agent. No agent session and no model starts.
 *
 * @module agentConnections
 */
import { readFile, stat } from 'node:fs/promises'
import {
  basename,
  delimiter,
  dirname,
  isAbsolute,
  join,
  relative,
} from 'node:path'

import type {
  AgentChange,
  AgentConnection,
  AgentList,
  AgentRow,
} from '@corelive/desktop-contract/agents'
import { z } from 'zod'

import { log } from '../logger'

import { AGENTS, ENTRY_NAME, type Agent } from './agentTable'
import { askLoginShell, findCommand, runProgram, toShellLine } from './terminal'

/** For the login shell, and for a command that only prints. */
const LOOK_LIMIT_MS = 10_000
/** For a command that changes something. Some agents start the helper once to look at it. */
const CHANGE_LIMIT_MS = 30_000

/** The part of an agent's entry that says what it starts, and whether it does. */
const EntrySchema = z.object({
  command: z.string().optional(),
  args: z.array(z.string()).nullish(),
  disabled: z.boolean().optional(),
  enabled: z.boolean().optional(),
})
type Entry = z.infer<typeof EntrySchema>
const SettingsFileSchema = z.object({
  mcpServers: z.record(z.string(), z.unknown()).nullish(),
})
/** What `codex mcp get --json` prints. */
const PrintedEntrySchema = EntrySchema.extend({ transport: EntrySchema })

/** What {@link createAgentConnections} needs from the running app. */
interface AgentConnectionsOptions {
  /** `Contents/Resources` of the running app. */
  resources: string
  /** False in a run from a checkout, which has no helper that an agent could start. */
  isPackaged: boolean
  /** Asked at every look, because the person can move the app at any time. */
  isInApplicationsFolder: () => boolean
  /** The data folder that this run was started with, as test builds are; null for the usual one. */
  dataFolder: string | null
  /** The home folder that the agents get. */
  home: string
  /** The home folder of the account. A run with another one cannot touch the person's agents. */
  accountHome: string
  /** The person's login shell. */
  shell: string
  /** The variables of this process. */
  env: NodeJS.ProcessEnv
  /** Where Homebrew and installers put commands; tests name folders of their own. */
  systemFolders?: string[]
  /** Shorter limits for tests. */
  limits?: { look: number; change: number }
}

/** Whether a path is a folder or something in it, also when it takes a detour.
 * @example isInside('/tmp/home', '/tmp/home/../real') // => false
 */
function isInside(folder: string, path: string): boolean {
  const way = relative(folder, path)
  return isAbsolute(path) && way.split('/')[0] !== '..'
}

/** What one look at an agent found. */
interface Look {
  connection: AgentConnection
  /** Whether the name is taken, also by an entry that is turned off. */
  hasEntry: boolean
}

/**
 * Creates the list behind Settings ▸ AI agents. `main.ts` calls it once and connects it to IPC.
 * @param options - Paths and abilities of the running app.
 * @returns
 * - `list`: every agent with its state
 * - `change`: connects or disconnects one agent and says what its settings hold afterwards. A second
 *   press while the first one runs gets the answer of the first
 * - `installPage`: the address where an agent can be installed; null for an unknown agent. The login
 *   shell is asked again afterwards
 * @example
 * const agents = createAgentConnections({ resources: process.resourcesPath, … })
 * const { failure } = await agents.change('codex', true)
 */
export function createAgentConnections({
  resources,
  isPackaged,
  isInApplicationsFolder,
  dataFolder,
  home,
  accountHome,
  shell,
  env,
  systemFolders = ['/opt/homebrew/bin', '/usr/local/bin'],
  limits = { look: LOOK_LIMIT_MS, change: CHANGE_LIMIT_MS },
}: AgentConnectionsOptions) {
  const helper = join(dirname(resources), 'Helpers/corelive-mcp')
  const isAccountHome = relative(home, accountHome) === ''
  // The helper finds a run with its own data folder only by that folder.
  const helperArgs =
    dataFolder === null ? [] : [`--user-data-dir=${dataFolder}`]

  const findPlace = (): AgentList['place'] => {
    // Such a run must not take the agents away from the installed app.
    if (!isPackaged || (dataFolder !== null && isAccountHome))
      return 'test-build'
    return isInApplicationsFolder() ? 'ready' : 'outside-applications'
  }

  const variables = AGENTS.flatMap(({ settings }) => settings.variable ?? [])
  let question: ReturnType<typeof askLoginShell> | undefined
  const ask = async (): ReturnType<typeof askLoginShell> => {
    const answer = await askLoginShell(shell, ['PATH', ...variables], {
      cwd: home,
      env,
      limitMs: limits.look,
    })
    // A shell that was too slow gets another chance at the next look and at the next press.
    if (answer === null) question = undefined
    return answer
  }
  /** Gets the folders and the variables that the agents' commands have in Terminal. */
  const openTerminal = async () => {
    question ??= ask()
    const answer = await question
    const path = answer?.PATH?.split(delimiter) ?? []
    const folders = [
      ...path,
      join(home, '.local/bin'),
      // An older Claude Code, which start files reach by an alias and not by PATH.
      join(home, '.claude/local'),
      ...systemFolders,
      ...(env.PATH?.split(delimiter) ?? []),
    ]
    const places = variables.map((name) => {
      // An empty answer counts too, because the shell got the value and has taken it out.
      const value = answer ? answer[name] : env[name]
      // A run with a home folder of its own must not reach the person's settings through a variable.
      const isAllowed = value && (isAccountHome || isInside(home, value))
      return [name, isAllowed ? value : undefined]
    })
    return {
      isSilent: answer === null,
      path,
      folders,
      env: {
        ...env,
        ...Object.fromEntries(places),
        HOME: home,
        PATH: [...new Set(folders)].filter(Boolean).join(delimiter),
      } as NodeJS.ProcessEnv,
    }
  }
  type Terminal = Awaited<ReturnType<typeof openTerminal>>

  /** Finds the file in which an agent keeps its servers. */
  const findSettings = async (
    { settings: { variable, folder, file, older } }: Agent,
    terminal: Terminal,
  ): Promise<string> => {
    const moved = variable && terminal.env[variable]
    if (older) {
      const olderFile = join(moved || join(home, older.folder), older.file)
      const size = await stat(olderFile).then(
        (found) => found.size,
        () => 0,
      )
      if (size > 0) return olderFile
    }
    return join(moved || join(home, folder), file)
  }

  /**
   * Reads the entry of CoreLive from the settings of an agent.
   * @returns The entry; null without one; `silent` when the command of the agent did not say.
   * @throws When the settings cannot be read. The message can quote them, so it goes nowhere.
   */
  const readEntry = async (
    agent: Agent,
    program: string,
    file: string,
    terminal: Terminal,
  ): Promise<Entry | null | 'silent'> => {
    if (agent.print) {
      const result = await runProgram(program, agent.print, {
        cwd: home,
        env: terminal.env,
        limitMs: limits.look,
      })
      if (result.end !== 'exit') return 'silent'
      if (result.code === 0) {
        const { transport, ...rest } = PrintedEntrySchema.parse(
          JSON.parse(result.output),
        )
        return { ...rest, ...transport }
      }
      if (result.errors.includes('No MCP server named')) return null
      // It names its file when that is the reason. Everything else is no fault of the file.
      if (!result.errors.includes(basename(file))) return 'silent'
      throw new Error('Not readable')
    }
    const text = await readFile(file, 'utf8').catch(
      (error: NodeJS.ErrnoException) => {
        // The agent has no settings yet.
        if (error.code === 'ENOENT') return ''
        throw error
      },
    )
    if (text.trim() === '') return null
    const { mcpServers } = SettingsFileSchema.parse(parseJsonWithComments(text))
    const entry = mcpServers?.[ENTRY_NAME]
    return entry === undefined ? null : EntrySchema.parse(entry)
  }

  /** Writes a path as people know it. */
  const shorten = (path: string): string =>
    path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path

  /** Compares the entry of an agent with the helper of this app. */
  const lookAt = async (
    agent: Agent,
    program: string,
    terminal: Terminal,
  ): Promise<Look> => {
    const file = await findSettings(agent, terminal)
    let entry: Entry | null | 'silent'
    try {
      entry = await readEntry(agent, program, file, terminal)
    } catch {
      return {
        connection: { state: 'unreadable', file: shorten(file) },
        hasEntry: false,
      }
    }
    if (entry === 'silent')
      return {
        connection: { state: 'unreadable', file: null },
        hasEntry: false,
      }
    if (entry === null) return { connection: { state: 'off' }, hasEntry: false }

    const isHelper = entry.command === helper
    const app = /^(.+\.app)\/Contents\/Helpers\/corelive-mcp$/.exec(
      entry.command ?? '',
    )?.[1]
    const isTurnedOff = entry.disabled || entry.enabled === false
    if (isTurnedOff && app)
      return { connection: { state: 'off' }, hasEntry: true }
    if (
      isHelper &&
      JSON.stringify(entry.args ?? []) === JSON.stringify(helperArgs)
    )
      return { connection: { state: 'on' }, hasEntry: true }
    return {
      // The helper of this app with other arguments is no other copy.
      connection: {
        state: 'other',
        app: app && !isHelper ? shorten(app) : null,
      },
      hasEntry: true,
    }
  }

  const toRow = (agent: Agent, connection: AgentConnection): AgentRow => ({
    id: agent.id,
    name: agent.name,
    connection,
    alsoReads: agent.alsoReads ?? null,
    hint: agent.hint ?? null,
  })

  const list = async (): Promise<AgentList> => {
    const terminal = await openTerminal()
    const rows = await Promise.all(
      AGENTS.map(async (agent) => {
        const program = await findCommand(agent.command, terminal.folders)
        return toRow(
          agent,
          program === null
            ? { state: 'missing' }
            : (await lookAt(agent, program, terminal)).connection,
        )
      }),
    )
    return {
      place: findPlace(),
      isShellSilent: terminal.isSilent,
      helper: toShellLine([helper, ...helperArgs]),
      agents: rows,
    }
  }

  const run = async (agent: Agent, isWanted: boolean): Promise<AgentChange> => {
    const terminal = await openTerminal()
    const program = await findCommand(agent.command, terminal.folders)
    if (program === null)
      return { agent: toRow(agent, { state: 'missing' }), failure: null }

    /** The commands that lead from what is there to what the person wants. */
    const stepsFrom = ({ connection, hasEntry }: Look): string[][] => {
      if (!isWanted) return hasEntry ? [agent.disconnect] : []
      if (connection.state === 'on') return []
      return [
        ...(hasEntry && agent.refusesKnownName ? [agent.disconnect] : []),
        [...agent.connect, helper, ...helperArgs],
      ]
    }
    const before = await lookAt(agent, program, terminal)
    // The agent would stop at its own settings too.
    if (before.connection.state === 'unreadable')
      return { agent: toRow(agent, before.connection), failure: null }

    const name = terminal.path.includes(dirname(program))
      ? agent.command
      : program
    /** Writes the commands for Terminal. */
    const toCommand = (steps: string[][], join = ' && '): string =>
      steps.map((step) => toShellLine([name, ...step])).join(join)
    // Terminal may use another folder than the usual one, and only the shell knows it.
    if (terminal.isSilent && agent.settings.variable) {
      const steps = stepsFrom(before)
      // Only "Connect again" says that something with this name is replaced.
      const isReplacing = before.connection.state === 'other'
      return {
        agent: toRow(agent, before.connection),
        failure:
          steps.length === 0
            ? null
            : {
                reason: 'shell-silent',
                // The entry in the other folder can be one that the person made, so Disconnect names no command.
                // For "Connect again" it may have none to remove, which must not stop the second step.
                command: isWanted
                  ? toCommand(isReplacing ? steps : steps.slice(-1), '; ')
                  : null,
              },
      }
    }

    let isLate = false
    for (const step of stepsFrom(before)) {
      const result = await runProgram(program, step, {
        cwd: home,
        env: terminal.env,
        limitMs: limits.change,
      })
      isLate = result.end === 'timeout'
      if (isLate) break
    }

    // Some agents report success without a change, and an error for what is there already.
    const after = await lookAt(agent, program, terminal)
    const missing = stepsFrom(after)
    const row = toRow(agent, after.connection)
    // Nobody knows whether it worked when the settings cannot be read now; the row says that.
    if (missing.length === 0 || row.connection.state === 'unreadable')
      return { agent: row, failure: null }
    log.warn(`Could not change the connection with ${agent.id}`, { isLate })
    return {
      agent: row,
      failure: {
        reason: isLate ? 'timeout' : 'refused',
        command: toCommand(missing),
      },
    }
  }

  const running = new Map<
    string,
    { isWanted: boolean; answer: Promise<AgentChange> }
  >()
  return {
    list,
    change: async (id: string, isWanted: boolean): Promise<AgentChange> => {
      const agent = AGENTS.find((known) => known.id === id)
      if (!agent) throw new Error('Unknown agent')
      if (findPlace() !== 'ready')
        throw new Error('This copy of CoreLive cannot connect agents')
      const current = running.get(id)
      if (current?.isWanted === isWanted) return current.answer
      // The opposite wish waits for the command that runs.
      const before = current?.answer.catch(() => null) ?? Promise.resolve()
      const change = {
        isWanted,
        answer: before
          .then(async () => run(agent, isWanted))
          .finally(() => {
            if (running.get(id) === change) running.delete(id)
          }),
      }
      running.set(id, change)
      return change.answer
    },
    installPage: (id: string): string | null => {
      // Whoever comes back from there may have an agent in a folder that is new in PATH.
      question = undefined
      return AGENTS.find((agent) => agent.id === id)?.installPage ?? null
    },
  }
}

/**
 * Reads JSON with comments and trailing commas, which some agents allow in their settings.
 * @throws When the text is no JSON.
 * @example parseJsonWithComments('{ "a": 1, // why\n }') // { a: 1 }
 */
export function parseJsonWithComments(source: string): unknown {
  // Some editors begin a file with a mark that is no part of the JSON.
  const text = source.replace(/^\uFEFF/, '')
  try {
    return JSON.parse(text)
  } catch {
    // It may have comments. Plain JSON never gets here, however long it is.
  }
  // Each pattern takes whole strings first, so that nothing inside a string is touched.
  const isolated = text
    .replace(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g, '$1')
    .replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, '$1')
  return JSON.parse(isolated)
}
