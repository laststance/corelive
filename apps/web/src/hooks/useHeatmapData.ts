'use client'

import type { HeatmapCategory } from '@corelive/live-editor/activity-card'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import { HOME_HEATMAP_DAYS } from '@/lib/constants/home'
import { orpc } from '@/lib/orpc/client-query'

/**
 * Category breakdown for a single day in the heatmap.
 * @example
 * { id: 1, name: "Work", color: "blue", count: 3 }
 */
export type { HeatmapCategory } from '@corelive/live-editor/activity-card'

/**
 * Single day entry in the heatmap data.
 * @example
 * { date: "2026-03-24", count: 5, categories: [{ id: 1, name: "Work", color: "blue", count: 3 }] }
 */
export type HeatmapDay = {
  date: string
  count: number
  categories: HeatmapCategory[]
}

/**
 * Provides the dashboard with one annual snapshot, its calendar-day index,
 * and the state needed to distinguish loading, stale data and first-load failure.
 *
 * {@link Dashboard} reads the 365 days up to today, and an earlier year on demand; the year review
 * reads the calendar year that has just ended.
 * @param window.through - Last local day; without it the window ends today and moves on at midnight.
 * @param window.days - Length of an earlier window.
 * @param window.isEnabled - False keeps an optional window from being asked for.
 * @returns
 * - dataByDate: Map keyed by YYYY-MM-DD for tooltip lookup
 * - total: Finished lines in the window
 * - throughDate: Last day the answer covers; isCurrentDay tells whether it is the asked one
 * - lastReceivedAt, firstDay: When the newest line arrived, and the day of the oldest one
 * - Query status and refetch for the activity area
 * @example
 * const { dataByDate, total } = useHeatmapData()
 * // dataByDate.get("2026-03-24") => { date: "2026-03-24", count: 5, categories: [...] }
 * const lastYear = useHeatmapData({ through: '2026-12-31', isEnabled: isOpen })
 */
export function useHeatmapData({
  through,
  days = HOME_HEATMAP_DAYS,
  isEnabled = true,
}: { through?: string; days?: number; isEnabled?: boolean } = {}) {
  const isClerkQueryReady = useClerkQueryReady()
  const today = useLocalDayKey()
  // Report the browser's IANA zone so the server buckets completions by the
  // user's LOCAL calendar day (L3) — keeping heatmap data aligned with the
  // locally-rendered grid. Stable per session, so the query key stays stable;
  // an absent/garbage zone makes the server fall back to UTC bucketing.
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const { data, isLoading, isError, isPaused, isFetching, refetch } = useQuery({
    // Without `through` the input stays the one that the server has already answered for the first paint.
    ...orpc.completed.heatmap.queryOptions({
      input: { days, timezone, ...(through ? { through } : {}) },
    }),
    enabled: isClerkQueryReady && isEnabled,
  })

  // Keep the calendar-day index stable for the year-in-review effect.
  const dataByDate = useMemo(
    () => new Map<string, HeatmapDay>(data?.data.map((d) => [d.date, d]) ?? []),
    [data],
  )

  return {
    dataByDate,
    total: data?.total ?? 0,
    hasData: data !== undefined,
    throughDate: data?.throughDate,
    lastReceivedAt: data?.lastReceivedAt ?? null,
    firstDay: data?.firstDay ?? null,
    // Compare coverage, not arrival time, since a response may cross midnight.
    isCurrentDay: data?.throughDate === (through ?? today),
    isLoading,
    isError,
    isPaused,
    isFetching,
    refetch,
  }
}
