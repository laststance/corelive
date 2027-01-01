import { ORPCError } from '@orpc/client'
import { Copy } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { match, P } from 'ts-pattern'

import { formatLinesAsText } from '@/components/settings/formatLinesAsText'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { DayDetailTask } from '@/server/schemas/completed'

import { describeDayCount } from './describeDayCount'
import { INLINE_BUTTON_CLASS } from './inlineButton'

/** A number of lines that are copied, or what stands in the way. */
type CopyState =
  'idle' | 'copying' | 'refused' | 'unreachable' | 'failed' | number

/** Puts lines that still have to be read into the clipboard.
 *
 * Safari takes them only from a promise that is handed over in the press itself. Lines that do not come make the
 * clipboard fail too, so they are asked for the reason first.
 * @returns How many lines there are, or who failed: the browser, the connection, or the server with its answer.
 * @example await copyLater(async () => collectLines(fetchPage, show)) // => 12
 */
async function copyLater(
  readTasks: () => Promise<readonly DayDetailTask[]>,
): Promise<CopyState> {
  const tasks = readTasks()
  const text = tasks.then(
    (lines) => new Blob([formatLinesAsText(lines)], { type: 'text/plain' }),
  )
  const [writing, reading] = await Promise.allSettled([
    navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })]),
    text,
  ])
  if (reading.status === 'rejected')
    return reading.reason instanceof ORPCError ? 'failed' : 'unreachable'
  return writing.status === 'fulfilled' ? (await tasks).length : 'refused'
}

/**
 * Copies finished lines as text, for a report or a message.
 *
 * {@link DayDetailDialog} gives it the lines of a day, and {@link CompletedTodos} a way to read all lines of the
 * view, also the ones that are not loaded yet. The text has the same form as the file from Settings.
 * A browser can refuse the clipboard, and the connection can be gone. The button says which of them it was.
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
  const [state, setState] = useState<CopyState>('idle')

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
            setState('refused')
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
          .with('refused', () =>
            // Of the lines that had to be read first, most do not stand on the page.
            typeof tasks === 'function' ? (
              <>
                The browser did not allow it. Download as text in{' '}
                <Link
                  href="/settings"
                  className="rounded-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Settings
                </Link>{' '}
                has all your lines.
              </>
            ) : (
              'The browser did not allow it. Select the lines and copy them.'
            ),
          )
          .with(
            'unreachable',
            () =>
              'CoreLive could not reach the server. Check your connection. Nothing was copied.',
          )
          .with(
            'failed',
            () => 'That did not work. Nothing was copied. Try again.',
          )
          .exhaustive()}
      </p>
    </div>
  )
}
