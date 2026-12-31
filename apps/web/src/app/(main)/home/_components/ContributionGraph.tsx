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
import { HOME_HEATMAP_DAYS } from '@/lib/constants/home'
import { MAC_DOWNLOAD_URL } from '@/lib/constants/macDownload'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import {
  HEATMAP_CATHEDRAL_MIN,
  HEATMAP_FULL_DAY_MIN,
  HEATMAP_GOOD_DAY_MIN,
  HEATMAP_LEVEL_TOKENS,
  getHeatmapIntensityFromCount,
} from '@/lib/heatmap-intensity'
import { shiftIsoDate } from '@/lib/shiftIsoDate'
import { cn } from '@/lib/utils'
import { DayDetailInputSchema } from '@/server/schemas/completed'

import { DayDetailDialog } from './DayDetailDialog'
import { getDayState } from './getDayState'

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
 * strictly greater than the day's count, so count 1 → L1, 2–3 → L2, 4–6 →
 * L3, 7+ → L4 (matching getHeatmapIntensityFromCount and DESIGN.md's bands).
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

/** Days each arrow key moves: rows are weekdays, columns are weeks. */
const ARROW_KEY_DAYS: Readonly<Record<string, number>> = {
  ArrowUp: -1,
  ArrowDown: 1,
  ArrowLeft: -DAYS_IN_WEEK,
  ArrowRight: DAYS_IN_WEEK,
}

/**
 * Says how many tasks a day holds, for the tooltip and for screen readers.
 * @example describeDayCount(1) // => '1 thing done'
 */
function describeDayCount(count: number): string {
  return `${count} thing${count === 1 ? '' : 's'} done`
}

/**
 * Finds the day the keyboard should move to inside the visible year.
 * {@link ContributionGraph} calls it for arrow keys, Home and End.
 * @param key - The pressed `KeyboardEvent.key`.
 * @param day - The focused day.
 * @param firstDay - Oldest day in the grid.
 * @param lastDay - Newest day in the grid.
 * @returns The next day, the same day at an edge, or null when the key does not move focus.
 * @example getNextHeatmapDay('ArrowLeft', '2026-12-30', '2025-12-28', '2026-12-30') // => '2026-12-23'
 */
export function getNextHeatmapDay(
  key: string,
  day: string,
  firstDay: string,
  lastDay: string,
): string | null {
  if (key === 'Home') return firstDay
  if (key === 'End') return lastDay
  const dayOffset = ARROW_KEY_DAYS[key]
  if (dayOffset === undefined) return null
  const nextDay = shiftIsoDate(day, dayOffset)
  // Stay put at the edges, so Left and Right never change the weekday row.
  return nextDay < firstDay || nextDay > lastDay ? day : nextDay
}

/**
 * Tooltip content naming one day and how full it was.
 */
const CategoryBreakdown = function CategoryBreakdown({
  day,
}: {
  day: HeatmapDay
}) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium">{formatCalendarDay(day.date)}</p>
      <p className="border-primary-foreground/20 text-primary-foreground/80 border-t pt-1 text-xs">
        {describeDayCount(day.count)} — {getDayState(day.count).name}
      </p>
    </div>
  )
}

/**
 * Shows a full year of kept work with the active theme heatmap tokens.
 * Hover affirms completed work and names empty days as rest. The grid is one Tab stop: arrow keys
 * move by day and week, and Enter opens the day.
 *
 * @param activity - The shared annual heatmap query.
 * @param headerAction - Optional control beside the title, such as the December "Year in review" button.
 * @example
 * <ContributionGraph activity={heatmap} headerAction={<Button>Year in review</Button>} />
 */
export const ContributionGraph = function ContributionGraph({
  activity,
  headerAction,
}: {
  activity: ReturnType<typeof useHeatmapData>
  headerAction?: React.ReactNode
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
  const [focusedDay, setFocusedDay] = useState<string | null>(null)
  // The narrow grid opens at the newest days, so older ones start hidden on the left.
  const [isAtOldestDay, setIsAtOldestDay] = useState(false)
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

  const lastDay = throughDate ?? today
  // The server counts these days, the last one included.
  const firstDay = shiftIsoDate(lastDay, 1 - HOME_HEATMAP_DAYS)
  // Noon exists on every day. A midnight can be missing when the clocks change, and the library
  // would then place every later day an hour late and drop the last one.
  const endDate = new Date(`${lastDay}T12:00:00`)
  const startDate = getWeekStart(firstDay)

  const weekCount = getHeatmapWeekCount(startDate, endDate)

  const heatmapLayout = calculateHeatmapLayout(containerWidth, weekCount)
  const hidesOlderDays =
    containerWidth !== null &&
    heatmapLayout.width > containerWidth &&
    !isAtOldestDay

  // A focused day can leave the grid when the year rolls forward at midnight.
  const tabStopDay =
    focusedDay !== null && focusedDay >= firstDay && focusedDay <= lastDay
      ? focusedDay
      : lastDay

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

  const handleGridKeyDown = (
    event: React.KeyboardEvent<HTMLDivElement>,
  ): void => {
    const day = getHeatmapDayFromEvent(event)
    // Leave browser and system shortcuts alone.
    if (!day || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setSelectedDate(day)
      return
    }
    const nextDay = getNextHeatmapDay(event.key, day, firstDay, lastDay)
    if (nextDay === null) return
    event.preventDefault()
    const cell = event.currentTarget.querySelector<SVGRectElement>(
      `[data-day="${nextDay}"]`,
    )
    cell?.focus({ preventScroll: true })
    cell?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  const handleGridScroll = (event: React.UIEvent<HTMLDivElement>): void => {
    const { scrollLeft, scrollWidth, clientWidth } = event.currentTarget
    // The container is right-to-left, so scrollLeft runs from 0 down to a negative number.
    setIsAtOldestDay(scrollWidth - clientWidth + scrollLeft <= 1)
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
    // Nobody asked the server about the days that only fill the first week. Without an element the library draws a cell.
    if (dateKey < firstDay) return <g />
    const dayData = dataByDate.get(dateKey)
    function handleSelect(): void {
      if (dateKey) setSelectedDate(dateKey)
    }
    const isMonthlyPeak = monthlyMaxDates.has(dateKey)
    // One Tab stop for the whole grid; arrow keys move it (handleGridKeyDown).
    const cellProps: HeatmapRectProps & { 'data-day': string } = {
      ...props,
      'data-day': dateKey,
      role: 'button',
      tabIndex: dateKey === tabStopDay ? 0 : -1,
      'aria-label': `${formatCalendarDay(dateKey)}, ${dayData?.count ? describeDayCount(dayData.count) : 'rest day'}`,
      className:
        'cursor-pointer outline-none focus-visible:stroke-foreground focus-visible:[stroke-width:2px]',
      onClick: handleSelect,
      onFocus: () => setFocusedDay(dateKey),
    }

    if (!dayData || dayData.count === 0) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <rect {...cellProps} />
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
            <rect {...cellProps} />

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
        <CardHeader className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2 ref={activityHeadingRef} tabIndex={-1} className="type-h3">
                Activity
              </h2>
              {hasData &&
              (total > 0 || !isCurrentDay || isError || isPaused) ? (
                <Badge variant="secondary">{total} completed</Badge>
              ) : null}
            </div>
            <CardDescription className="type-small">
              Completions in the last 365 days
            </CardDescription>
          </div>
          {headerAction}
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
              Get CoreLive for Mac
              <span className="sr-only"> (opens GitHub in a new tab)</span>
            </a>
          </CardContent>
        ) : null}
        {showHeatmap ? (
          <CardContent>
            {/* Start at the newest days when a year's cells exceed the viewport. */}
            <div
              ref={containerRef}
              dir="rtl"
              role="group"
              aria-label="Activity by day. Use the arrow keys to move between days."
              onKeyDown={handleGridKeyDown}
              onScroll={handleGridScroll}
              className={cn(
                'overflow-x-auto pb-1',
                // Shows that older days continue past the cut edge on a narrow screen.
                hidesOlderDays &&
                  '[mask-image:linear-gradient(to_right,transparent,black_2rem)]',
              )}
            >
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
                    space={heatmapLayout.space}
                    height={heatmapLayout.height}
                    width={heatmapLayout.width}
                    style={heatmapStyle}
                    rectRender={renderHeatmapRect}
                  />
                </TooltipProvider>
              </div>
            </div>
            {/* As wide as the grid, so both end at the same edge. */}
            <div
              className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground"
              style={{ maxWidth: heatmapLayout.width - heatmapLayout.space }}
            >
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
  space: number
  width: number
}

/**
 * Calculates the SVG dimensions whenever ContributionGraph resizes so every day remains visible.
 * @param containerWidth - Measured width of the card content area
 * @param weekCount - Number of week columns that must be rendered
 * @returns
 * - `height`: SVG height containing month labels and all seven weekday rows
 * - `rectSize`: Cell size that best uses the current width
 * - `space`: Gap between cells; it takes the width that whole-pixel cells leave over
 * - `width`: SVG width, allowing horizontal scroll only when the card is too narrow
 * @example
 * calculateHeatmapLayout(1180, 53) // => { height: 173, rectSize: 19, space: 2.73, width: 1180 }
 * calculateHeatmapLayout(578, 53) // => { height: 118, rectSize: 12, space: 2, width: 770 }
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
  // Not measured, too narrow, or already at the largest cell: keep the fixed gap.
  if (
    !containerWidth ||
    containerWidth <= minimumWidth ||
    rectSize === HEATMAP_MAX_RECT_SIZE
  ) {
    return {
      height: HEATMAP_TOP_PAD_PX + DAYS_IN_WEEK * (rectSize + HEATMAP_SPACE),
      rectSize,
      space: HEATMAP_SPACE,
      width: HEATMAP_LEFT_PAD + weekCount * (rectSize + HEATMAP_SPACE),
    }
  }

  const width = Math.floor(containerWidth)
  // Rounded down: the library divides the width by cell plus gap, and a gap that is
  // a hair too wide would cost the newest week its column.
  const space =
    Math.floor(((width - HEATMAP_LEFT_PAD) / weekCount - rectSize) * 100) / 100

  return {
    height: Math.ceil(HEATMAP_TOP_PAD_PX + DAYS_IN_WEEK * (rectSize + space)),
    rectSize,
    space,
    width,
  }
}

/**
 * Finds the Sunday that starts the first week column of the heatmap.
 * @param firstDay - Oldest day in the grid.
 * @returns That day's Sunday, at local noon like the end of the grid.
 * @example getWeekStart('2025-12-31') // => Sunday, December 28, 2025
 */
function getWeekStart(firstDay: string): Date {
  const sunday = new Date(`${firstDay}T12:00:00`)
  sunday.setDate(sunday.getDate() - sunday.getDay())
  return sunday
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
 * Reads which day a keyboard event came from; the grid handles keys for all of its cells.
 * @returns The cell's YYYY-MM-DD key, or null when the event did not start on a cell.
 * @example getHeatmapDayFromEvent(event) // => '2026-12-30'
 */
function getHeatmapDayFromEvent(event: React.KeyboardEvent): string | null {
  return event.target instanceof SVGElement
    ? (event.target.dataset.day ?? null)
    : null
}

/**
 * Converts a heatmap rect's raw `data.date` (the library emits `YYYY/M/D` with
 * no zero-padding) into the canonical `YYYY-MM-DD` form used by the server
 * aggregation (`updatedAt.toISOString().split('T')[0]`) and by `dataByDate`.
 *
 * Without this, the click handler passed `2026-5-10` to `getDayDetail`, which
 * never matches the server's `2026-05-10` bucket — so the dialog returned
 * count=0 ("rest day") for cells the heatmap painted as L1+. It also gives
 * `formatCalendarDay` the zero-padded key it needs.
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
