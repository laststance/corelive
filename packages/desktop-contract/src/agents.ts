/**
 * What Settings ▸ AI agents shows about an agent on this Mac, and what a press on it answers.
 *
 * The Mac app fills these types in `electron/agents/agentConnections.ts`. The Settings window gets
 * no address, no argument and no text of an agent's settings, because those may hold tokens.
 *
 * @module agents
 */

/** Whether an agent starts the helper of this CoreLive. */
export type AgentConnection =
  | { state: 'on' }
  | { state: 'off' }
  /** The command of the agent is nowhere on this Mac. */
  | { state: 'missing' }
  /** The name `corelive` stands for something else: another copy of the app, or no CoreLive (null). */
  | { state: 'other'; app: string | null }
  /** The settings of the agent cannot be read, so CoreLive changes nothing there. */
  | { state: 'unreadable'; file: string }

/** One line of the list. */
export interface AgentRow {
  id: string
  /** The name that the maker uses, such as "Claude Code". */
  name: string
  connection: AgentConnection
  /** The id of another agent whose servers this one starts as well. */
  alsoReads: string | null
  /** What a person has to know after connecting, as one sentence. */
  hint: string | null
}

/** The whole list, for one look at this Mac. */
export interface AgentList {
  /**
   * Whether this run may connect agents: `outside-applications` would register a place that goes
   * away, and `test-build` would take the agents away from the installed app.
   */
  place: 'ready' | 'outside-applications' | 'test-build'
  /** The full path of the helper, for agents that are not in the list. */
  helper: string
  agents: AgentRow[]
}

/** What came of one press. */
export interface AgentChange {
  agent: AgentRow
  /** Null when the settings of the agent now say what the person asked for. */
  failure: {
    reason: 'timeout' | 'refused'
    /** The same change for Terminal. */
    command: string
  } | null
}
