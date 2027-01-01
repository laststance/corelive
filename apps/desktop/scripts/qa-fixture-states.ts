/**
 * The single source of truth for fixture names and states (#216 DX1, DX2, EA16).
 *
 * `qa-offline-editor.ts` and `qa-settings.ts` read these lists for `--help`, argument checks, the
 * in-page state picker and the `--screenshots` runs, so a name can never drift between them.
 *
 * @module qa-fixture-states
 */
import type {
  AgentChange,
  AgentConnection,
  AgentList,
} from '@corelive/desktop-contract/agents'
import type { AppPlace } from '@corelive/desktop-contract/app-place'
import type { SyncDetailRow } from '@corelive/desktop-contract/category-sync'
import type {
  AccountStatus,
  SignOutResult,
} from '@corelive/desktop-contract/offline-account'

/** One editor fixture (DX1): the scene the headless editor starts in. */
export interface EditorFixtureSpec {
  name:
    | 'local-only'
    | 'signed-out'
    | 'session-expired'
    | 'attached'
    | 'year'
    | 'outside-applications'
    | 'update'
    | 'recovery'
  /** One-line description printed by `--help`. */
  description: string
  /** Text that must be visible before a screenshot counts as ready (DX3). */
  readyText: string
}

/** What main says while CoreLive runs from the DMG. */
export const OUTSIDE_APPLICATIONS: AppPlace = {
  needsMove: true,
  isMoving: false,
  message: 'CoreLive is not in your Applications folder yet.',
}
/** What main says in the Applications folder, where nobody has to act. */
export const IN_APPLICATIONS: AppPlace = {
  needsMove: false,
  isMoving: false,
  message: null,
}

/** Every editor fixture, in `--fixture all` order. The first is the default. */
export const EDITOR_FIXTURES: readonly EditorFixtureSpec[] = [
  {
    name: 'local-only',
    description:
      'Fresh device workspace: only General, an empty draft, no account (the first-run editor)',
    readyText: 'Saved on this Mac',
  },
  {
    name: 'signed-out',
    description:
      'Bound to an account but signed out (detached), with unsent completion updates waiting; only the save line shows (DA2)',
    readyText: 'Saved on this Mac',
  },
  {
    name: 'session-expired',
    description:
      'Bound and attached, but the session expired unexpectedly; the footer asks to sign in to sync (DA2)',
    readyText: 'Your session ended. Sign in to sync.',
  },
  {
    name: 'attached',
    description:
      'Bound and syncing against the in-process fake, with several categories and drafts',
    readyText: 'Saved on this Mac',
  },
  {
    name: 'year',
    description:
      '"Your year" without an account: 365 days of finished lines, most of them in the archive',
    readyText: 'In the last 365 days',
  },
  {
    name: 'outside-applications',
    description:
      'CoreLive runs from the DMG and the first line is finished; the line below the note offers the move',
    readyText: 'CoreLive is not in your Applications folder yet.',
  },
  {
    name: 'update',
    description:
      'A newer version was found; the line above the save line offers it after 5 quiet seconds, and Download makes it ready',
    readyText: 'CoreLive 0.38.0 Alpha is available',
  },
  {
    name: 'recovery',
    description:
      'A corrupt primary workspace file with a recovery copy, opening the recovery scene',
    readyText: 'Your writing needs recovery',
  },
]

/** Names of {@link EDITOR_FIXTURES}. */
export const EDITOR_FIXTURE_NAMES = EDITOR_FIXTURES.map(
  (fixture) => fixture.name,
)

/** What a stubbed `signOut` does in a Settings fixture state. */
type StubbedSignOut = SignOutResult | 'pending'

/** One Settings fixture state (DX2): data only, so the page can receive it as JSON. */
interface SettingsStateSpec {
  name: string
  description: string
  /** Text that must be visible before a screenshot counts as ready (DX3). */
  readyText: string
  /** Overrides of the account status shown by the stub. */
  account: Partial<AccountStatus>
  /** Rows of the Sync details page. */
  rows?: SyncDetailRow[]
  /** Visible button texts (regular expression sources) the page clicks, in order, after load. */
  drive?: string[]
  /** `signIn` result of the stub; defaults to `opened`. */
  signIn?: 'opened' | 'offline'
  /** `signOut` and `clearAgain` result of the stub. */
  signOut?: StubbedSignOut
  /** What Settings ▸ Connections finds; the page then opens this section instead of Account. */
  agents?: AgentList
  /** What an agent answers to a press; without it, the press works. */
  agentAnswer?: 'pending' | AgentChange['failure']
  /** Where the app runs, {@link IN_APPLICATIONS} by default. */
  place?: AppPlace
}

const BOUND_EMAIL = 'writer@example.com'
const ATTACHED: Partial<AccountStatus> = {
  state: 'attached',
  boundEmail: BOUND_EMAIL,
  signedInEmail: BOUND_EMAIL,
}
/** Clicks the Account link to Sync details, whichever label its count gives it. */
const OPEN_SYNC_DETAILS = '^(Sync details|\\d+ changes? needs? a look)$'

const ROW_BASE: Pick<SyncDetailRow, 'dashboardValue' | 'macValue' | 'actions'> =
  { dashboardValue: null, macValue: null, actions: [] }

/** Builds the list of {@link SettingsStateSpec.agents} from the state of each agent. */
const agentsWith = (
  states: Record<
    'claude' | 'codex' | 'gemini' | 'antigravity' | 'devin',
    AgentConnection
  >,
  place: AgentList['place'] = 'ready',
): AgentList => ({
  place,
  isShellSilent: false,
  helper: '/Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
  agents: [
    { id: 'claude', name: 'Claude Code', alsoReads: null, hint: null },
    { id: 'codex', name: 'Codex', alsoReads: null, hint: null },
    {
      id: 'gemini',
      name: 'Gemini CLI',
      alsoReads: null,
      hint: 'Gemini CLI uses CoreLive in folders that you trust.',
    },
    { id: 'antigravity', name: 'Antigravity CLI', alsoReads: null, hint: null },
    { id: 'devin', name: 'Devin CLI', alsoReads: 'claude', hint: null },
  ].map((agent) => ({
    ...agent,
    connection: states[agent.id as keyof typeof states],
  })),
})
const ON: AgentConnection = { state: 'on' }
const OFF: AgentConnection = { state: 'off' }
const MISSING: AgentConnection = { state: 'missing' }

/** What Settings ▸ Connections finds on a Mac with three of the five agents, where a state says nothing else. */
export const USUAL_AGENTS = agentsWith({
  claude: ON,
  codex: OFF,
  gemini: OFF,
  antigravity: MISSING,
  devin: MISSING,
})

/** Every Settings state, in `--screenshots` order. The first is the default. */
export const SETTINGS_FIXTURE_STATES: readonly SettingsStateSpec[] = [
  {
    name: 'application',
    description: 'Default Settings view with the Dock icon switch first',
    readyText: 'Show in Dock',
    account: {},
  },
  {
    name: 'outside-applications',
    description:
      'CoreLive runs from the DMG; the move stands in place of the settings that need the Applications folder',
    readyText: 'CoreLive is not in your Applications folder yet.',
    account: {},
    place: OUTSIDE_APPLICATIONS,
  },
  {
    name: 'account-never-attached',
    description: 'Account A: never attached; Sign in is the one action',
    readyText: 'CoreLive works without an account',
    account: {},
  },
  {
    name: 'account-attached',
    description: 'Account B: attached and up to date',
    readyText: 'Up to date',
    account: { ...ATTACHED, lastSyncedAt: Date.now() - 5 * 60_000 },
  },
  {
    name: 'account-signed-out',
    description: 'Account C: bound to an email but signed out',
    readyText: 'Your writing stays on this Mac',
    account: { state: 'signed-out', boundEmail: BOUND_EMAIL, waitingCount: 2 },
  },
  {
    name: 'account-other-account',
    description: 'Account D: a different account is signed in',
    readyText: 'signed in as',
    account: {
      state: 'other-account',
      boundEmail: BOUND_EMAIL,
      signedInEmail: 'someone.else@example.com',
    },
  },
  {
    name: 'account-deleted',
    description: 'The account of this Mac was deleted on the website',
    readyText: 'was deleted',
    account: {
      state: 'account-deleted',
      boundEmail: BOUND_EMAIL,
      waitingCount: 2,
    },
  },
  {
    name: 'connect-confirm',
    description: 'First-connect confirmation before anything is bound or sent',
    readyText: 'Connect this Mac',
    account: {
      pendingConnect: {
        displayEmail: BOUND_EMAIL,
        promptId: '00000000-0000-4000-8000-000000000001',
      },
    },
  },
  {
    name: 'connect-uploading',
    description: 'First upload progress after Connect this Mac',
    readyText: 'to CoreLive Dashboard',
    account: { ...ATTACHED, firstUpload: { state: 'uploading', count: 3 } },
  },
  {
    name: 'signout-confirm',
    description: 'The inline sign-out confirmation',
    readyText: 'Sign out? Your writing stays on this Mac.',
    account: ATTACHED,
    drive: ['^Sign out$'],
  },
  {
    name: 'signout-running',
    description: 'Sign out in progress (never finishes in this fixture)',
    readyText: 'Signing out…',
    account: ATTACHED,
    drive: ['^Sign out$', '^Sign out$'],
    signOut: 'pending',
  },
  {
    name: 'signout-residual',
    description: 'Signed out, but some sign-in data could not be cleared',
    readyText: 'Some sign-in data could not be cleared',
    account: ATTACHED,
    drive: ['^Sign out$', '^Sign out$'],
    signOut: {
      status: 'signed-out-residual',
      code: 'SIGNOUT_RESIDUAL_COOKIE',
      cookieNames: ['__client_uat'],
      domains: ['corelive.app'],
    },
  },
  {
    name: 'signin-offline',
    description: 'Sign in pressed while the Mac is offline',
    readyText: 'Sign-in needs an internet connection',
    account: {},
    drive: ['^Sign in$'],
    signIn: 'offline',
  },
  {
    name: 'signin-unreachable',
    description: 'The sign-in page could not be reached',
    readyText: 'Could not reach the sign-in page',
    account: { signIn: 'unreachable' },
  },
  {
    name: 'sync-details-empty',
    description: 'Sync details with nothing needing a look',
    readyText: 'No sync issues. Everything on this Mac is saved.',
    account: ATTACHED,
    drive: [OPEN_SYNC_DETAILS],
  },
  {
    name: 'sync-details-rows',
    description: 'Sync details with one row of every type',
    readyText: 'Waiting for CoreLive Dashboard to confirm a change',
    account: { ...ATTACHED, needsALookCount: 8 },
    rows: [
      {
        ...ROW_BASE,
        id: 'a:color',
        type: 'conflict',
        categoryPath: 'Work',
        field: 'color',
        macValue: 'red',
        dashboardValue: 'blue',
        actions: ['use-mac-value', 'keep-dashboard-value'],
      },
      {
        ...ROW_BASE,
        id: 'b:name',
        type: 'name-taken',
        categoryPath: 'Work / Plans',
        field: 'name',
        macValue: 'Ideas',
        dashboardValue: 'Plans',
        actions: ['choose-another-name', 'keep-dashboard-value'],
      },
      {
        ...ROW_BASE,
        id: 'c:parentLocalId',
        type: 'invalid-parent',
        categoryPath: 'Home / Garden',
        field: 'parentLocalId',
      },
      {
        ...ROW_BASE,
        id: 'd:name',
        type: 'forbidden',
        categoryPath: 'Reading',
        field: 'name',
      },
      {
        ...ROW_BASE,
        id: 'e:color',
        type: 'digest-mismatch',
        categoryPath: 'Home',
        field: 'color',
        macValue: 'green',
        actions: ['try-again'],
      },
      {
        ...ROW_BASE,
        id: 'f:delete',
        type: 'delete-blocked',
        categoryPath: 'Old / Archive',
        field: 'delete',
        childName: 'Plans',
        actions: ['choose-another-name', 'keep-dashboard-value'],
      },
      {
        ...ROW_BASE,
        id: 'g:name',
        type: 'parked',
        categoryPath: 'Music',
        field: 'name',
        actions: ['try-again'],
      },
      {
        ...ROW_BASE,
        id: 'h:name',
        type: 'waiting-confirm',
        categoryPath: 'Travel',
        field: 'rename',
      },
    ],
    drive: [OPEN_SYNC_DETAILS],
  },
  {
    name: 'category-refusal',
    description:
      'A category change CoreLive Dashboard refused, kept on this Mac',
    readyText: 'Could not apply a change. It was kept on this Mac.',
    account: { ...ATTACHED, needsALookCount: 1 },
    rows: [
      {
        ...ROW_BASE,
        id: 'e:color',
        type: 'digest-mismatch',
        categoryPath: 'Home',
        field: 'color',
        macValue: 'green',
        actions: ['try-again'],
      },
    ],
    drive: [OPEN_SYNC_DETAILS],
  },
  {
    name: 'agents',
    description: 'AI agents with every state that an agent can be in',
    readyText: 'Another agent',
    account: {},
    agents: agentsWith({
      claude: ON,
      codex: {
        state: 'other',
        app: '~/Downloads/CoreLive.app',
      },
      gemini: { state: 'unreadable', file: '~/.gemini/settings.json' },
      antigravity: MISSING,
      devin: OFF,
    }),
  },
  {
    name: 'agents-found',
    description:
      'AI agents with one connected, one to connect and the rest missing',
    readyText: 'Another agent',
    account: {},
    agents: agentsWith({
      claude: ON,
      codex: OFF,
      gemini: MISSING,
      antigravity: MISSING,
      devin: MISSING,
    }),
  },
  {
    name: 'agents-connected',
    description: 'AI agents right after the press on Connect',
    readyText: 'Start a new session in Gemini CLI and ask:',
    account: {},
    agents: agentsWith({
      claude: MISSING,
      codex: MISSING,
      gemini: OFF,
      antigravity: MISSING,
      devin: MISSING,
    }),
    drive: ['^Connect$'],
  },
  {
    name: 'agents-working',
    description: 'AI agents while a command runs (never ends in this fixture)',
    readyText: 'Connecting…',
    account: {},
    agents: agentsWith({
      claude: OFF,
      codex: OFF,
      gemini: MISSING,
      antigravity: MISSING,
      devin: MISSING,
    }),
    drive: ['^Connect$'],
    agentAnswer: 'pending',
  },
  {
    name: 'agents-failed',
    description: 'AI agents after an agent refused the change',
    readyText: 'did not make the change',
    account: {},
    agents: agentsWith({
      claude: OFF,
      codex: OFF,
      gemini: MISSING,
      antigravity: MISSING,
      devin: MISSING,
    }),
    drive: ['^Connect$'],
    agentAnswer: {
      reason: 'refused',
      command:
        'claude mcp add --scope user --transport stdio corelive -- /Applications/CoreLive.app/Contents/Helpers/corelive-mcp',
    },
  },
  {
    name: 'agents-outside-applications',
    description: 'AI agents while CoreLive runs from the Downloads folder',
    readyText: 'CoreLive is not in your Applications folder yet',
    account: {},
    agents: agentsWith(
      {
        claude: { state: 'other', app: '/Applications/CoreLive.app' },
        codex: OFF,
        gemini: MISSING,
        antigravity: OFF,
        devin: OFF,
      },
      'outside-applications',
    ),
    place: OUTSIDE_APPLICATIONS,
  },
]

/** Names of {@link SETTINGS_FIXTURE_STATES}, shared by the page and `--help` (EA16). */
export const SETTINGS_STATE_NAMES = SETTINGS_FIXTURE_STATES.map(
  (state) => state.name,
)
