'use client'
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query'
import type * as React from 'react'
import { Suspense, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useMounted } from '@/hooks/use-mounted'
import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { useHeatmapData } from '@/hooks/useHeatmapData'
import {
  canReopenYearInReview,
  getDaysInYear,
  getReviewDay,
} from '@/lib/aggregate-year-in-review'
import { HOME_HEATMAP_DAYS } from '@/lib/constants/home'
import { orpc } from '@/lib/orpc/client-query'
import { shiftIsoDate } from '@/lib/shiftIsoDate'
import { cn } from '@/lib/utils'

import { useActivityRange } from './activityRange'
import { getJournalRowId } from './CompletedJournalRow'
import { CompletedTodos, NewJournal } from './CompletedTodos'
import { ContributionGraph, HeatmapPlaceholder } from './ContributionGraph'
import { HomeSection } from './HomeSection'
import { INLINE_BUTTON_CLASS } from './inlineButton'
import { openDay } from './openDay'
import { RecentActivityCard } from './RecentActivityCard'
import { SundayDigestCard } from './SundayDigestCard'
import { TodayPlaceholder, TodaySection, useToday } from './TodaySection'
import { useDashboardFreshness } from './useDashboardFreshness'
import { YearInReviewModal } from './YearInReviewModal'

/**
 * Holds the shape of the page while the session and saved data load, so nothing jumps.
 * {@link Dashboard} renders it on the server and until the client is ready.
 * @example <DashboardPlaceholder />
 */
function DashboardPlaceholder() {
  return (
    <>
      <p role="status" className="sr-only">
        Loading your Dashboard…
      </p>
      <div aria-hidden="true">
        <DashboardColumns
          today={
            <HomeSection>
              <HeadingPlaceholder sentenceClass="max-sm:h-9" />
              <TodayPlaceholder />
            </HomeSection>
          }
          activity={
            <HomeSection>
              <HeadingPlaceholder hasActions />
              <HeatmapPlaceholder />
            </HomeSection>
          }
          journal={
            <HomeSection>
              <HeadingPlaceholder />
              <Skeleton className="h-96" />
            </HomeSection>
          }
        />
      </div>
    </>
  )
}

/**
 * The places of the Dashboard. What a person finished is one record at the left: today, and below it the days
 * before. The year stays beside it while they read. Where both have no room, the year stands between today
 * and the journal, and the order for a keyboard and a screen reader is the same everywhere.
 * @example <DashboardColumns today={<TodaySection … />} activity={<ContributionGraph … />} journal={<CompletedTodos … />} />
 */
function DashboardColumns({
  today,
  activity,
  journal,
}: {
  today: React.ReactNode
  activity: React.ReactNode
  journal: React.ReactNode
}) {
  return (
    <div className="@container/dashboard min-w-0">
      <div className="grid grid-cols-[minmax(0,1fr)] @min-[56rem]/dashboard:grid-cols-[minmax(0,1fr)_22.75rem] @min-[56rem]/dashboard:grid-rows-[auto_1fr] @min-[56rem]/dashboard:gap-x-12">
        <div className="min-w-0">{today}</div>
        <div className="min-w-0 border-t @min-[56rem]/dashboard:col-start-2 @min-[56rem]/dashboard:row-span-2 @min-[56rem]/dashboard:row-start-1 @min-[56rem]/dashboard:border-t-0">
          {/* A low window has no room for all of it, so there it goes up with the page. */}
          <div className="activity-column">{activity}</div>
        </div>
        <div className="min-w-0">{journal}</div>
      </div>
    </div>
  )
}

/** Stands for the name, the sentence and the controls of a section, and wraps like {@link HomeSectionHeader}.
 * @param sentenceClass - The height of the sentence, when it has more than one line.
 * @param hasActions - Controls stand on the right, or below on a phone.
 * @example <HeadingPlaceholder hasActions />
 */
function HeadingPlaceholder({
  sentenceClass,
  hasActions = false,
}: {
  sentenceClass?: string
  hasActions?: boolean
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="space-y-2">
        <Skeleton className="h-6 w-28" />
        <Skeleton className={cn('h-4 w-56', sentenceClass)} />
      </div>
      {hasActions ? (
        <Skeleton className="h-9 w-40 pointer-coarse:h-11" />
      ) : null}
    </div>
  )
}

/**
 * Answers three questions: what the person finished today, what the year looks like, and where a line from
 * before is. {@link DashboardContent} renders it below the page header. Today, the year and the last days
 * share one snapshot. An account without any line has the first steps and the empty year, and nothing to filter.
 *
 * @returns The dashboard or a loading state while Clerk and query restoration settle.
 * @example
 * <Dashboard />
 */
export const Dashboard = function Dashboard() {
  const isRestoring = useIsRestoring()
  const isClerkQueryReady = useClerkQueryReady()
  const isMounted = useMounted()
  const queryClient = useQueryClient()
  const [isYearReviewOpen, setIsYearReviewOpen] = useState(false)
  /** December has a year to read that this person has not opened yet. */
  const [isYearReady, setIsYearReady] = useState(false)
  const yearReviewButtonRef = useRef<HTMLButtonElement>(null)

  const { data: categoryData } = useQuery({
    ...orpc.category.list.queryOptions({}),
    enabled: isClerkQueryReady,
  })

  const activity = useHeatmapData()
  const today = useToday(activity)
  const range = useActivityRange()
  const [yearsBack, setYearsBack] = useState(0)
  const earlierActivity = useHeatmapData({
    through: shiftIsoDate(today.day, -yearsBack * HOME_HEATMAP_DAYS),
    isEnabled: yearsBack > 0,
  })
  // The last days always end today, also when the year stood on an earlier one before.
  const shownActivity =
    yearsBack > 0 && range === 'year' ? earlierActivity : activity
  const reviewDay = getReviewDay(today.day)
  // In January, and on the last day of a leap year, the last 365 days miss the start of the reviewed year.
  const needsWholeYear =
    shiftIsoDate(today.day, 1 - HOME_HEATMAP_DAYS) >
    `${reviewDay.slice(0, 4)}-01-01`
  const wholeYear = useHeatmapData({
    through: reviewDay,
    days: getDaysInYear(reviewDay),
    isEnabled:
      needsWholeYear &&
      activity.firstDay !== null &&
      activity.firstDay <= reviewDay,
  })
  const review = needsWholeYear ? wholeYear : activity
  const activityRefreshUnavailable =
    !activity.isCurrentDay || activity.isError || activity.isPaused

  // Completions arrive from the desktop app through sync, so keep Home fresh.
  useDashboardFreshness()

  // Hold the loading state until mount (so server HTML and the hydration pass
  // match), Clerk resolves, and the persister finishes restoring.
  if (!isMounted || !isClerkQueryReady || isRestoring) {
    return <DashboardPlaceholder />
  }

  const showsYearReviewButton =
    activity.hasData &&
    (canReopenYearInReview(activity.dataByDate, today.day, activity.firstDay) ||
      canReopenYearInReview(review.dataByDate, today.day))
  // One lost connection fails every section. Then one button asks for all of them.
  const isUnreachable =
    today.journal.isError &&
    !today.journal.data &&
    activity.isError &&
    !activity.hasData

  const { isNewAccount } = today
  const yearReviewButton =
    // Beside an earlier year, it would open another one than the one on screen.
    showsYearReviewButton && shownActivity === activity ? (
      <Button
        ref={yearReviewButtonRef}
        type="button"
        variant="link"
        className={INLINE_BUTTON_CLASS}
        onClick={() => {
          setIsYearReady(false)
          setIsYearReviewOpen(true)
        }}
      >
        {isYearReady ? 'New: ' : null}Year in review
      </Button>
    ) : null
  const showsLastDays = range !== 'year' && !isNewAccount

  return (
    <DashboardColumns
      today={
        <>
          <TodaySection
            today={today}
            categories={categoryData?.categories}
            onOpenDay={(day) => openDay(day, { isWhole: true })}
            onRetryAll={
              isUnreachable
                ? () =>
                    void queryClient.refetchQueries({
                      type: 'active',
                      predicate: ({ state }) => state.status === 'error',
                    })
                : undefined
            }
          />
          <SundayDigestCard
            dataByDate={activity.dataByDate}
            hidden={activityRefreshUnavailable || isNewAccount}
          />
        </>
      }
      activity={
        <Suspense
          fallback={
            <HomeSection aria-busy>
              <h2 className="type-h3">Activity</h2>
              <HeatmapPlaceholder />
            </HomeSection>
          }
        >
          <ContributionGraph
            activity={shownActivity}
            isRetriedAbove={isUnreachable}
            isNewAccount={isNewAccount}
            categories={categoryData?.categories}
            renderRecentDays={
              showsLastDays && activity.throughDate
                ? (dataByDate, categoryName) => (
                    <RecentActivityCard
                      dataByDate={dataByDate}
                      throughDate={activity.throughDate!}
                      isRefreshUnavailable={activityRefreshUnavailable}
                      categoryName={categoryName}
                      titleAction={yearReviewButton}
                    />
                  )
                : undefined
            }
            years={{
              back: yearsBack,
              hasEarlier:
                activity.firstDay !== null &&
                activity.firstDay <=
                  shiftIsoDate(today.day, -(yearsBack + 1) * HOME_HEATMAP_DAYS),
              onChange: setYearsBack,
            }}
            titleAction={yearReviewButton}
          />
          {activity.hasData ? (
            <YearInReviewModal
              open={isYearReviewOpen}
              onOpenChange={setIsYearReviewOpen}
              onReady={() => setIsYearReady(true)}
              dataByDate={review.dataByDate}
              isLoading={!review.hasData}
              onRetry={
                !review.hasData && (review.isError || review.isPaused)
                  ? () => void review.refetch()
                  : undefined
              }
              fallbackFocusRef={yearReviewButtonRef}
            />
          ) : null}
        </Suspense>
      }
      journal={
        isNewAccount ? (
          <NewJournal />
        ) : (
          <CompletedTodos
            categories={categoryData?.categories}
            firstDay={activity.firstDay}
            isRetriedAbove={isUnreachable}
            rowsAbove={new Set(today.shownLines.map(getJournalRowId))}
            countByDay={
              activity.isCurrentDay
                ? (day) => activity.dataByDate.get(day)?.count
                : undefined
            }
          />
        )
      }
    />
  )
}
