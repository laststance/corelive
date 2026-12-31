'use client'

import { match, P } from 'ts-pattern'

import { MacDownloadLink } from '@/components/MacDownloadLink'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { useHeatmapData } from '@/hooks/useHeatmapData'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { formatClockTime } from '@/lib/formatClockTime'
import { getLocalDay } from '@/lib/getLocalDay'

import { SettingsSection } from './SettingsSection'

/**
 * Says whether a Mac sends lines to this account, and where the settings are that a person does not find here.
 * The Settings page renders it last.
 * @example <MacSettings />
 */
export function MacSettings() {
  const { lastReceivedAt, hasData, isError } = useHeatmapData()

  return (
    <SettingsSection
      id="mac"
      title="CoreLive for Mac"
      description="LiveEditor, its theme, shortcuts and sound, Daily lines, the Chrome extension, and the connection to this account are set on your Mac."
    >
      <div className="space-y-4">
        {/* Its line is always there, so nothing below moves when the answer comes. */}
        <p className="type-body min-h-6 font-medium">
          {match({ hasData, isError, lastReceivedAt })
            .with({ lastReceivedAt: P.string }, ({ lastReceivedAt: at }) => {
              const received = new Date(at)
              return `Your Mac last sent a line on ${formatCalendarDay(getLocalDay(received))}, ${formatClockTime(received)}.`
            })
            .with(
              { hasData: true },
              () => 'No Mac has sent a line to this account yet.',
            )
            .with(
              { isError: true },
              () => 'Whether your Mac is connected could not be checked.',
            )
            .otherwise(() => null)}
        </p>
        <ol className="type-body list-decimal space-y-1 pl-5">
          <li>Open CoreLive on your Mac.</li>
          <li>
            Press <Kbd>⌘</Kbd> <Kbd>,</Kbd> to open its Settings.
          </li>
          <li>
            {hasData && !lastReceivedAt
              ? 'Choose Account and press Connect this Mac to send your finished lines here.'
              : 'Choose Account to see the connection, or to connect this Mac.'}
          </li>
        </ol>
        <Button asChild variant="outline">
          <MacDownloadLink />
        </Button>
      </div>
    </SettingsSection>
  )
}
