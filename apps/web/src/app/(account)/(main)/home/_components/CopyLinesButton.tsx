import { Copy } from 'lucide-react'
import { useState } from 'react'
import { match, P } from 'ts-pattern'

import { formatLinesAsText } from '@/components/settings/formatLinesAsText'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { DayDetailTask } from '@/server/schemas/completed'

import { describeDayCount } from './describeDayCount'
import { INLINE_BUTTON_CLASS } from './inlineButton'

/** Puts lines that still have to be read into the clipboard.
 *
 * Safari takes them only from a promise that is handed over in the press itself.
 * @returns How many lines there are.
 * @example await copyLater(async () => collectLines(fetchPage, show))
 */
async function copyLater(
  readTasks: () => Promise<readonly DayDetailTask[]>,
): Promise<number> {
  const tasks = readTasks()
  const text = tasks.then(
    (lines) => new Blob([formatLinesAsText(lines)], { type: 'text/plain' }),
  )
  await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })])
  return (await tasks).length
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
  /** A number of lines that are copied, or what stands in the way. */
  const [state, setState] = useState<'idle' | 'copying' | 'failed' | number>(
    'idle',
  )

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button
        type="button"
        variant={isInline ? 'link' : 'outline'}
        className={cn(isInline && INLINE_BUTTON_CLASS)}
        aria-disabled={state === 'copying'}
        onClick={async () => {
          if (state === 'copying') return
          // The news of the last press go first, so that a second one is heard too.
          setState(typeof tasks === 'function' ? 'copying' : 'idle')
          try {
            if (typeof tasks === 'function') setState(await copyLater(tasks))
            else {
              await navigator.clipboard.writeText(formatLinesAsText(tasks))
              setState(tasks.length)
            }
          } catch {
            setState('failed')
          }
        }}
      >
        {isInline ? null : <Copy aria-hidden="true" />}
        Copy as text
      </Button>
      {/* Always present, so a screen reader hears the text when it arrives. */}
      <p
        role="status"
        // Without a text it takes no room, or what follows would stand apart.
        className="type-small text-muted-foreground empty:-ml-3"
      >
        {match(state)
          .with('idle', () => null)
          .with('copying', () => 'Copying…')
          .with(P.number, (count) => `${describeDayCount(count)} copied.`)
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
