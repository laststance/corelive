import { Eye, TriangleAlert } from 'lucide-react'
import type { Metadata } from 'next'

import { InlineText } from '../../../_components/InlineText'
import {
  ReferenceFrame,
  ReferenceRow,
  ReferenceRows,
  RowNote,
} from '../../../_components/ReferenceFrame'
import { AGENT_TOOL_LIST } from '../../../_content'
import { AGENT_TOOLS } from '../../../_content/reference/agentTools'

export const metadata: Metadata = {
  title: 'Tools for AI agents',
  description: `The ${AGENT_TOOL_LIST.length} tools that an AI agent on your Mac gets from CoreLive, with example requests.`,
  alternates: { canonical: '/help/reference/agent-tools' },
}

const READING_COUNT = AGENT_TOOL_LIST.filter(
  ({ onlyReads }) => onlyReads,
).length

/** Every tool that an AI agent can use, in words for people who do not write code. */
export default function AgentToolsPage() {
  return (
    <ReferenceFrame
      title="Tools for AI agents"
      text={`This is what an AI agent can do in CoreLive after you [connect it](/help/ai-agents). Say what you want in your own words, and the agent chooses the tool. ${READING_COUNT} of them only read. CoreLive does not ask before an agent uses one.`}
      count={`${AGENT_TOOL_LIST.length} tools`}
      suggestions={[
        { label: 'Tools that only read', word: 'Only reads' },
        { label: 'Tools to be careful with', word: 'Careful' },
      ]}
      sections={AGENT_TOOLS.map(({ title, tools }) => ({
        title,
        count: tools.length,
      }))}
    >
      {AGENT_TOOLS.map(({ title, text, isRare, tools }) => (
        <ReferenceRows
          key={title}
          title={title}
          text={text}
          folded={isRare ? `Show these ${tools.length} tools` : undefined}
        >
          {tools.map(
            ({ name, title: action, text: explanation, ask, ...tool }) => (
              <ReferenceRow
                key={name}
                id={name}
                find={name.replaceAll('_', ' ')}
                name={action}
              >
                <p>
                  <InlineText text={explanation} />
                </p>
                {tool.careful && (
                  <p className="flex gap-2">
                    <TriangleAlert
                      aria-hidden="true"
                      className="mt-1 size-4 shrink-0"
                    />
                    <span>
                      <strong className="font-semibold">Careful:</strong>{' '}
                      {tool.careful}
                    </span>
                  </p>
                )}
                {ask ? (
                  <p className="text-muted-foreground group-target/row:text-foreground">
                    <span className="sr-only">Example: </span>“{ask}”
                  </p>
                ) : null}
                {tool.onlyReads && (
                  <p className="type-small flex items-center gap-1.5 text-muted-foreground group-target/row:text-foreground">
                    <Eye aria-hidden="true" className="size-4" />
                    Only reads
                  </p>
                )}
                <RowNote term="The agent calls it">
                  <code className="wrap-anywhere font-mono text-xs">
                    {name}
                  </code>
                </RowNote>
              </ReferenceRow>
            ),
          )}
        </ReferenceRows>
      ))}
    </ReferenceFrame>
  )
}
