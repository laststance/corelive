'use client'
import { useIsRestoring, useQuery } from '@tanstack/react-query'
import { Suspense, useState } from 'react'

import { Grid } from '@/components/grid'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useMounted } from '@/hooks/use-mounted'
import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { useHeatmapData } from '@/hooks/useHeatmapData'
import { canReopenYearInReview } from '@/lib/aggregate-year-in-review'
import { getLocalTodayIsoDate } from '@/lib/getLocalTodayIsoDate'
import { orpc } from '@/lib/orpc/client-query'

import { CompletedTodos } from './CompletedTodos'
import { ContributionGraph } from './ContributionGraph'
import { RecentActivityCard } from './RecentActivityCard'
import { SundayDigestCard } from './SundayDigestCard'
import { useDashboardFreshness } from './useDashboardFreshness'
import { YearInReviewModal } from './YearInReviewModal'

/**
 * Holds the shape of the three Home cards while the session and saved data load, so nothing jumps.
 * {@link Dashboard} renders it on the server and until the client is ready.
 * @example <DashboardPlaceholder />
 */
function DashboardPlaceholder() {
  return (
    <div className="grid gap-6">
      <p role="status" className="sr-only">
        Loading your Dashboard…
      </p>
      {/* Heights follow the loaded heatmap, activity and journal cards. */}
      {['h-40', 'h-72', 'h-96'].map((contentHeight) => (
        <Card key={contentHeight} aria-hidden="true">
          <CardHeader>
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-4 w-56" />
          </CardHeader>
          <CardContent>
            <Skeleton className={contentHeight} />
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

/**
 * Shows the annual heatmap, recent activity, Sunday recap, and journal in
 * {@link DashboardContent}. The activity views share one completion snapshot.
 *
 * @returns The dashboard or a loading state while Clerk and query restoration settle.
 * @example
 * <Dashboard />
 */
export const Dashboard = function Dashboard() {
  const isRestoring = useIsRestoring()
  const isClerkQueryReady = useClerkQueryReady()
  const isMounted = useMounted()
  const [isYearReviewOpen, setIsYearReviewOpen] = useState(false)

  const { data: categoryData } = useQuery({
    ...orpc.category.list.queryOptions({}),
    enabled: isClerkQueryReady,
  })

  const activity = useHeatmapData()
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
    canReopenYearInReview(activity.dataByDate, getLocalTodayIsoDate())

  return (
    <Grid className="min-w-0 grid-cols-1 content-start gap-6">
      <Suspense
        fallback={
          <Card aria-busy>
            <CardHeader>
              <h2 className="type-h3">Activity</h2>
              <CardDescription role="status">Loading activity…</CardDescription>
            </CardHeader>
          </Card>
        }
      >
        <ContributionGraph
          activity={activity}
          headerAction={
            showsYearReviewButton ? (
              <Button
                type="button"
                variant="outline"
                className="pointer-coarse:min-h-11"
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
            dataByDate={activity.dataByDate}
          />
        ) : null}
        {activity.throughDate ? (
          <RecentActivityCard
            dataByDate={activity.dataByDate}
            throughDate={activity.throughDate}
            isRefreshUnavailable={activityRefreshUnavailable}
          />
        ) : null}
        <SundayDigestCard
          dataByDate={activity.dataByDate}
          hidden={activityRefreshUnavailable}
        />
      </Suspense>

      <CompletedTodos
        categories={categoryData?.categories}
        hasActivityData={activity.hasData}
      />
    </Grid>
  )
}
