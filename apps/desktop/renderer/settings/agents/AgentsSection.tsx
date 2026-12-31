import type { AgentChange, AgentList } from '@corelive/desktop-contract/agents'
import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { useRef, useState } from 'react'

import { MoveBeforeAgents } from '../../MoveToApplications'
import { runNowAndOnWindowFocus } from '../lib/runNowAndOnWindowFocus'
import { SettingsGroup } from '../SettingRow'
import { useSettingsSectionVisible } from '../SettingsNavigation'
import { useSettings } from '../SettingsProvider'
import { SettingsSection } from '../SettingsSection'

import { AgentRowItem } from './AgentRowItem'
import { CopyText } from './CopyText'

/** What stands above the list where agents cannot be connected. */
const PLACE_NOTICES: Record<AgentList['place'], string | null> = {
  ready: null,
  // {@link MoveBeforeAgents} says it, with its button.
  'outside-applications': null,
  'test-build': 'This test build shows the agents and changes none of them.',
}

/**
 * Settings ▸ AI agents: one press connects an agent on this Mac with CoreLive.
 *
 * Main looks for the agents only while this section can be seen, and again whenever the person
 * comes back to the window, for example from Terminal. Mounted by {@link ElectronSettingsPage}.
 *
 * @example <AgentsSection />
 */
export function AgentsSection() {
  const { api } = useSettings()
  const isVisible = useSettingsSectionVisible('AI agents')
  const [list, setList] = useState<AgentList | null>(null)
  const [isLost, setIsLost] = useState(false)
  // Counts the starts and ends of changes, so that an older look never covers a newer answer.
  const changes = useRef(0)

  useCycleEffect(() => {
    if (!isVisible) return
    const look = async (isStale: () => boolean): Promise<void> => {
      let seen: number
      let next: AgentList | null
      do {
        seen = changes.current
        next = await api.agents.list().catch(() => null)
        if (isStale()) return
      } while (seen !== changes.current)
      setIsLost(next === null)
      if (next) setList(next)
    }
    return runNowAndOnWindowFocus((isStale) => void look(isStale))
  }, [api, isVisible])

  /** Runs one change and puts its answer into the list. */
  const change = async (
    id: string,
    isWanted: boolean,
  ): Promise<AgentChange> => {
    changes.current += 1
    try {
      const answer = await api.agents.change(id, isWanted)
      setList(
        (current) =>
          current && {
            ...current,
            agents: current.agents.map((agent) =>
              agent.id === id ? answer.agent : agent,
            ),
          },
      )
      return answer
    } finally {
      changes.current += 1
    }
  }

  let notice = list
    ? PLACE_NOTICES[list.place]
    : 'Looking for agents on this Mac…'
  if (list?.place === 'ready' && list.isShellSilent)
    notice =
      'Your login shell did not answer, so CoreLive looked for agents in the usual folders only.'
  if (isLost)
    notice =
      'CoreLive could not look for agents. Come back to this window to try again.'
  return (
    <SettingsSection label="AI agents">
      <SettingsGroup title="Agents on this Mac">
        <div role="status" className="type-small leading-5 empty:hidden">
          {notice && <p>{notice}</p>}
        </div>
        {list?.place === 'outside-applications' && (
          <MoveBeforeAgents api={api.place} />
        )}
        {list && (
          <>
            <p className="type-small leading-5 text-muted-foreground">
              A connected agent can read and change your notes, finished lines,
              categories and settings. CoreLive does not ask before each step.
            </p>
            <ul className="space-y-4">
              {list.agents.map((agent) => (
                <AgentRowItem
                  key={agent.id}
                  agent={agent}
                  canChange={list.place === 'ready'}
                  lender={list.agents.find(
                    ({ id, connection }) =>
                      id === agent.alsoReads && connection.state === 'on',
                  )}
                  onChange={change}
                />
              ))}
            </ul>
          </>
        )}
      </SettingsGroup>
      {list?.place === 'ready' && (
        <SettingsGroup title="Another agent">
          <div>
            <p className="type-small leading-5 text-muted-foreground">
              Register this command as an MCP server:
            </p>
            <CopyText label="Copy the command of CoreLive">
              {list.helper}
            </CopyText>
          </div>
        </SettingsGroup>
      )}
    </SettingsSection>
  )
}
