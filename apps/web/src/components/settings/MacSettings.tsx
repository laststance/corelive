'use client'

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
  const { lastReceivedAt, hasData } = useHeatmapData()

  return (
    <SettingsSection
      id="mac"
      title="CoreLive for Mac"
      description="LiveEditor, its theme, shortcuts and sound, Daily lines, the Chrome extension, and the connection to this account are set on your Mac."
    >
      <div className="space-y-4">
        {hasData ? (
          <p className="type-body font-medium">
            {lastReceivedAt
              ? `Your Mac last sent a line on ${formatCalendarDay(getLocalDay(new Date(lastReceivedAt)))}, ${formatClockTime(new Date(lastReceivedAt))}.`
              : 'No Mac has sent a line to this account yet.'}
          </p>
        ) : null}
        <ol className="type-body list-decimal space-y-1 pl-5">
          <li>Open CoreLive on your Mac.</li>
          <li>
            Press <Kbd>⌘</Kbd> <Kbd>,</Kbd> to open its Settings.
          </li>
          <li>
            {lastReceivedAt
              ? 'Choose Account to see or end the connection.'
              : 'Choose Account and press Connect this Mac to send your finished lines here.'}
          </li>
        </ol>
        <Button asChild variant="outline">
          <MacDownloadLink />
        </Button>
      </div>
    </SettingsSection>
  )
}
