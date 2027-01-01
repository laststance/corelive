import { Copy } from 'lucide-react'
import { useState } from 'react'
import { match } from 'ts-pattern'

import { formatLinesAsText } from '@/components/settings/formatLinesAsText'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { DayDetailTask } from '@/server/schemas/completed'

/** Puts lines that still have to be read into the clipboard.
 *
 * Safari takes them only from a promise that is handed over in the press itself.
 * @example await copyLater(async () => collectLines(fetchPage, show))
 */
async function copyLater(
  readTasks: () => Promise<readonly DayDetailTask[]>,
): Promise<void> {
  const text = readTasks().then(
    (tasks) => new Blob([formatLinesAsText(tasks)], { type: 'text/plain' }),
  )
  await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })])
}

/**
 * Copies finished lines as text, for a report or a message.
 *
 * {@link DayDetailDialog} gives it the lines of a day, and {@link CompletedTodos} a way to read all lines of the
 * view, also the ones that are not loaded yet. The text has the same form as the file from Settings.
 * A browser can refuse the clipboard, and then the button says so.
 * @param tasks - The lines, newest first, or how to get them.
 * @param isInline - Underlined words beside the number of the lines, and no button with a border.
 * @example <CopyLinesButton tasks={data.tasks} />
 */
export function CopyLinesButton({
  tasks,
  isInline = false,
}: {
  tasks: readonly DayDetailTask[] | (() => Promise<readonly DayDetailTask[]>)
  isInline?: boolean
}) {
  const [state, setState] = useState<'idle' | 'copying' | 'copied' | 'failed'>(
    'idle',
  )

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button
        type="button"
        variant={isInline ? 'link' : 'outline'}
        className={cn(
          isInline &&
            'type-small pointer-coarse:h-11 h-6 px-0 font-normal underline',
        )}
        aria-disabled={state === 'copying'}
        onClick={async () => {
          if (state === 'copying') return
          // The news of the last press go first, so that a second one is heard too.
          setState(typeof tasks === 'function' ? 'copying' : 'idle')
          try {
            if (typeof tasks === 'function') await copyLater(tasks)
            else await navigator.clipboard.writeText(formatLinesAsText(tasks))
            setState('copied')
          } catch {
            setState('failed')
          }
        }}
      >
        {isInline ? null : <Copy aria-hidden="true" />}
        Copy as text
      </Button>
      {/* Always present, so a screen reader hears the text when it arrives. */}
      <p role="status" className="type-small text-muted-foreground">
        {match(state)
          .with('idle', () => null)
          .with('copying', () => 'Copying…')
          .with('copied', () => 'Copied.')
          .with('failed', () =>
            typeof tasks === 'function'
              ? 'That did not work. Nothing was copied. Try again.'
              : 'The browser did not allow it. Select the lines and copy them.',
          )
          .exhaustive()}
      </p>
    </div>
  )
}
