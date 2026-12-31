'use client'

import dynamic from 'next/dynamic'
import { useState } from 'react'

import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { HeatmapDay } from '@/hooks/useHeatmapData'
import { buildDateSyncUrl } from '@/lib/buildDateSyncUrl'
import { formatCalendarDay } from '@/lib/formatCalendarDay'

import { ActivityDaySelector } from './ActivityDaySelector'
import { CategoryTotals } from './CategoryTotals'
import { DailyCompletionsFrame } from './DailyCompletionsFrame'
import { getRecentActivity, type ActivityPeriod } from './recentActivity'

/** Its library is one of the largest files of the app, so the page is there first. */
const DailyCompletionsChart = dynamic(
  async () =>
    import('./DailyCompletionsChart').then(
      (file) => file.DailyCompletionsChart,
      // A lost connection costs only the chart, not the whole page.
      () => ChartUnavailable,
    ),
  { ssr: false, loading: () => <DailyCompletionsFrame /> },
)

/** Stands in for the chart when its file could not be loaded.
 * @example <ChartUnavailable />
 */
function ChartUnavailable() {
  return (
    <DailyCompletionsFrame>
      <p className="h-40 text-sm text-muted-foreground">
        The chart could not be loaded. Reload the page to try again. Every day
        is in the list below.
      </p>
    </DailyCompletionsFrame>
  )
}

const PERIODS = [7, 30] as const satisfies readonly ActivityPeriod[]

/**
 * Shows recent completions beneath the annual heatmap. Both chart and keyboard
 * controls use the day-detail URL consumed by {@link ContributionGraph}.
 * @example
 * <RecentActivityCard dataByDate={heatmapByDate} throughDate="2026-10-01" />
 */
export function RecentActivityCard({
  dataByDate,
  throughDate,
  isRefreshUnavailable = false,
}: {
  isRefreshUnavailable?: boolean
  dataByDate: ReadonlyMap<string, HeatmapDay>
  throughDate: string
}) {
  const [period, setPeriod] = useState<ActivityPeriod>(7)
  const { start, end, days, total, activeDays, categories } = getRecentActivity(
    {
      dataByDate,
      today: throughDate,
      period,
    },
  )

  const openDay = (date: string): void => {
    const { search, pathname, hash } = window.location
    const url = buildDateSyncUrl(search, pathname, date)
    window.history.replaceState(null, '', url + hash)
  }

  return (
    <Card className="@container/recent-activity">
      <CardHeader className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="space-y-1">
          <h2 className="type-h3">Recent activity</h2>
          <p aria-live="polite" className="type-small text-muted-foreground">
            <time dateTime={start}>{formatCalendarDay(start)}</time>
            {' – '}
            <time dateTime={end}>{formatCalendarDay(end)}</time>
          </p>
        </div>
        <ToggleGroup
          type="single"
          value={String(period)}
          aria-label="Activity period"
          onValueChange={(nextValue) => {
            // Radix emits an empty value when the active item is pressed; keep one period selected.
            const nextPeriod = PERIODS.find(
              (days) => String(days) === nextValue,
            )
            if (nextPeriod) setPeriod(nextPeriod)
          }}
        >
          {PERIODS.map((days) => (
            <ToggleGroupItem key={days} value={String(days)}>
              {days} days
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </CardHeader>

      <CardContent className="space-y-5">
        <dl className="flex flex-wrap gap-x-10 gap-y-3">
          <div className="flex flex-col-reverse gap-0.5">
            <dt className="type-small text-muted-foreground">Completed</dt>
            <dd className="font-mono text-2xl font-medium tabular-nums">
              {total}
            </dd>
          </div>
          <div className="flex flex-col-reverse gap-0.5">
            <dt className="type-small text-muted-foreground">Active days</dt>
            <dd className="font-mono text-2xl font-medium tabular-nums">
              {activeDays}
            </dd>
          </div>
        </dl>

        {isRefreshUnavailable ? (
          <p role="status" className="text-sm text-muted-foreground">
            Recent activity is showing the last loaded data.
          </p>
        ) : null}
        <div className="@min-[40rem]/recent-activity:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] grid min-w-0 gap-6 border-t pt-5">
          <div className="min-w-0 space-y-3">
            {total > 0 ? (
              <DailyCompletionsChart days={days} onOpenDay={openDay} />
            ) : !isRefreshUnavailable ? (
              <p className="text-sm text-muted-foreground">
                No completions in this period.
              </p>
            ) : null}
            <ActivityDaySelector days={days} onOpenDay={openDay} />
          </div>
          {total > 0 ? (
            <section className="@min-[40rem]/recent-activity:border-t-0 @min-[40rem]/recent-activity:border-l @min-[40rem]/recent-activity:pt-0 @min-[40rem]/recent-activity:pl-6 min-w-0 space-y-3 border-t pt-5">
              <h3 className="text-sm font-medium">Category breakdown</h3>
              <CategoryTotals
                categories={categories}
                label="Completed by category"
                periodTotal={total}
              />
            </section>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
