'use client'

import dynamic from 'next/dynamic'
import { useState } from 'react'

import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { HeatmapDay } from '@/hooks/useHeatmapData'
import { formatCalendarDay } from '@/lib/formatCalendarDay'

import { ActivityDaySelector } from './ActivityDaySelector'
import { CategoryTotals } from './CategoryTotals'
import { DailyCompletionsFrame } from './DailyCompletionsFrame'
import { HomeSection, HomeSectionHeader } from './HomeSection'
import { openDay } from './openDay'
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
 * The last 7 or 30 days below the year: how many lines, on which days, in which categories.
 * The chart and the list of days open a day through {@link openDay}.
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

  return (
    <HomeSection
      aria-labelledby="recent-heading"
      className="@container/recent-activity"
    >
      <HomeSectionHeader
        title={
          <h2 id="recent-heading" className="type-h3">
            Last {period} days
          </h2>
        }
        description={
          <p aria-live="polite">
            <time dateTime={start}>{formatCalendarDay(start)}</time>
            {' – '}
            <time dateTime={end}>{formatCalendarDay(end)}</time>
            {total > 0 ? '. Choose a bar to read its day.' : null}
          </p>
        }
        actions={
          <ToggleGroup
            type="single"
            value={String(period)}
            aria-label="Days to show"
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
        }
      />
      {isRefreshUnavailable ? (
        <p role="status" className="text-sm text-muted-foreground">
          These days are from the last time they loaded.
        </p>
      ) : null}
      <div className="@min-[48rem]/recent-activity:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] grid min-h-[22rem] min-w-0 content-start gap-x-12 gap-y-8">
        <div className="min-w-0 space-y-5">
          <dl className="flex flex-wrap gap-x-10 gap-y-3">
            <div className="flex flex-col-reverse gap-0.5">
              <dt className="type-small text-muted-foreground">
                Finished lines
              </dt>
              <dd className="font-mono text-2xl font-medium tabular-nums">
                {total}
              </dd>
            </div>
            <div className="flex flex-col-reverse gap-0.5">
              <dt className="type-small text-muted-foreground">
                Days with a finished line
              </dt>
              <dd className="font-mono text-2xl font-medium tabular-nums">
                {activeDays}
              </dd>
            </div>
          </dl>
          {total > 0 ? (
            <DailyCompletionsChart days={days} onOpenDay={openDay} />
          ) : !isRefreshUnavailable ? (
            <p className="text-sm text-muted-foreground">
              No finished lines in this period.
            </p>
          ) : null}
          <ActivityDaySelector days={days} onOpenDay={openDay} />
        </div>
        {total > 0 ? (
          <div className="min-w-0 space-y-2">
            <h3 className="text-sm font-medium">By category</h3>
            <CategoryTotals
              categories={categories}
              label="Finished lines by category"
              periodTotal={total}
            />
          </div>
        ) : null}
      </div>
    </HomeSection>
  )
}

/** Keeps the room of the last days while they load, so the journal below does not jump.
 * {@link Dashboard} shows it.
 * @example <RecentActivityPlaceholder />
 */
export function RecentActivityPlaceholder() {
  return (
    <div
      aria-hidden="true"
      className="sm:pointer-coarse:h-[45.75rem] grid h-[52.5rem] content-start gap-5 sm:h-[40.5rem] lg:h-[22rem] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-x-12"
    >
      <Skeleton className="h-72" />
      <Skeleton className="h-72 max-lg:hidden" />
    </div>
  )
}
