import { Copy } from 'lucide-react'
import { useState } from 'react'

import { formatLinesAsText } from '@/components/settings/formatLinesAsText'
import { Button } from '@/components/ui/button'
import type { DayDetailTask } from '@/server/schemas/completed'

/**
 * Copies the finished lines of one day as text, for a report or a message.
 *
 * {@link DayDetailDialog} puts it beside "Save as image". The text has the same form as the file from Settings.
 * A browser can refuse the clipboard, and then the button says so.
 * @param tasks - The lines of the day, newest first.
 * @example <CopyDayButton tasks={data.tasks} />
 */
export function CopyDayButton({ tasks }: { tasks: readonly DayDetailTask[] }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Button
        type="button"
        variant="outline"
        onClick={async () => {
          // The news of the last press go first, so that a second one is heard too.
          setState('idle')
          try {
            await navigator.clipboard.writeText(formatLinesAsText(tasks))
            setState('copied')
          } catch {
            setState('failed')
          }
        }}
      >
        <Copy aria-hidden="true" />
        Copy as text
      </Button>
      {/* Always present, so a screen reader hears the text when it arrives. */}
      <p role="status" className="type-small text-muted-foreground">
        {state === 'copied' ? 'Copied.' : null}
        {state === 'failed'
          ? 'The browser did not allow it. Select the lines and copy them.'
          : null}
      </p>
    </div>
  )
}
