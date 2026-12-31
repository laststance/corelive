import type { Metadata } from 'next'

import { InlineText } from '../../../_components/InlineText'
import {
  ReferenceFrame,
  ReferenceRow,
  ReferenceRows,
} from '../../../_components/ReferenceFrame'
import { AGENT_TOOL_LIST } from '../../../_content'
import { AGENT_TOOLS } from '../../../_content/reference/agentTools'

export const metadata: Metadata = {
  title: 'Tools for AI agents',
  description: `The ${AGENT_TOOL_LIST.length} things that an AI agent on your Mac can do in CoreLive, each with an example request.`,
  alternates: { canonical: '/help/reference/agent-tools' },
}

/** Every tool that an AI agent can use, in words for people who do not write code. */
export default function AgentToolsPage() {
  return (
    <ReferenceFrame
      title="Tools for AI agents"
      text="This is what an AI agent can do in CoreLive after you [connect it](/help/ai-agents). Say what you want in your own words. The agent chooses the tool."
      count={`${AGENT_TOOL_LIST.length} tools, ${AGENT_TOOL_LIST.filter(({ onlyReads }) => onlyReads).length} of them only read`}
      sections={AGENT_TOOLS.map(({ title, tools }) => ({
        title,
        count: tools.length,
      }))}
    >
      {AGENT_TOOLS.map(({ title, text, tools }) => (
        <ReferenceRows key={title} title={title} text={text}>
          {tools.map(
            ({ name, title: action, text: explanation, ask, onlyReads }) => (
              <ReferenceRow
                key={name}
                id={name}
                name={
                  <>
                    {action}
                    <code className="wrap-anywhere mt-0.5 block font-mono text-xs font-normal text-muted-foreground">
                      {name}
                    </code>
                    {onlyReads && (
                      <span className="type-small mt-0.5 block text-muted-foreground">
                        Only reads
                      </span>
                    )}
                  </>
                }
              >
                <p>
                  <InlineText text={explanation} />
                </p>
                <p className="text-muted-foreground">
                  <span className="sr-only">Example: </span>“{ask}”
                </p>
              </ReferenceRow>
            ),
          )}
        </ReferenceRows>
      ))}
    </ReferenceFrame>
  )
}
