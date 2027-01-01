/**
 * The agents that Settings ▸ Connections can connect. A new agent is one more entry here.
 *
 * Each entry was tried with the agent's own command in an empty home folder. CoreLive changes an
 * agent only through that command, and reads its settings only to show the state.
 *
 * @module agentTable
 */

/** The name of CoreLive in the settings of every agent. The README used it before this list. */
export const ENTRY_NAME = 'corelive'

/** What CoreLive has to know about one agent. */
export interface Agent {
  id: string
  /** The name that the maker uses. */
  name: string
  /** What a person types in Terminal. */
  command: string
  /** The arguments that connect it. The helper and its own arguments follow. */
  connect: string[]
  disconnect: string[]
  /** It refuses a name that it already has, so an old entry has to go first. */
  refusesKnownName?: true
  /** Where it keeps its servers: the variable that moves the folder, the usual folder, the file. */
  settings: {
    variable?: string
    folder: string
    file: string
    /** An older file, from the home folder, that wins while it is there and not empty. */
    older?: { folder: string; file: string }
  }
  /** The arguments that print the entry as JSON, for settings that are not JSON. */
  print?: string[]
  /** The `id` of another agent whose servers it starts as well. */
  alsoReads?: string
  /** What a person has to know after connecting. */
  hint?: string
  installPage: string
}

/** Every agent, in the order of the list. */
export const AGENTS: readonly Agent[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    command: 'claude',
    connect: [
      'mcp',
      'add',
      '--scope',
      'user',
      '--transport',
      'stdio',
      ENTRY_NAME,
      '--',
    ],
    disconnect: ['mcp', 'remove', '--scope', 'user', ENTRY_NAME],
    refusesKnownName: true,
    settings: {
      variable: 'CLAUDE_CONFIG_DIR',
      folder: '',
      file: '.claude.json',
      older: { folder: '.claude', file: '.config.json' },
    },
    installPage: 'https://code.claude.com/docs/en/setup',
  },
  {
    id: 'codex',
    name: 'Codex',
    command: 'codex',
    connect: ['mcp', 'add', ENTRY_NAME, '--'],
    disconnect: ['mcp', 'remove', ENTRY_NAME],
    settings: { variable: 'CODEX_HOME', folder: '.codex', file: 'config.toml' },
    print: ['mcp', 'get', ENTRY_NAME, '--json'],
    installPage: 'https://developers.openai.com/codex/cli',
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    command: 'gemini',
    // It takes no "--" before the command.
    connect: [
      'mcp',
      'add',
      '--scope',
      'user',
      '--transport',
      'stdio',
      ENTRY_NAME,
    ],
    disconnect: ['mcp', 'remove', '--scope', 'user', ENTRY_NAME],
    settings: {
      variable: 'GEMINI_CLI_HOME',
      folder: '',
      file: '.gemini/settings.json',
    },
    hint: 'Gemini CLI uses CoreLive in folders that you trust.',
    installPage: 'https://geminicli.com/docs/get-started/installation/',
  },
  {
    id: 'antigravity',
    name: 'Antigravity CLI',
    command: 'agy',
    connect: ['mcp', 'add', ENTRY_NAME, '--'],
    disconnect: ['mcp', 'remove', ENTRY_NAME],
    settings: { folder: '.gemini/config', file: 'mcp_config.json' },
    installPage: 'https://antigravity.google/docs/getting-started/?tab=cli',
  },
  {
    id: 'devin',
    name: 'Devin CLI',
    command: 'devin',
    // Without a scope it writes into the folder where it runs.
    connect: ['mcp', 'add', '--scope', 'user', ENTRY_NAME, '--'],
    disconnect: ['mcp', 'remove', '--scope', 'user', ENTRY_NAME],
    settings: {
      variable: 'XDG_CONFIG_HOME',
      folder: '.config',
      file: 'devin/mcp_config.json',
    },
    alsoReads: 'claude',
    installPage: 'https://docs.devin.ai/cli',
  },
]
