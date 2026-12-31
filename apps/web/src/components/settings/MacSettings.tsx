'use client'

import { useState } from 'react'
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
  const { lastReceivedAt, hasData, isError, isFetching, refetch } =
    useHeatmapData()
  /** A new check forgets that the last one failed, and its button must not vanish below the finger. */
  const [hasFailed, setHasFailed] = useState(false)
  if (isError && !hasFailed) setHasFailed(true)
  if (hasData && hasFailed) setHasFailed(false)

  return (
    <SettingsSection
      id="mac"
      title="CoreLive for Mac"
      description="The app has its own settings, on your Mac."
    >
      <div className="space-y-4">
        {/* Its line is always there, so nothing below moves when the answer comes. */}
        <p className="type-body min-h-6 font-medium">
          {match({ hasData, hasFailed, lastReceivedAt })
            .with({ lastReceivedAt: P.string }, ({ lastReceivedAt: at }) => {
              const received = new Date(at)
              // The day and the time each stay on one line.
              const [day, time] = [
                formatCalendarDay(getLocalDay(received)),
                formatClockTime(received),
              ].map((part) => part.replaceAll(' ', '\u00a0'))
              return `Your Mac last sent a line on ${day}, ${time}.`
            })
            .with(
              { hasData: true },
              () => 'No Mac has sent a line to this account yet.',
            )
            .with(
              { hasFailed: true },
              () => 'Whether your Mac is connected could not be checked.',
            )
            .otherwise(() => null)}
        </p>
        {!hasData && hasFailed ? (
          <Button
            type="button"
            variant="outline"
            aria-disabled={isFetching}
            onClick={() => void refetch()}
          >
            {isFetching ? 'Checking…' : 'Check again'}
          </Button>
        ) : null}
        {lastReceivedAt ? (
          // This Mac is connected, so nobody has to set it up.
          <div className="type-body space-y-1 text-muted-foreground">
            <p>
              Press <Kbd>⌘</Kbd> <Kbd>,</Kbd> in CoreLive to open its settings.
            </p>
            <p>Choose Account to see the connection, or to connect this Mac.</p>
          </div>
        ) : (
          <>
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
          </>
        )}
        {/* For another Mac too: nobody knows here whether this one has the app. */}
        <Button asChild variant="outline">
          <MacDownloadLink />
        </Button>
      </div>
    </SettingsSection>
  )
}
