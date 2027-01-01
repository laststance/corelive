'use client'

import dynamic from 'next/dynamic'
import type * as React from 'react'
import { useRef } from 'react'

import type { HeatmapDay } from '@/hooks/useHeatmapData'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { JOURNAL_ELEMENT_ID } from '@/lib/showJournal'
import { cn } from '@/lib/utils'

import { ActivityDaySelector } from './ActivityDaySelector'
import { useActivityRange } from './activityRange'
import { ActivityRangeSwitch } from './ActivityRangeSwitch'
import { CategoryTotals } from './CategoryTotals'
import { DailyCompletionsFrame } from './DailyCompletionsFrame'
import { HomeSection, HomeSectionHeader } from './HomeSection'
import { openDay } from './openDay'
import { getRecentActivity } from './recentActivity'
import { ShowAllCategories } from './ShowAllCategories'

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

/**
 * The last 7 or 30 days in place of the year: how many lines, on which days, in which categories.
 *
 * {@link Dashboard} shows it when Activity stands on "30 days" or "7 days". A bar opens its day through
 * {@link openDay}, and a category opens its lines of these days in the Journal.
 * @example
 * <RecentActivityCard dataByDate={heatmapByDate} throughDate="2026-10-01" />
 */
export function RecentActivityCard({
  dataByDate,
  throughDate,
  isRefreshUnavailable = false,
  categoryName,
  titleAction,
}: {
  isRefreshUnavailable?: boolean
  /** The category that the page shows, when it is not all of them. */
  categoryName?: string
  titleAction?: React.ReactNode
  dataByDate: ReadonlyMap<string, HeatmapDay>
  throughDate: string
}) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const range = useActivityRange()
  const period = range === 'year' ? 7 : range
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
          <div
            className={cn(
              'flex items-baseline gap-x-3',
              categoryName === undefined && 'flex-wrap',
            )}
          >
            <h2
              id="recent-heading"
              ref={headingRef}
              tabIndex={-1}
              className="type-h3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Activity
            </h2>
            {categoryName === undefined ? (
              titleAction
            ) : (
              <>
                <p
                  className="type-small min-w-0 truncate text-muted-foreground"
                  title={categoryName}
                >
                  in {categoryName}
                </p>
                <ShowAllCategories headingRef={headingRef} />
              </>
            )}
          </div>
        }
        description={
          <p aria-live="polite">
            Last {period} days:{' '}
            <time dateTime={start}>{formatCalendarDay(start)}</time>
            {' – '}
            <time dateTime={end}>{formatCalendarDay(end)}</time>
          </p>
        }
        actions={<ActivityRangeSwitch range={period} />}
      />
      {isRefreshUnavailable ? (
        <p role="status" className="text-sm text-muted-foreground">
          These days are from the last time they loaded.
        </p>
      ) : null}
      <div className="@min-[48rem]/recent-activity:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] group/days grid min-h-[22rem] min-w-0 content-start gap-x-12 gap-y-8">
        <div className="min-w-0 space-y-5">
          <dl className="type-small flex flex-wrap gap-x-5 gap-y-1 text-muted-foreground">
            <div className="flex flex-row-reverse items-baseline gap-1.5">
              <dt>{total === 1 ? 'finished line' : 'finished lines'}</dt>
              <dd className="font-mono text-base font-medium tabular-nums text-foreground">
                {total}
              </dd>
            </div>
            <div className="flex flex-row-reverse items-baseline gap-1.5">
              <dt>{activeDays === 1 ? 'day' : 'days'} with a finished line</dt>
              <dd className="font-mono text-base font-medium tabular-nums text-foreground">
                {activeDays}
              </dd>
            </div>
          </dl>
          {total > 0 ? (
            <DailyCompletionsChart
              days={days}
              categoryName={categoryName}
              onOpenDay={openDay}
            />
          ) : !isRefreshUnavailable ? (
            <p className="text-sm text-muted-foreground">
              No finished lines in this period.
            </p>
          ) : null}
        </div>
        {total > 0 ? (
          <div className="min-w-0 space-y-2">
            <h3 className="text-sm font-medium">By category</h3>
            <CategoryTotals
              categories={categories}
              label="Finished lines by category"
              periodTotal={total}
              getHref={
                // Beside one category, a row can stand for a part of its lines, and a link would open all.
                categoryName === undefined
                  ? (categoryId) =>
                      `/home?category=${categoryId}&period=custom&from=${start}&to=${end}#${JOURNAL_ELEMENT_ID}`
                  : undefined
              }
            />
          </div>
        ) : null}
        {/* A mouse and the keyboard have the bars. A finger has little room there, and a chart can fail to load. */}
        <div className="group-has-[[data-testid=daily-completions-chart]]/days:pointer-fine:hidden">
          <ActivityDaySelector
            days={days}
            isOneCategory={categoryName !== undefined}
            onOpenDay={openDay}
          />
        </div>
      </div>
    </HomeSection>
  )
}
