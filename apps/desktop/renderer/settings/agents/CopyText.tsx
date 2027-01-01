import { CodeLine } from '@corelive/live-editor/ui/CodeLine'

import { useSettings } from '../SettingsProvider'

/**
 * A command or a question to take along from Settings.
 *
 * Main copies it, because the bundled windows get no clipboard permission. {@link AgentRowItem} and
 * {@link AgentsSettings} use it, and the steps for Chrome.
 * @param label - What the button copies, for a screen reader.
 * @example <CopyText label="Copy the question">What did I finish today?</CopyText>
 */
export function CopyText({
  label,
  children,
}: {
  label: string
  children: string
}) {
  const { api } = useSettings()
  return (
    <CodeLine
      label={label}
      copy={api.agents.copy}
      refusal="Could not copy it. Select the text and copy it."
    >
      {children}
    </CodeLine>
  )
}
