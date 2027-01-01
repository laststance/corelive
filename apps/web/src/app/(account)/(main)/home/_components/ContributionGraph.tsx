'use client'

import { differenceInCalendarDays } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import type * as React from 'react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { DAY_LEVELS } from '@/app/(account)/(main)/_components/PageHelp'
import { MacDownloadLink } from '@/components/MacDownloadLink'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import type { HeatmapDay, useHeatmapData } from '@/hooks/useHeatmapData'
import { useIsCoarsePointer } from '@/hooks/useIsCoarsePointer'
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import {
  HEATMAP_LEFT_PAD_PX,
  HEATMAP_TOP_PAD_PX,
} from '@/lib/constants/heatmap'
import { HOME_HEATMAP_DAYS } from '@/lib/constants/home'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { HEATMAP_LEVEL_TOKENS } from '@/lib/heatmap-intensity'
import { isFocusFree } from '@/lib/isFocusFree'
import { shiftIsoDate } from '@/lib/shiftIsoDate'
import { cn } from '@/lib/utils'
import { DayDetailInputSchema } from '@/server/schemas/completed'

import { ActivityRangeSwitch } from './ActivityRangeSwitch'
import { ActivityTitle } from './ActivityTitle'
import type { CompletedFilterCategory } from './CompletedTodosFilters'
import { DayDetailDialog } from './DayDetailDialog'
import { describeDayCount } from './describeDayCount'
import {
  findMonthPeaks,
  HeatmapGrid,
  MONTH_PEAK_STROKE_PX,
} from './HeatmapGrid'
import { HomeSection, HomeSectionHeader } from './HomeSection'
import { closeDay, openDay, showWholeDay } from './openDay'
import { narrowDays, readShownCategory } from './shownCategory'

/** Number of days displayed in a week column. */
const DAYS_IN_WEEK = 7

/** Minimum cell size, see "The Heatmap Cathedral Rule" in DESIGN.md. */
const HEATMAP_MIN_RECT_SIZE = 12

/**
 * Smallest cell on a touch screen. A phone shows the whole year in three bands with it. A finger that hits
 * the day beside the one it means goes there with one press in the day dialog, and the list of days below
 * has full-size rows.
 */
const HEATMAP_TOUCH_RECT_SIZE = 16

/** Maximum cell size, see "The Heatmap Cathedral Rule" in DESIGN.md. */
const HEATMAP_MAX_RECT_SIZE = 32

/** Gap between heatmap cells. */
const HEATMAP_SPACE = 2

/** Days each arrow key moves: rows are weekdays, columns are weeks. */
const ARROW_KEY_DAYS: Readonly<Record<string, number>> = {
  ArrowUp: -1,
  ArrowDown: 1,
  ArrowLeft: -DAYS_IN_WEEK,
  ArrowRight: DAYS_IN_WEEK,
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
 * Shows a full year of kept work with the active theme heatmap tokens.
 * Hover affirms completed work and names empty days as rest. The grid is one Tab stop: arrow keys
 * move by day and week, and Enter opens the day.
 *
 * @param activity - The shared annual heatmap query.
 * @param titleAction - Stands beside the number of lines, such as "Year in review" in December.
 * @param categories - With them, Activity follows the category that the Journal shows.
 * @param renderRecentDays - Draws the last days in place of the year, when the person has chosen them. An open day stays open.
 * @param years - Steps to the years before; without it there are no step buttons.
 * @param isRetriedAbove - One "Retry all" above stands for this section too.
 * @example
 * <ContributionGraph activity={heatmap} titleAction={<Button variant="link">Year in review</Button>} />
 */
export const ContributionGraph = function ContributionGraph({
  activity,
  titleAction,
  categories,
  renderRecentDays,
  years,
  isRetriedAbove = false,
  isNewAccount = false,
}: {
  activity: ReturnType<typeof useHeatmapData>
  titleAction?: React.ReactNode
  /** The categories of the account. One that the address names narrows the days. */
  categories?: readonly CompletedFilterCategory[]
  renderRecentDays?: (
    dataByDate: ReadonlyMap<string, HeatmapDay>,
    categoryName?: string,
  ) => React.ReactNode
  /** An account without any line sees its empty year and what will fill it, and nothing to press. */
  isNewAccount?: boolean
  years?: {
    /** How many windows of 365 days the grid stands back; 0 ends today. */
    back: number
    hasEarlier: boolean
    onChange: (back: number) => void
  }
  isRetriedAbove?: boolean
}) {
  const searchParams = useSearchParams()
  const shownCategory = readShownCategory(searchParams, categories)
  const dataByDate = shownCategory
    ? narrowDays(activity.dataByDate, shownCategory)
    : activity.dataByDate
  const shownTotal = shownCategory
    ? [...dataByDate.values()].reduce((sum, { count }) => sum + count, 0)
    : activity.total
  const {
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
  const isPast = (years?.back ?? 0) > 0
  const showsGrid =
    !renderRecentDays &&
    throughDate !== undefined &&
    (total > 0 || isCurrentDay)
  const containerRef = useRef<HTMLDivElement>(null)
  // The same condition draws the box, so the measuring starts exactly when there is something to measure.
  const containerWidth = useObservedElementWidth(containerRef, showsGrid)
  const isCoarsePointer = useIsCoarsePointer()
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  /** The open day shows every line, also while the page shows one category. */
  const [isWholeDay, setIsWholeDay] = useState(false)
  const [focusedDay, setFocusedDay] = useState<string | null>(null)
  // `?date=YYYY-MM-DD` deep-link (INBOUND): validated via the same Zod schema
  // the server uses for `getDayDetail`, so invalid input is rejected with the
  // identical contract. The dep `[dateParam]` keeps the effect a one-shot per
  // URL change. The OUTBOUND mirror below now writes day-nav / open / close back
  // to `?date=`, which feeds a fresh `dateParam` here — but setSelectedDate to
  // the same value bails, so the two effects settle in one extra render, no loop.
  const dateParam = searchParams.get('date')
  const wholeParam = searchParams.has('whole')

  useCycleEffect(() => {
    // It opens and closes with its day. Inside the open window, its button decides.
    setIsWholeDay(wholeParam)
  }, [dateParam, wholeParam])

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
      toast.error('This link has no valid day. Here is your year.', {
        id: `invalid-date-${dateParam}`,
      })
    }
  }, [dateParam])

  // OUTBOUND `?date=` sync: the address follows the open day, so it can be shared and Back closes it.
  // The History API changes it WITHOUT an RSC refetch (Next 16 keeps `useSearchParams` in sync).
  // `useUpdateEffect` SKIPS mount so this can't clobber an inbound deep-link before the effect above
  // reads it; both functions do nothing when the address is right already.
  useUpdateEffect(() => {
    if (selectedDate) openDay(selectedDate)
    else closeDay()
  }, [selectedDate])

  // Nobody has rested before a first line that is still to come.
  const startDay = isNewAccount ? today : activity.firstDay
  const lastDay = throughDate ?? today
  // The server counts these days, the last one included.
  const firstDay = shiftIsoDate(lastDay, 1 - HOME_HEATMAP_DAYS)
  const firstMonday = getFirstMonday(firstDay)
  const weekCount = getHeatmapWeekCount(
    new Date(`${firstMonday}T12:00:00`),
    new Date(`${lastDay}T12:00:00`),
  )
  const { bands, layout: heatmapLayout } = layOutBands(
    containerWidth,
    weekCount,
    isCoarsePointer ? HEATMAP_TOUCH_RECT_SIZE : HEATMAP_MIN_RECT_SIZE,
  )

  // A focused day can leave the grid when the year rolls forward at midnight.
  const tabStopDay =
    focusedDay !== null && focusedDay >= firstDay && focusedDay <= lastDay
      ? focusedDay
      : lastDay

  // Functional setState starts from the day that is open now. The buttons of
  // {@link DayDetailDialog} and its keys call this.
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

  /** Asks again, and keeps the keyboard in this section when the button goes away. */
  const retry = async (button: HTMLButtonElement): Promise<void> => {
    if (isFetching) return
    const result = await refetch()
    if (result.isSuccess && isFocusFree(button))
      activityHeadingRef.current?.focus()
  }

  const handleDayDetailOpenChange = (open: boolean): void => {
    if (!open) setSelectedDate(null)
  }

  return (
    <>
      {renderRecentDays?.(dataByDate, shownCategory?.name) ?? (
        <HomeSection aria-labelledby="activity-heading" aria-busy={isLoading}>
          <HomeSectionHeader
            title={
              <ActivityTitle
                id="activity-heading"
                headingRef={activityHeadingRef}
                summary={
                  hasData && (total > 0 || !isCurrentDay || isError || isPaused)
                    ? describeDayCount(shownTotal)
                    : undefined
                }
                categoryName={shownCategory?.name}
                action={titleAction}
              />
            }
            description={
              <ActivityDescription
                isNewAccount={isNewAccount}
                isOld={isPaused && total > 0}
                isPast={isPast}
                hasDays={showsGrid || isLoading}
                firstDay={firstDay}
                lastDay={lastDay}
              />
            }
            actions={
              <div
                className={cn(
                  'flex flex-wrap items-center gap-2',
                  // The buttons stand in a row of their own, so it is there before them.
                  isLoading &&
                    'min-h-9 min-w-72 pointer-coarse:min-h-[50px] max-[360px]:pointer-coarse:min-h-[102px]',
                )}
              >
                {/* It stays while an earlier year loads, or the arrows would move under the pointer. */}
                {(hasData || isPast) && !isNewAccount ? (
                  <ActivityRangeSwitch range="year" />
                ) : null}
                {years && (years.hasEarlier || isPast) ? (
                  <YearSteps {...years} />
                ) : null}
              </div>
            }
          />
          {isNewAccount && !isError && !isPaused ? null : (
            <ActivityStatus
              activity={activity}
              isPast={isPast}
              isRetriedAbove={isRetriedAbove}
              onRetry={(button) => void retry(button)}
            />
          )}
          {isLoading ? (
            <>
              <p role="status" className="sr-only">
                Loading activity…
              </p>
              <HeatmapPlaceholder />
            </>
          ) : null}
          {showsGrid ? (
            <div className={cn(containerWidth === null && 'invisible')}>
              <div
                ref={containerRef}
                role="group"
                aria-label="Activity by day. Use the arrow keys to move between days."
                onKeyDown={handleGridKeyDown}
                className="space-y-3"
              >
                {bands.map(({ firstWeek, weeks }) => {
                  const bandMonday = shiftIsoDate(
                    firstMonday,
                    firstWeek * DAYS_IN_WEEK,
                  )
                  const bandSunday = shiftIsoDate(
                    bandMonday,
                    weeks * DAYS_IN_WEEK - 1,
                  )
                  return (
                    <HeatmapGrid
                      key={firstWeek}
                      firstMonday={bandMonday}
                      firstDay={firstDay > bandMonday ? firstDay : bandMonday}
                      lastDay={lastDay < bandSunday ? lastDay : bandSunday}
                      dataByDate={dataByDate}
                      startDay={startDay}
                      categoryName={shownCategory?.name}
                      layout={heatmapLayout}
                      tabStopDay={tabStopDay}
                      onSelectDay={setSelectedDate}
                      onFocusDay={setFocusedDay}
                    />
                  )
                })}
              </div>
              <HeatmapLegend
                isOneCategory={shownCategory !== null}
                hasPeaks={findMonthPeaks(dataByDate).size > 0}
                startDay={startDay}
                firstDay={firstDay}
              />
            </div>
          ) : null}
        </HomeSection>
      )}
      <DayDetailDialog
        date={selectedDate}
        fallbackFocusRef={activityHeadingRef}
        startDay={startDay}
        knownCount={countLinesOn(selectedDate, activity.dataByDate)}
        category={shownCategory}
        knownCategoryCount={countLinesOn(selectedDate, dataByDate)}
        isWhole={isWholeDay}
        onWholeChange={(isWhole) => {
          setIsWholeDay(isWhole)
          showWholeDay(isWhole)
        }}
        onOpenChange={handleDayDetailOpenChange}
        onNavigate={handleNavigate}
      />
    </>
  )
}

/** Reads how many lines the year counts on a day, for the window of that day.
 * @returns Nothing without a day, and for one that the year does not have.
 * @example countLinesOn('2026-12-31', dataByDate) // => 5
 */
function countLinesOn(
  day: string | null,
  dataByDate: ReadonlyMap<string, HeatmapDay>,
): number | undefined {
  return day === null ? undefined : dataByDate.get(day)?.count
}

/**
 * The line below the heading: which days stand here, or how old they are.
 *
 * {@link ContributionGraph} shows it. That the connection is gone stands in this place too, because a row of its own
 * would push the days down.
 * @param isOld - There is no connection, and the days are from the last time that they loaded.
 * @param hasDays - Without the grid there is no day to choose.
 * @example <ActivityDescription isNewAccount={false} isOld={false} isPast={false} hasDays firstDay="2026-01-02" lastDay="2027-01-01" />
 */
function ActivityDescription({
  isNewAccount,
  isOld,
  isPast,
  hasDays,
  firstDay,
  lastDay,
}: {
  isNewAccount: boolean
  isOld: boolean
  isPast: boolean
  hasDays: boolean
  firstDay: string
  lastDay: string
}) {
  const interval = `${formatCalendarDay(firstDay)} – ${formatCalendarDay(lastDay)}`
  if (isOld)
    return (
      <span role="status">
        {/* Only its dates tell an earlier year from this one. */}
        {isPast
          ? `${interval}. You are offline.`
          : 'You are offline. This is your year as it last loaded.'}
      </span>
    )
  if (isNewAccount) return 'A day gets its color when you finish a line.'
  if (isPast) return interval
  return hasDays
    ? `From ${formatCalendarDay(firstDay)} until today. Choose a day.`
    : 'The last 365 days'
}

/**
 * Says what a reader has to know about the numbers: how old they are, why there are none, or that a try failed.
 * {@link ContributionGraph} shows it between its heading and the grid.
 * @param isPast - The grid stands on an earlier year, where nothing new can come.
 * @example <ActivityStatus activity={activity} isPast={false} isRetriedAbove={false} onRetry={retry} />
 */
function ActivityStatus({
  activity: { hasData, isCurrentDay, isError, isFetching, isPaused, total },
  isPast,
  isRetriedAbove,
  onRetry,
}: {
  activity: ReturnType<typeof useHeatmapData>
  isPast: boolean
  isRetriedAbove: boolean
  onRetry: (button: HTMLButtonElement) => void
}) {
  // A year with lines says it below its heading.
  if (isPaused && total > 0) return null
  if (isPaused)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {/* In the place of the sentence about an empty year, which can be wrong by now. */}
        {hasData
          ? 'You are offline. This is your year as it last loaded.'
          : 'Activity will load when you’re back online.'}
      </p>
    )
  if (isError && isRetriedAbove)
    return (
      <p className="text-sm text-muted-foreground">
        Activity could not load either.
      </p>
    )
  if (isError)
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p role="status" className="text-sm text-muted-foreground">
          {hasData
            ? 'Your year could not refresh. This is how it last loaded.'
            : 'Activity could not load.'}
          {hasData ? null : (
            <span className="block">
              Nothing was changed. Try again in a moment.
            </span>
          )}
        </p>
        <Button
          type="button"
          variant="outline"
          aria-disabled={isFetching}
          onClick={(event) => onRetry(event.currentTarget)}
        >
          {isFetching ? 'Retrying…' : 'Retry activity'}
        </Button>
      </div>
    )
  if (!hasData) return null
  if (!isCurrentDay)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        This is your year as it last loaded.
      </p>
    )
  if (total > 0) return null
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">
        {isPast
          ? 'No finished lines in these days'
          : 'No finished lines in the last 365 days'}
      </p>
      {isPast ? null : (
        <p className="text-sm text-muted-foreground">
          Each day gets a color when you finish a line in{' '}
          <MacDownloadLink variant="text" />.
        </p>
      )}
    </div>
  )
}

/**
 * Goes one window of 365 days back or forward, up to today.
 * {@link ContributionGraph} shows it for an account that is older than a year.
 * @example <YearSteps back={0} hasEarlier onChange={setYearsBack} />
 */
function YearSteps({
  back,
  hasEarlier,
  onChange,
}: {
  back: number
  hasEarlier: boolean
  onChange: (back: number) => void
}) {
  const inactive =
    'aria-disabled:text-muted-foreground/60 aria-disabled:cursor-default aria-disabled:hover:bg-background'
  return (
    <div className="flex gap-1">
      <Button
        type="button"
        variant="outline"
        size="icon"
        title="Earlier year"
        aria-label="Earlier year"
        // Stays focusable, so the keyboard keeps its place at the first year.
        aria-disabled={!hasEarlier}
        className={inactive}
        onClick={() => {
          if (hasEarlier) onChange(back + 1)
        }}
      >
        <ChevronLeft />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="icon"
        title="Later year"
        aria-label="Later year"
        aria-disabled={back === 0}
        className={inactive}
        onClick={() => {
          if (back > 0) onChange(back - 1)
        }}
      >
        <ChevronRight />
      </Button>
    </div>
  )
}

/**
 * Names the numbers behind the five colors and the ring of the best day.
 * {@link ContributionGraph} shows it below the grid.
 * @param isOneCategory - The names are for whole days, so beside one category only the numbers stand there.
 * @param hasPeaks - Whether a day has the ring, because the legend explains only what stands there.
 * @param startDay - The day of the first line, when it is known. The days before it are paler, because nobody rested
 * then, and the legend names them when the year has some.
 * @param firstDay - Where the year begins.
 * @example <HeatmapLegend isOneCategory={false} hasPeaks startDay="2026-06-01" firstDay="2026-01-02" />
 */
function HeatmapLegend({
  isOneCategory,
  hasPeaks,
  startDay,
  firstDay,
}: {
  isOneCategory: boolean
  hasPeaks: boolean
  startDay: string | null
  firstDay: string
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-muted-foreground">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {hasPeaks ? (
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
            Fullest day of the month
          </span>
        ) : null}
        {startDay !== null && firstDay < startDay ? (
          <span className="flex items-center gap-1.5">
            {/* The edge is not as pale as the days, or nobody sees the square on a white page. */}
            <span
              aria-hidden="true"
              className="size-3 rounded-[2px] border border-muted-foreground/50"
            >
              <span
                className="block size-full opacity-35"
                style={{ backgroundColor: HEATMAP_LEVEL_TOKENS[0] }}
              />
            </span>
            Before your first line
          </span>
        ) : null}
      </span>
      <ul
        aria-label="Finished lines on a day"
        className="flex flex-wrap items-center gap-x-3 gap-y-1"
      >
        {DAY_LEVELS.map(({ count, name }, level) => (
          <li
            key={name}
            title={isOneCategory ? undefined : name}
            className="flex items-center gap-1.5"
          >
            <span
              aria-hidden="true"
              className="size-3 rounded-[2px] border"
              style={{ backgroundColor: HEATMAP_LEVEL_TOKENS[level] }}
            />
            <span className="tabular-nums">{count}</span>
            {isOneCategory ? null : <span>{name}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Keeps the room of the grid and its legend while the year loads, so nothing below jumps.
 * {@link ContributionGraph} and the first paint of {@link Dashboard} show it.
 * @example <HeatmapPlaceholder />
 */
export function HeatmapPlaceholder() {
  return (
    <div aria-hidden="true" className="@container">
      {/* As high as the bands of layOutBands; see layout.css. */}
      <Skeleton className="heatmap-room w-full" />
      {/* The legend: one, two or three rows. */}
      <Skeleton className="mt-3 h-[60px] w-full @min-[500px]:h-10 @min-[700px]:h-4" />
    </div>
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
 * Splits the weeks into bands below each other where one row has no room for them, so a phone shows the
 * whole year too. {@link ContributionGraph} draws one {@link HeatmapGrid} for each.
 * @param containerWidth - Measured width, or null before the first measurement: then one band.
 * @param weekCount - Weeks to draw.
 * @param minRectSize - Smallest cell.
 * @returns The first week and the number of weeks of each band, oldest first, and one layout for all.
 * @example layOutBands(330, 53, 16).bands // => [{ firstWeek: 0, weeks: 18 }, { firstWeek: 18, weeks: 18 }, { firstWeek: 36, weeks: 17 }]
 */
export function layOutBands(
  containerWidth: number | null,
  weekCount: number,
  minRectSize: number,
): {
  bands: { firstWeek: number; weeks: number }[]
  layout: HeatmapLayout
} {
  const weeksThatFit = containerWidth
    ? Math.max(
        Math.floor(
          (containerWidth - HEATMAP_LEFT_PAD_PX) /
            (minRectSize + HEATMAP_SPACE),
        ),
        1,
      )
    : weekCount
  const bandCount = Math.ceil(weekCount / weeksThatFit)
  // Bands of the same length, instead of a short rest at the end.
  const weeksPerBand = Math.ceil(weekCount / bandCount)
  const bands: { firstWeek: number; weeks: number }[] = []
  for (let firstWeek = 0; firstWeek < weekCount; firstWeek += weeksPerBand)
    bands.push({
      firstWeek,
      weeks: Math.min(weeksPerBand, weekCount - firstWeek),
    })
  return {
    bands,
    layout: calculateHeatmapLayout(containerWidth, weeksPerBand, minRectSize),
  }
}

/**
 * Calculates the SVG dimensions whenever ContributionGraph resizes so every day remains visible.
 * @param containerWidth - Measured width of the card content area
 * @param weekCount - Number of week columns that must be rendered
 * @param minRectSize - Smallest cell; larger on touch screens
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
  minRectSize: number = HEATMAP_MIN_RECT_SIZE,
): HeatmapLayout {
  const minimumWidth =
    HEATMAP_LEFT_PAD_PX + weekCount * (minRectSize + HEATMAP_SPACE)

  // Narrow or unmeasured cards hold the minimum; wider cards enlarge every cell evenly.
  const rectSize =
    !containerWidth || containerWidth <= minimumWidth
      ? minRectSize
      : clampNumber(
          Math.floor((containerWidth - HEATMAP_LEFT_PAD_PX) / weekCount) -
            HEATMAP_SPACE,
          minRectSize,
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
      width: HEATMAP_LEFT_PAD_PX + weekCount * (rectSize + HEATMAP_SPACE),
    }
  }

  const width = Math.floor(containerWidth)
  // Rounded down, so that the newest week never ends a hair outside the drawing.
  const space =
    Math.floor(((width - HEATMAP_LEFT_PAD_PX) / weekCount - rectSize) * 100) /
    100

  return {
    height: Math.ceil(HEATMAP_TOP_PAD_PX + DAYS_IN_WEEK * (rectSize + space)),
    rectSize,
    space,
    width,
  }
}

/**
 * Finds the Monday that starts the first week column of the heatmap, like "This week" in the journal.
 * @param firstDay - Oldest day in the grid.
 * @example getFirstMonday('2025-12-31') // => '2025-12-29'
 */
function getFirstMonday(firstDay: string): string {
  // Read in UTC, so a day whose midnight is missing keeps its weekday.
  const weekday = new Date(`${firstDay}T00:00:00Z`).getUTCDay()
  return shiftIsoDate(firstDay, -((weekday + 6) % DAYS_IN_WEEK))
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
