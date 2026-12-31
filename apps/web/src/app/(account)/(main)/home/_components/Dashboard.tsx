'use client'
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query'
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

import { CompletedTodos } from './CompletedTodos'
import { ContributionGraph, HeatmapPlaceholder } from './ContributionGraph'
import { HomeSection } from './HomeSection'
import { openDay } from './openDay'
import {
  RecentActivityCard,
  RecentActivityPlaceholder,
} from './RecentActivityCard'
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
        <HomeSection>
          <HeadingPlaceholder sentenceClass="h-9 max-sm:h-19" />
          <TodayPlaceholder />
        </HomeSection>
        <HomeSection>
          <HeadingPlaceholder sentenceClass="max-sm:h-9" hasActions />
          <HeatmapPlaceholder />
        </HomeSection>
        <HomeSection>
          <HeadingPlaceholder hasActions />
          <RecentActivityPlaceholder />
        </HomeSection>
        <HomeSection>
          <HeadingPlaceholder />
          <Skeleton className="h-96" />
        </HomeSection>
      </div>
    </>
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
        <Skeleton className="pointer-coarse:h-11 h-9 w-40" />
      ) : null}
    </div>
  )
}

/**
 * Answers three questions from top to bottom: what the person finished today, what the year looks
 * like, and where a line from before is. {@link DashboardContent} renders it below the page header.
 * Today, the year and the last days share one snapshot.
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
  const yearReviewButtonRef = useRef<HTMLButtonElement>(null)

  const { data: categoryData } = useQuery({
    ...orpc.category.list.queryOptions({}),
    enabled: isClerkQueryReady,
  })

  const activity = useHeatmapData()
  const today = useToday(activity)
  const [yearsBack, setYearsBack] = useState(0)
  const earlierActivity = useHeatmapData({
    through: shiftIsoDate(today.day, -yearsBack * HOME_HEATMAP_DAYS),
    isEnabled: yearsBack > 0,
  })
  const shownActivity = yearsBack > 0 ? earlierActivity : activity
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

  return (
    <div className="min-w-0">
      <TodaySection
        today={today}
        onOpenDay={openDay}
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
          years={{
            back: yearsBack,
            hasEarlier:
              activity.firstDay !== null &&
              activity.firstDay <=
                shiftIsoDate(today.day, -(yearsBack + 1) * HOME_HEATMAP_DAYS),
            onChange: setYearsBack,
          }}
          headerAction={
            showsYearReviewButton ? (
              <Button
                ref={yearReviewButtonRef}
                type="button"
                variant="outline"
                // Beside an earlier year, it would open another one than the one on screen. It keeps its
                // room, so that the arrows stay below the pointer.
                className={cn(yearsBack > 0 && 'invisible')}
                onClick={() => setIsYearReviewOpen(true)}
              >
                Year in review
              </Button>
            ) : null
          }
        />
        {activity.hasData ? (
          <YearInReviewModal
            open={isYearReviewOpen}
            onOpenChange={setIsYearReviewOpen}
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
        {activity.throughDate ? (
          <RecentActivityCard
            dataByDate={activity.dataByDate}
            throughDate={activity.throughDate}
            isRefreshUnavailable={activityRefreshUnavailable}
          />
        ) : (
          <HomeSection aria-labelledby="recent-heading">
            <div className="space-y-1">
              <h2 id="recent-heading" className="type-h3">
                Last 7 days
              </h2>
              {activity.isLoading ? (
                // The dates of the period.
                <Skeleton aria-hidden="true" className="h-5 w-64" />
              ) : null}
            </div>
            {activity.isLoading ? (
              <RecentActivityPlaceholder />
            ) : (
              <p className="text-sm text-muted-foreground">
                These days could not load either.
              </p>
            )}
          </HomeSection>
        )}
        <SundayDigestCard
          dataByDate={activity.dataByDate}
          hidden={activityRefreshUnavailable}
        />
      </Suspense>

      <CompletedTodos
        categories={categoryData?.categories}
        hasActivityData={activity.hasData}
        firstDay={activity.firstDay}
        isRetriedAbove={isUnreachable}
        countByDay={
          activity.isCurrentDay
            ? (day) => activity.dataByDate.get(day)?.count
            : undefined
        }
      />
    </div>
  )
}
