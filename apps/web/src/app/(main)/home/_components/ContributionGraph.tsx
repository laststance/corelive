'use client'

import HeatMap, { type HeatMapValue } from '@uiw/react-heat-map'
import { differenceInCalendarDays } from 'date-fns'
import { useSearchParams } from 'next/navigation'
import type * as React from 'react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '@/components/ui/card'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import type { HeatmapDay, useHeatmapData } from '@/hooks/useHeatmapData'
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import { buildDateSyncUrl } from '@/lib/buildDateSyncUrl'
import { calcMonthlyMaxDates } from '@/lib/calcMonthlyMaxDates'
import { HEATMAP_TOP_PAD_PX } from '@/lib/constants/heatmap'
import { MAC_DOWNLOAD_URL } from '@/lib/constants/macDownload'
import {
  HEATMAP_CATHEDRAL_MIN,
  HEATMAP_FULL_DAY_MIN,
  HEATMAP_GOOD_DAY_MIN,
  HEATMAP_LEVEL_TOKENS,
  getHeatmapIntensityFromCount,
} from '@/lib/heatmap-intensity'
import { shiftIsoDate } from '@/lib/shiftIsoDate'
import { DayDetailInputSchema } from '@/server/schemas/completed'

import { DayDetailDialog } from './DayDetailDialog'

/** Milliseconds in a single day. */

/** Number of days displayed in a week column. */
const DAYS_IN_WEEK = 7

/** Reserved width for week-day labels inside the SVG. */
const HEATMAP_LEFT_PAD = 28

/** Minimum cell size — DESIGN.md heatmap cell-sizing lock (Heatmap Cathedral D6). */
const HEATMAP_MIN_RECT_SIZE = 12

/** Maximum cell size — DESIGN.md heatmap cell-sizing lock (Heatmap Cathedral D6). */
const HEATMAP_MAX_RECT_SIZE = 32

/** Gap between heatmap cells. */
const HEATMAP_SPACE = 2

/** Radius of the month-peak ring as a share of the cell, so it scales with the card width. */
const MONTH_PEAK_RADIUS_RATIO = 0.22

/** Stroke of the month-peak ring in the cells and in the legend. */
const MONTH_PEAK_STROKE_PX = 1.5

/**
 * @uiw/react-heat-map upper-bound sentinel: a key larger than any realistic
 * daily count, so every count ≥ HEATMAP_CATHEDRAL_MIN lands in the top (L4)
 * bucket. Defined here, not in heatmap-intensity.ts, because it encodes the
 * library's panelColors format rather than a domain threshold.
 */
const HEATMAP_PANEL_OVERFLOW = 1000

/**
 * Heatmap cell gradient in @uiw/react-heat-map `existColor` form: keys are
 * threshold *upper bounds* — the library returns the value of the smallest key
 * strictly greater than the day's count, so count 1–3 → L1, 4–9 → L2, 10–19 →
 * L3, 20+ → L4 (matching getHeatmapIntensityFromCount and DESIGN.md's bands).
 * Built from the shared thresholds + tokens in heatmap-intensity.ts so cells,
 * the dialog band, and these buckets share one source of truth. The tokens
 * resolve to the same colors as the former `--heatmap-level-N` aliases (which
 * were `var(--hm-N)` underneath), so this is a pure refactor — zero visual change.
 */
const PANEL_COLORS: Record<number, string> = {
  0: HEATMAP_LEVEL_TOKENS[0],
  [HEATMAP_GOOD_DAY_MIN]: HEATMAP_LEVEL_TOKENS[1],
  [HEATMAP_FULL_DAY_MIN]: HEATMAP_LEVEL_TOKENS[2],
  [HEATMAP_CATHEDRAL_MIN]: HEATMAP_LEVEL_TOKENS[3],
  [HEATMAP_PANEL_OVERFLOW]: HEATMAP_LEVEL_TOKENS[4],
}

/** Legend color squares, one per intensity band, matching the cell gradient. */
const LEGEND_COLORS = [...HEATMAP_LEVEL_TOKENS]

/** Week day labels for the heatmap Y-axis. */
const WEEK_LABELS = ['', 'Mon', '', 'Wed', '', 'Fri', '']

type HeatmapRectProps = React.SVGProps<SVGRectElement>

type HeatmapRectValue = HeatMapValue & {
  column: number
  row: number
  index: number
}

/**
 * Formats a YYYY/MM/DD or YYYY-MM-DD date string to a human-readable format.
 * @param dateStr - Date string
 * @returns Formatted date like "March 24, 2026"
 * @example
 * formatDate("2026/03/24") // => "March 24, 2026"
 */
function formatDate(dateStr: string): string {
  const normalized = dateStr.replace(/\//g, '-')
  const date = new Date(normalized + 'T00:00:00')
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

/**
 * Tooltip content showing category breakdown for a specific day.
 */
const CategoryBreakdown = function CategoryBreakdown({
  day,
}: {
  day: HeatmapDay
}) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium">{formatDate(day.date)}</p>
      <p className="border-primary-foreground/20 text-primary-foreground/80 border-t pt-1 text-xs">
        {day.count} thing{day.count !== 1 ? 's' : ''} done — good day
      </p>
    </div>
  )
}

/**
 * Shows a full year of kept work with the active theme heatmap tokens.
 * Hover affirms completed work and names empty days as rest.
 *
 * @example
 * <ContributionGraph activity={heatmap} />
 */
export const ContributionGraph = function ContributionGraph({
  activity,
}: {
  activity: ReturnType<typeof useHeatmapData>
}) {
  const {
    heatmapValues,
    dataByDate,
    total,
    hasData,
    throughDate,
    isCurrentDay,
    isLoading,
    isError,
    isPaused,
    isFetching,
    refetch,
  } = activity
  const activityHeadingRef = useRef<HTMLHeadingElement>(null)
  const today = useLocalDayKey()
  const showHeatmap = throughDate !== undefined && total > 0
  const showSnapshotNotice = hasData && !isCurrentDay && !isError && !isPaused
  const containerRef = useRef<HTMLDivElement>(null)
  const containerWidth = useObservedElementWidth(containerRef, showHeatmap)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  // `?date=YYYY-MM-DD` deep-link (INBOUND): validated via the same Zod schema
  // the server uses for `getDayDetail`, so invalid input is rejected with the
  // identical contract. The dep `[dateParam]` keeps the effect a one-shot per
  // URL change. The OUTBOUND mirror below now writes day-nav / open / close back
  // to `?date=`, which feeds a fresh `dateParam` here — but setSelectedDate to
  // the same value bails, so the two effects settle in one extra render, no loop.
  const searchParams = useSearchParams()
  const dateParam = searchParams.get('date')

  useCycleEffect(() => {
    // Closing the dialog when `?date=` is removed or invalidated keeps URL
    // and dialog state coupled. Without this, navigating from `?date=valid`
    // → `?date=` (or `?date=garbage`) would leave a stale dialog open even
    // though the deep-link contract says invalid input keeps the dialog
    // closed (CodeRabbit review on PR #38).
    if (!dateParam) {
      setSelectedDate(null)
      return
    }
    const parsed = DayDetailInputSchema.safeParse({ date: dateParam })
    if (parsed.success) {
      setSelectedDate(parsed.data.date)
    } else {
      setSelectedDate(null)
      // Sonner `id` dedupes the toast across React reconciliation passes so
      // SSR→hydrate or Suspense fallback→resolution cycles can't stack two
      // identical "invalid date" toasts for the same URL value.
      toast.error('Invalid date in URL — showing your activity instead.', {
        id: `invalid-date-${dateParam}`,
      })
    }
  }, [dateParam])

  // OUTBOUND `?date=` sync: mirror the open day (cell click / ← → nav / close)
  // into the address bar so it stays shareable and back-button-navigable.
  // `history.replaceState` (Next 16 keeps `useSearchParams` in sync) updates the
  // URL WITHOUT an RSC refetch — the "thrash" the old one-way design feared.
  // `useUpdateEffect` SKIPS mount so this can't clobber an inbound deep-link
  // before the effect above reads it; the `!==` guard makes the redundant write
  // (e.g. right after that inbound read set the same value) a no-op.
  useUpdateEffect(() => {
    const nextUrl = buildDateSyncUrl(
      window.location.search,
      window.location.pathname,
      selectedDate,
    )
    if (nextUrl !== window.location.pathname + window.location.search) {
      window.history.replaceState(null, '', nextUrl + window.location.hash)
    }
  }, [selectedDate])

  const endDate = new Date(`${throughDate ?? today}T00:00:00`)
  const startDate = getAlignedHeatmapStartDate(endDate)

  const weekCount = getHeatmapWeekCount(startDate, endDate)

  const heatmapLayout = calculateHeatmapLayout(containerWidth, weekCount)

  // Set of YYYY-MM-DD strings for each month's peak day. The ring overlay below
  // reads `monthlyMaxDates.has(dateKey)` on every rect render, so memoizing
  // the Set keeps that O(1) lookup stable across re-renders triggered by
  // hover/tooltip state.
  const monthlyMaxDates = calcMonthlyMaxDates(dataByDate)

  // Functional setState lets us avoid depending on `selectedDate`, so the
  // callback identity stays stable across renders. PR2 will reuse this exact
  // handler for j/k keyboard navigation — keeping it stable matters because
  // `useKeyboardNav` will attach it to a window event listener.
  const handleNavigate = (dayOffset: -1 | 1): void => {
    setSelectedDate((currentDate) =>
      currentDate ? shiftIsoDate(currentDate, dayOffset) : currentDate,
    )
  }
  const heatmapStyle = {
    color: 'var(--muted-foreground)',
    fontSize: '12px',
  }

  const renderHeatmapRect = (
    props: HeatmapRectProps,
    data: HeatmapRectValue,
  ) => {
    const dateKey = toIsoDateKey(data.date)
    const dayData = dataByDate.get(dateKey)
    function handleSelect(): void {
      if (dateKey) setSelectedDate(dateKey)
    }
    const isMonthlyPeak = monthlyMaxDates.has(dateKey)

    if (!dayData || dayData.count === 0) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <rect
              {...props}
              onClick={handleSelect}
              style={{ ...props.style, cursor: 'pointer' }}
            />
          </TooltipTrigger>
          <TooltipContent>rest day</TooltipContent>
        </Tooltip>
      )
    }

    // The peak mark is decorative; the rect keeps click and tooltip behavior.
    const monthlyPeakMark = isMonthlyPeak ? (
      <circle
        cx={Number(props.x) + Number(props.width) / 2}
        cy={Number(props.y) + Number(props.height) / 2}
        r={heatmapLayout.rectSize * MONTH_PEAK_RADIUS_RATIO}
        fill="none"
        // The hottest cell is the only one dark (light themes) or bright (dark themes) enough to need the page color.
        stroke={
          getHeatmapIntensityFromCount(dayData.count) === 4
            ? 'var(--background)'
            : 'var(--foreground)'
        }
        strokeWidth={MONTH_PEAK_STROKE_PX}
        aria-hidden
        style={{ pointerEvents: 'none' }}
      />
    ) : null

    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <g>
            <rect
              {...props}
              onClick={handleSelect}
              style={{ ...props.style, cursor: 'pointer' }}
            />

            {monthlyPeakMark}
          </g>
        </TooltipTrigger>
        <TooltipContent>
          <CategoryBreakdown day={dayData} />
        </TooltipContent>
      </Tooltip>
    )
  }

  const handleDayDetailOpenChange = (open: boolean): void => {
    if (!open) setSelectedDate(null)
  }

  return (
    <>
      <Card aria-busy={isLoading}>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 ref={activityHeadingRef} tabIndex={-1} className="type-h3">
              Activity
            </h2>
            {hasData && (total > 0 || !isCurrentDay || isError || isPaused) ? (
              <Badge variant="secondary">{total} completed</Badge>
            ) : null}
          </div>
          <CardDescription className="type-small">
            Completions in the last 365 days
          </CardDescription>
        </CardHeader>
        {isLoading ? (
          <CardContent role="status" className="text-sm text-muted-foreground">
            Loading activity…
          </CardContent>
        ) : null}
        {isPaused ? (
          <CardContent role="status" className="text-sm text-muted-foreground">
            {hasData
              ? 'Activity refresh paused. Showing the last loaded data.'
              : 'Activity will load when you’re back online.'}
          </CardContent>
        ) : null}
        {isError && !isPaused ? (
          <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p role="status" className="text-sm text-muted-foreground">
              {hasData
                ? 'Activity could not refresh.'
                : 'Activity could not load.'}
              {hasData ? ' Showing the last loaded data.' : null}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              {isFetching ? 'Retrying…' : 'Retry activity'}
            </Button>
          </CardContent>
        ) : null}
        {showSnapshotNotice ? (
          <CardContent role="status" className="text-sm text-muted-foreground">
            Activity is showing the last loaded data.
          </CardContent>
        ) : null}
        {hasData && isCurrentDay && !isError && !isPaused && total === 0 ? (
          <CardContent className="flex flex-wrap items-center justify-between gap-4 border-t pt-5">
            <div className="space-y-1">
              <p className="text-sm font-medium">
                No completions in the last year
              </p>
              <p className="text-sm text-muted-foreground">
                Check off a line in the CoreLive desktop app to see it here.
              </p>
            </div>
            <a
              className="rounded-sm text-sm font-medium underline underline-offset-4 hover:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
              href={MAC_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              Get Mac app
              <span className="sr-only"> (opens GitHub in a new tab)</span>
            </a>
          </CardContent>
        ) : null}
        {showHeatmap ? (
          <CardContent>
            {/* Start at the newest days when a year's cells exceed the viewport. */}
            <div ref={containerRef} dir="rtl" className="overflow-x-auto pb-1">
              <div dir="ltr" className="w-max min-w-full">
                <TooltipProvider delayDuration={100}>
                  <HeatMap
                    // The library centers weekday labels in a 28px gutter; this clears the first column.
                    className="[&_.w-heatmap-week]:-translate-x-[3px]"
                    value={heatmapValues}
                    startDate={startDate}
                    endDate={endDate}
                    weekLabels={WEEK_LABELS}
                    panelColors={PANEL_COLORS}
                    legendCellSize={0}
                    rectSize={heatmapLayout.rectSize}
                    space={HEATMAP_SPACE}
                    height={heatmapLayout.height}
                    width={heatmapLayout.width}
                    style={heatmapStyle}
                    rectRender={renderHeatmapRect}
                  />
                </TooltipProvider>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <svg aria-hidden viewBox="0 0 10 10" className="size-2.5">
                  <circle
                    cx={5}
                    cy={5}
                    r={4}
                    fill="none"
                    stroke="var(--foreground)"
                    strokeWidth={MONTH_PEAK_STROKE_PX}
                  />
                </svg>
                Best day of the month
              </span>
              <span className="flex items-center gap-1">
                <span className="mr-1">Less</span>
                {LEGEND_COLORS.map((color) => (
                  <span
                    key={color}
                    // Square like the cells it explains.
                    className="inline-block size-2.5 rounded-[2px]"
                    style={{ backgroundColor: color }}
                  />
                ))}
                <span className="ml-1">More</span>
              </span>
            </div>
          </CardContent>
        ) : null}
      </Card>
      <DayDetailDialog
        date={selectedDate}
        fallbackFocusRef={activityHeadingRef}
        onOpenChange={handleDayDetailOpenChange}
        onNavigate={handleNavigate}
      />
    </>
  )
}

/**
 * Observes an element and returns its current content width.
 * @param elementRef - Reference to the container element
 * @param enabled - Starts measurement after the element can be rendered.
 * @returns
 * - The measured width in pixels after mount
 * - `null` before the first measurement completes
 * @example
 * const containerRef = useRef<HTMLDivElement>(null)
 * const width = useObservedElementWidth(containerRef)
 */
function useObservedElementWidth<T extends HTMLElement>(
  elementRef: React.RefObject<T | null>,
  enabled: boolean,
): number | null {
  const [elementWidth, setElementWidth] = useState<number | null>(null)

  useCycleEffect(() => {
    if (!enabled) {
      return
    }

    const element = elementRef.current

    if (!element) {
      return
    }

    const updateWidth = (nextWidth: number): void => {
      setElementWidth(Math.floor(nextWidth))
    }

    updateWidth(element.clientWidth)

    if (typeof ResizeObserver === 'undefined') {
      const handleResize = (): void => updateWidth(element.clientWidth)
      window.addEventListener('resize', handleResize)
      return (): void => window.removeEventListener('resize', handleResize)
    }

    const resizeObserver = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect.width ?? element.clientWidth
      updateWidth(nextWidth)
    })

    resizeObserver.observe(element)

    return (): void => resizeObserver.disconnect()
  }, [enabled, elementRef])

  return elementWidth
}

type HeatmapLayout = {
  height: number
  rectSize: number
  width: number
}

/**
 * Calculates the SVG dimensions whenever ContributionGraph resizes so every day remains visible.
 * @param containerWidth - Measured width of the card content area
 * @param weekCount - Number of week columns that must be rendered
 * @returns
 * - `height`: SVG height containing month labels and all seven weekday rows
 * - `rectSize`: Cell size that best uses the current width
 * - `width`: SVG width, allowing horizontal scroll only when the card is too narrow
 * @example
 * calculateHeatmapLayout(1180, 53) // => { height: 167, rectSize: 19, width: 1141 }
 * calculateHeatmapLayout(578, 53) // => { height: 118, rectSize: 12, width: 770 }
 */
export function calculateHeatmapLayout(
  containerWidth: number | null,
  weekCount: number,
): HeatmapLayout {
  const minimumWidth =
    HEATMAP_LEFT_PAD + weekCount * (HEATMAP_MIN_RECT_SIZE + HEATMAP_SPACE)

  // Narrow or unmeasured cards hold the minimum; wider cards enlarge every cell evenly.
  const rectSize =
    !containerWidth || containerWidth <= minimumWidth
      ? HEATMAP_MIN_RECT_SIZE
      : clampNumber(
          Math.floor((containerWidth - HEATMAP_LEFT_PAD) / weekCount) -
            HEATMAP_SPACE,
          HEATMAP_MIN_RECT_SIZE,
          HEATMAP_MAX_RECT_SIZE,
        )
  const width = HEATMAP_LEFT_PAD + weekCount * (rectSize + HEATMAP_SPACE)
  const height = HEATMAP_TOP_PAD_PX + DAYS_IN_WEEK * (rectSize + HEATMAP_SPACE)

  return {
    height,
    rectSize,
    width,
  }
}

/**
 * Returns the Sunday-aligned starting point for the trailing one-year heatmap.
 * @param endDate - Last visible date in the heatmap
 * @returns
 * - A normalized date exactly one year back
 * - Shifted to the previous Sunday so week columns stay aligned
 * @example
 * getAlignedHeatmapStartDate(new Date('2026-04-08T00:00:00')) // => Sunday-aligned date near 2025-04-08
 */
function getAlignedHeatmapStartDate(endDate: Date): Date {
  const startDate = new Date(endDate)
  startDate.setFullYear(startDate.getFullYear() - 1)
  const dayOfWeek = startDate.getDay()

  if (dayOfWeek === 0) {
    return startDate
  }

  startDate.setDate(startDate.getDate() - dayOfWeek)
  return startDate
}

/**
 * Counts how many week columns are needed between two dates, inclusive.
 * @param startDate - First visible date in the heatmap
 * @param endDate - Last visible date in the heatmap
 * @returns
 * - Number of week columns required to render the full date range
 * @example
 * getHeatmapWeekCount(new Date('2025-04-06T00:00:00'), new Date('2026-04-08T00:00:00')) // => 53
 */
export function getHeatmapWeekCount(startDate: Date, endDate: Date): number {
  const totalDayCount = differenceInCalendarDays(endDate, startDate) + 1

  return Math.ceil(totalDayCount / DAYS_IN_WEEK)
}

/**
 * Restricts a numeric value to an inclusive range.
 * @param value - Value to clamp
 * @param min - Smallest allowed value
 * @param max - Largest allowed value
 * @returns
 * - `min` when the value is too small
 * - `max` when the value is too large
 * - The original value when it already fits the range
 * @example
 * clampNumber(4, 8, 28) // => 8
 * clampNumber(18, 8, 28) // => 18
 */
function clampNumber(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * Converts a heatmap rect's raw `data.date` (the library emits `YYYY/M/D` with
 * no zero-padding) into the canonical `YYYY-MM-DD` form used by the server
 * aggregation (`updatedAt.toISOString().split('T')[0]`) and by `dataByDate`.
 *
 * Without this, the click handler passed `2026-5-10` to `getDayDetail`, which
 * never matches the server's `2026-05-10` bucket — so the dialog returned
 * count=0 ("rest day") for cells the heatmap painted as L1+. Also unblocks
 * `formatDate`, which falls back to "INVALID DATE" when given non-padded ISO.
 *
 * @param rawDate - The `data.date` value from @uiw/react-heat-map (`YYYY/M/D`)
 * @returns A zero-padded `YYYY-MM-DD` string, or empty string when unparseable
 * @example
 * toIsoDateKey("2026/5/10")  // => "2026-05-10"
 * toIsoDateKey("2026/12/3")  // => "2026-12-03"
 * toIsoDateKey(undefined)    // => ""
 */
function toIsoDateKey(rawDate: string | undefined): string {
  if (!rawDate) return ''
  const parts = rawDate.split('/')
  if (parts.length !== 3) return ''
  const [year, month, day] = parts
  if (!year || !month || !day) return ''
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
}
