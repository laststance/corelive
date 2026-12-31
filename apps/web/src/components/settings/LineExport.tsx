'use client'

import { useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useState } from 'react'

import { describeDayCount } from '@/app/(account)/(main)/home/_components/describeDayCount'
import { Button } from '@/components/ui/button'
import { getLocalTodayIsoDate } from '@/lib/getLocalTodayIsoDate'
import { log } from '@/lib/logger'
import { orpc } from '@/lib/orpc/client-query'

import { collectLines } from './collectLines'
import { formatLinesAsText } from './formatLinesAsText'

type ExportState =
  | { name: 'idle' }
  | { name: 'loading'; done: number; total: number | null }
  | { name: 'saved'; total: number }
  | { name: 'empty' }
  | { name: 'failed' }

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
      return 'The file could not be made. Nothing was changed. Try again.'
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

  const save = async (): Promise<void> => {
    if (isLoading) return
    setState({ name: 'loading', done: 0, total: null })
    try {
      const entries = await collectLines(
        async (input) =>
          queryClient.fetchQuery({
            ...orpc.completed.journal.queryOptions({ input }),
            staleTime: 0,
            // The whole history does not belong into the saved cache of the browser.
            gcTime: 0,
          }),
        (done, total) => setState({ name: 'loading', done, total }),
      )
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
      log.error('Could not export the finished lines:', error)
      setState({ name: 'failed' })
    }
  }

  return (
    <div className="mt-6 space-y-2 border-t pt-6">
      <h3 className="settings-label">Your finished lines as a file</h3>
      <p className="type-small max-w-prose text-muted-foreground">
        One text file with every line, its day, time and category.
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          type="button"
          variant="outline"
          aria-disabled={isLoading}
          onClick={() => void save()}
        >
          <Download aria-hidden="true" />
          Download as text
        </Button>
        <p role="status" className="type-small text-muted-foreground">
          {describeExport(state)}
        </p>
      </div>
    </div>
  )
}
