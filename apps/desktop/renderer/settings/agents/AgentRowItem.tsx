import type { AgentChange, AgentRow } from '@corelive/desktop-contract/agents'
import { Button } from '@corelive/live-editor/ui/button'
import { splitAtBreaks } from '@corelive/live-editor/ui/splitAtBreaks'
import { ArrowUpRight, Check } from 'lucide-react'
import { Fragment, useId, useRef, useState, type ReactNode } from 'react'

import { showMessage } from '../lib/showMessage'
import { useSettings } from '../SettingsProvider'

import { CopyText } from './CopyText'

/** The first thing to ask, because every day has an answer to it. */
const QUESTION = 'What did I finish today?'

/** The word on the button; an agent that CoreLive cannot change has none. */
const LABELS: Record<AgentRow['connection']['state'], string | null> = {
  on: 'Disconnect',
  off: 'Connect',
  other: 'Connect again',
  missing: null,
  unreadable: null,
}

/** What the last press asked for, what is there since, and why it did not happen. */
interface Press {
  isWanted: boolean
  state: AgentRow['connection']['state']
  /** Null after a success, `unknown` when main gave no answer. */
  failure: AgentChange['failure'] | 'unknown'
}

/** Lets a long path break after a slash, so that no name in it is cut in two. */
const breakable = (path: string): ReactNode =>
  splitAtBreaks(path).map((part, index) => (
    <Fragment key={index}>
      <wbr />
      {part}
    </Fragment>
  ))

/** Says the state of an agent in one or two sentences. */
function describe(
  { name, connection }: AgentRow,
  lender: AgentRow | undefined,
  canChange: boolean,
): ReactNode {
  switch (connection.state) {
    case 'on':
      return 'Connected'
    case 'off':
      return lender
        ? `Not connected. ${name} also uses the connection of ${lender.name}.`
        : 'Not connected'
    case 'missing':
      return 'Not installed'
    case 'other':
      return connection.app === null ? (
        `${name} has something else under the name corelive.${canChange ? ' Connect again puts CoreLive in its place.' : ''}`
      ) : (
        <>Connected to another copy of CoreLive: {breakable(connection.app)}</>
      )
    case 'unreadable':
      return connection.file === null ? (
        `${name} did not say whether it is connected. Come back to this window to ask again.`
      ) : (
        <>
          CoreLive cannot read {breakable(connection.file)}, so it changes
          nothing there. Correct the file, and come back to this window.
        </>
      )
  }
}

/** Says why a change did not happen and what to do now. */
function explain(name: string, failure: NonNullable<Press['failure']>): string {
  if (failure === 'unknown')
    return 'CoreLive could not ask for the change. Please try again.'
  return {
    timeout: `${name} did not answer in time. Try again, or run this command in Terminal:`,
    refused: `${name} did not make the change. Run this command in Terminal to see why:`,
    'shell-silent': `Your login shell did not answer, so CoreLive does not know where ${name} keeps its settings. ${
      failure.command === null
        ? 'Nothing was changed. Please try again.'
        : 'Try again, or run this command in Terminal:'
    }`,
  }[failure.reason]
}

/**
 * One agent: its name, its state, and the one button that changes it.
 *
 * The button stays the same element while its word changes, so the keyboard focus stays on it.
 * While a command runs it takes no press. {@link AgentsSection} shows one for each agent.
 *
 * @param agent - The agent and its state, as main found them.
 * @param canChange - False where a registration would not last; the state is shown then.
 * @param lender - A connected agent whose servers this one starts as well.
 * @param onChange - Connects (true) or disconnects (false), and answers with what is there now.
 * @example <AgentRowItem agent={agent} canChange lender={undefined} onChange={change} />
 */
export function AgentRowItem({
  agent,
  canChange,
  lender,
  onChange,
}: {
  agent: AgentRow
  canChange: boolean
  lender: AgentRow | undefined
  onChange: (id: string, isWanted: boolean) => Promise<AgentChange>
}) {
  const { api } = useSettings()
  const stateId = useId()
  const [work, setWork] = useState<'Connecting…' | 'Disconnecting…' | null>(
    null,
  )
  const [press, setPress] = useState<Press | null>(null)
  const { name, connection } = agent
  const isOn = connection.state === 'on'
  const headingRef = useRef<HTMLHeadingElement>(null)

  /** Asks main for the other state and keeps the reason when it did not happen. */
  const change = async (): Promise<void> => {
    if (work) return
    const isWanted = !isOn
    setPress(null)
    setWork(isWanted ? 'Connecting…' : 'Disconnecting…')
    const answer = await onChange(agent.id, isWanted).catch(() => null)
    const state = answer?.agent.connection.state ?? connection.state
    setPress({ isWanted, state, failure: answer ? answer.failure : 'unknown' })
    setWork(null)
    // The button is about to go away, and the focus with it when it is in this row.
    const row = headingRef.current?.closest('li')
    if (!LABELS[state] && row?.contains(document.activeElement))
      headingRef.current?.focus()
  }

  // The agent changed since the press, for example in Terminal, so nothing of it is true any more.
  if (press && !work && press.state !== connection.state) setPress(null)

  const isAsPressed =
    press !== null && connection.state === (press.isWanted ? 'on' : 'off')
  const failure = isAsPressed ? null : press?.failure
  const label = LABELS[connection.state]

  return (
    <li>
      <div className="settings-action-row flex items-center justify-between gap-4">
        <div className="min-w-0 space-y-0.5">
          <h4
            ref={headingRef}
            tabIndex={-1}
            className="settings-label rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {name}
          </h4>
          <p
            id={stateId}
            role="status"
            className="type-small break-words leading-5 text-muted-foreground"
          >
            {isOn && !work && (
              <Check
                aria-hidden="true"
                className="mr-1 inline size-3.5 align-[-2px] text-foreground"
              />
            )}
            {work ?? describe(agent, lender, canChange)}
          </p>
        </div>
        {canChange && label && (
          <Button
            variant="outline"
            size="sm"
            aria-label={`${label} ${name}`}
            aria-describedby={stateId}
            // Not "disabled": that would take the keyboard focus away.
            aria-disabled={work !== null}
            className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
            onClick={() => void change()}
          >
            {label}
          </Button>
        )}
        {connection.state === 'missing' && (
          <Button
            variant="link"
            size="sm"
            aria-label={`Install page of ${name}`}
            className="px-0 has-[>svg]:px-0"
            onClick={() => void api.agents.openInstallPage(agent.id)}
          >
            Install page
            <ArrowUpRight aria-hidden="true" />
          </Button>
        )}
      </div>
      {/* Always there, because a screen reader reads only what changes inside of it. */}
      <div role="status" className="type-small leading-5">
        {isAsPressed && (
          <p className="mt-2">
            {isOn
              ? `Start a new session in ${name} and ask:`
              : 'A session that was open may keep CoreLive until you end it.'}
          </p>
        )}
      </div>
      {isAsPressed && isOn && (
        <div ref={showMessage}>
          <CopyText label={`Copy the question for ${name}`}>
            {QUESTION}
          </CopyText>
          {agent.hint && (
            <p className="type-small leading-5 text-muted-foreground">
              {agent.hint}
            </p>
          )}
        </div>
      )}
      {failure && (
        <div ref={showMessage} className="mt-2">
          <p role="alert" className="type-small leading-5 text-destructive">
            {explain(name, failure)}
          </p>
          {failure !== 'unknown' && failure.command !== null && (
            <CopyText label={`Copy the command for ${name}`}>
              {failure.command}
            </CopyText>
          )}
        </div>
      )}
    </li>
  )
}
