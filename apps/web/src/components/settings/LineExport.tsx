'use client'

import { useQueryClient } from '@tanstack/react-query'
import { CircleAlert, Download } from 'lucide-react'
import { useRef, useState } from 'react'

import { describeDayCount } from '@/app/(account)/(main)/home/_components/describeDayCount'
import { Button } from '@/components/ui/button'
import { getLocalTodayIsoDate } from '@/lib/getLocalTodayIsoDate'
import { log } from '@/lib/logger'
import { orpc } from '@/lib/orpc/client-query'
import { cn } from '@/lib/utils'

import { collectLines } from './collectLines'
import { formatLinesAsText } from './formatLinesAsText'
import { SettingsRow } from './SettingsRow'

/** The file that is being made, so that there is never a second one. It goes on when its page is left. */
let runningExport: AbortController | null = null

type ExportState =
  | { name: 'idle' }
  | { name: 'loading'; done: number; total: number | null }
  | { name: 'saved'; total: number }
  | { name: 'empty' }
  | { name: 'failed'; isOffline: boolean }

/** Says how far the file is.
 * @example describeExport({ name: 'saved', total: 813 }) // => '813 finished lines are in your downloads.'
 */
function describeExport(state: ExportState): string | null {
  switch (state.name) {
    case 'loading':
      return state.total === null
        ? 'Collecting your lines…'
        : `${state.done.toLocaleString('en-US')} of ${state.total.toLocaleString('en-US')} lines…`
    case 'saved':
      return `${describeDayCount(state.total)} ${state.total === 1 ? 'is' : 'are'} in your downloads.`
    case 'empty':
      return 'There is no finished line yet, so there is no file.'
    case 'failed':
      return state.isOffline
        ? 'You are offline, so there is no file. Nothing was changed. Try again when you are back online.'
        : 'The file could not be made. Nothing was changed. Try again.'
    case 'idle':
      return null
  }
}

/**
 * Saves every finished line of the account as a text file, day by day.
 *
 * What a person finished is theirs, so it can leave. {@link AccountSettings} shows it. The file comes
 * from the same pages as the journal, newest line first, so no line is missing in one of the two.
 * @example <LineExport />
 */
export function LineExport() {
  const queryClient = useQueryClient()
  const [state, setState] = useState<ExportState>({ name: 'idle' })
  const isLoading = state.name === 'loading'
  const downloadRef = useRef<HTMLButtonElement>(null)

  const save = async (): Promise<void> => {
    if (isLoading) return
    // One is under way when somebody has left this page and came back.
    runningExport?.abort()
    const attempt = new AbortController()
    runningExport = attempt
    setState({ name: 'loading', done: 0, total: null })
    try {
      const entries = await collectLines(
        async (input) => {
          attempt.signal.throwIfAborted()
          const options = orpc.completed.journal.queryOptions({ input })
          const stop = (): void =>
            void queryClient.cancelQueries({
              queryKey: options.queryKey,
              exact: true,
            })
          attempt.signal.addEventListener('abort', stop)
          try {
            return await queryClient.fetchQuery({
              ...options,
              staleTime: 0,
              // Without a connection it would wait for one, and say nothing.
              networkMode: 'always',
              ...(navigator.onLine ? {} : { retry: false }),
              // The whole history does not belong into the saved cache of the browser.
              gcTime: 0,
            })
          } finally {
            attempt.signal.removeEventListener('abort', stop)
          }
        },
        (done, total) => {
          if (!attempt.signal.aborted)
            setState({ name: 'loading', done, total })
        },
      )
      if (attempt.signal.aborted) return
      if (entries.length === 0) {
        setState({ name: 'empty' })
        return
      }
      const url = URL.createObjectURL(
        new Blob([formatLinesAsText(entries)], {
          type: 'text/plain;charset=utf-8',
        }),
      )
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `corelive-finished-lines-${getLocalTodayIsoDate()}.txt`
      anchor.click()
      // Safari reads the file only after the click has returned.
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      setState({ name: 'saved', total: entries.length })
    } catch (error) {
      if (attempt.signal.aborted) return
      log.error('Could not export the finished lines:', error)
      setState({ name: 'failed', isOffline: !navigator.onLine })
    }
  }

  return (
    <SettingsRow
      title={<h3 className="settings-label">Your finished lines as a file</h3>}
      description={
        // The news take the place of the description, so nothing below moves.
        <p
          role="status"
          className={cn(
            'min-h-[1lh]',
            state.name === 'failed' && 'text-destructive',
          )}
        >
          {state.name === 'failed' ? (
            <CircleAlert
              aria-hidden="true"
              className="mr-1.5 inline size-4 align-[-0.2em]"
            />
          ) : null}
          {describeExport(state) ??
            'One text file with every line, its day, time and category.'}
        </p>
      }
    >
      <div className="flex gap-2">
        <Button
          ref={downloadRef}
          type="button"
          variant="outline"
          aria-disabled={isLoading}
          onClick={() => void save()}
        >
          <Download aria-hidden="true" />
          Download as text
        </Button>
        {/* Beside the first button and never in its place, so a double press cancels nothing. */}
        {isLoading ? (
          <Button
            type="button"
            variant="ghost"
            className="sm:order-first"
            onClick={() => {
              runningExport?.abort()
              setState({ name: 'idle' })
              downloadRef.current?.focus()
            }}
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </SettingsRow>
  )
}
