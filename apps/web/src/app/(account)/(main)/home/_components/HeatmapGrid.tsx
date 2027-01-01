'use client'

import { useState } from 'react'

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import type { HeatmapDay } from '@/hooks/useHeatmapData'
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import { calcMonthlyMaxDates } from '@/lib/calcMonthlyMaxDates'
import {
  HEATMAP_LEFT_PAD_PX,
  HEATMAP_TOP_PAD_PX,
} from '@/lib/constants/heatmap'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import {
  getHeatmapIntensityFromCount,
  HEATMAP_LEVEL_TOKENS,
} from '@/lib/heatmap-intensity'
import { shiftIsoDate } from '@/lib/shiftIsoDate'

import { describeDayCount } from './describeDayCount'
import { describeActivityDay } from './getDayState'

const DAYS_IN_WEEK = 7
/** Every second working day has its name; seven names would run into each other. */
const WEEKDAY_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', '']
/** A month name is about three small columns wide, so the next one needs that much room. */
const MONTH_LABEL_COLUMNS = 3
/** Radius of the best-day ring as a share of the cell, so it scales with the card width. */
const MONTH_PEAK_RADIUS_RATIO = 0.22
/** Stroke of the best-day ring in the cells and in the legend. */
export const MONTH_PEAK_STROKE_PX = 1.5

interface HeatmapGridProps {
  /** Monday that starts the first column. */
  firstMonday: string
  /** Oldest day the server counted; the days before it stay empty. */
  firstDay: string
  lastDay: string
  dataByDate: Map<string, HeatmapDay>
  /** Day of the first finished line of the account. Nobody rested on the days before it. */
  startDay?: string | null
  /** The category that the page shows, when it is not all of them. */
  categoryName?: string
  layout: { height: number; rectSize: number; space: number; width: number }
  /** The one day that Tab reaches; the arrow keys move it. */
  tabStopDay: string
  onSelectDay: (day: string) => void
  onFocusDay: (day: string) => void
}

/**
 * Lists the days of the grid with their column and row.
 * @example listGridDays('2026-12-28', '2026-12-28', '2026-12-29') // => two days in column 0, rows 0 and 1
 */
function listGridDays(firstMonday: string, firstDay: string, lastDay: string) {
  const days: { day: string; column: number; row: number }[] = []
  for (
    let index = 0, day = firstMonday;
    day <= lastDay;
    index += 1, day = shiftIsoDate(day, 1)
  ) {
    if (day < firstDay) continue
    days.push({
      day,
      column: Math.floor(index / DAYS_IN_WEEK),
      row: index % DAYS_IN_WEEK,
    })
  }
  return days
}

/**
 * Names each month above the first column that starts in it, unless the next name has no room after it, or the
 * name itself has none before the edge.
 * @example listMonthLabels(days) // => [{ column: 0, month: 'Jan' }, { column: 5, month: 'Feb' }]
 */
function listMonthLabels(days: ReturnType<typeof listGridDays>) {
  const labels: { column: number; month: string }[] = []
  let previousMonth = ''
  for (const { day, column, row } of days) {
    const isColumnStart = row === 0 || day === days[0]?.day
    const month = day.slice(0, 7)
    if (!isColumnStart || month === previousMonth) continue
    previousMonth = month
    const last = labels.at(-1)
    // Only the cut-off first month can be this short; the full month after it matters more.
    if (last && column - last.column < MONTH_LABEL_COLUMNS) labels.pop()
    labels.push({ column, month: formatCalendarDay(day, 'short').slice(0, 3) })
  }
  // A name is wider than one column.
  if (
    (labels.at(-1)?.column ?? 0) === (days.at(-1)?.column ?? 0) &&
    labels.length > 1
  )
    labels.pop()
  return labels
}

/**
 * Finds the days that get a ring: the fullest one of each month. One day alone is not the fullest of anything, also when
 * its month is over.
 *
 * {@link HeatmapGrid} draws the rings, and {@link ContributionGraph} explains them only when there are some.
 * @example findMonthPeaks(dataByDate) // => new Set(['2026-12-30'])
 */
export function findMonthPeaks(
  dataByDate: ReadonlyMap<string, { count: number }>,
): Set<string> {
  const peaks = calcMonthlyMaxDates(dataByDate)
  const daysWithLines = [...dataByDate]
    .filter(([, { count }]) => count > 0)
    .map(([day]) => day)
  for (const peak of peaks)
    if (
      !daysWithLines.some(
        (day) => day !== peak && day.slice(0, 7) === peak.slice(0, 7),
      )
    )
      peaks.delete(peak)
  return peaks
}

/**
 * Draws one cell per day of the year as an SVG, with month and weekday names and one tooltip.
 *
 * {@link ContributionGraph} renders it. Which days exist depends on the dates only and never on a
 * measured width, so no day can go missing while the card changes its size.
 * @example
 * <HeatmapGrid firstMonday="2025-12-29" firstDay="2026-01-01" lastDay="2026-12-31" dataByDate={days} layout={layout} tabStopDay="2026-12-31" onSelectDay={open} onFocusDay={focus} />
 */
export function HeatmapGrid({
  firstMonday,
  firstDay,
  lastDay,
  dataByDate,
  startDay = null,
  categoryName,
  layout,
  tabStopDay,
  onSelectDay,
  onFocusDay,
}: HeatmapGridProps) {
  const [describedDay, setDescribedDay] = useState<string | null>(null)
  const { rectSize, space, width, height } = layout
  const pitch = rectSize + space
  // The tooltip covers days above it. Escape takes it away, wherever the focus is.
  useCycleEffect(() => {
    if (!describedDay) return
    const hide = ({ key }: KeyboardEvent): void => {
      if (key === 'Escape') setDescribedDay(null)
    }
    window.addEventListener('keydown', hide)
    return (): void => window.removeEventListener('keydown', hide)
  }, [describedDay])
  const days = listGridDays(firstMonday, firstDay, lastDay)
  const monthPeaks = findMonthPeaks(dataByDate)
  const described = days.find(({ day }) => day === describedDay)
  const describedCount = dataByDate.get(describedDay ?? '')?.count ?? 0
  const today = useLocalDayKey()
  /** Names a day without a line.
   * @example nameEmptyDay('2026-12-31') // => 'rest day'
   */
  const nameEmptyDay = (day: string): string =>
    startDay !== null && day < startDay
      ? 'before your first line'
      : describeActivityDay(0, { isToday: day === today, categoryName })
  /** Says what a day has, for somebody who does not see its color. The name of a full day would only make it longer.
   * @example nameDay('2026-12-31', 2) // => '2 finished lines in Work'
   */
  const nameDay = (day: string, count: number): string => {
    if (count === 0) return nameEmptyDay(day)
    return categoryName === undefined
      ? describeDayCount(count)
      : describeActivityDay(count, { categoryName })
  }

  return (
    <div className="relative" style={{ width, height }}>
      <svg
        width={width}
        height={height}
        className="block text-xs select-none"
        onPointerLeave={() => setDescribedDay(null)}
        onBlur={() => setDescribedDay(null)}
      >
        <g aria-hidden="true" fill="var(--muted-foreground)">
          {listMonthLabels(days).map(({ column, month }) => (
            <text key={column} x={HEATMAP_LEFT_PAD_PX + column * pitch} y={12}>
              {month}
            </text>
          ))}
          {WEEKDAY_LABELS.map((weekday, row) =>
            weekday ? (
              <text
                key={weekday}
                x={0}
                y={HEATMAP_TOP_PAD_PX + row * pitch + rectSize / 2}
                dominantBaseline="central"
              >
                {weekday}
              </text>
            ) : null,
          )}
        </g>
        {days.map(({ day, column, row }) => {
          const count = dataByDate.get(day)?.count ?? 0
          const level = getHeatmapIntensityFromCount(count)
          const x = HEATMAP_LEFT_PAD_PX + column * pitch
          const y = HEATMAP_TOP_PAD_PX + row * pitch
          return (
            <g key={day}>
              <rect
                x={x}
                y={y}
                width={rectSize}
                height={rectSize}
                rx={2}
                // A day with one line differs little from a rest day by its color. The edge tells them apart.
                // Today has the strongest one, so that nobody has to count from the end.
                stroke={
                  day === today
                    ? 'var(--foreground)'
                    : count > 0
                      ? 'var(--control-border)'
                      : undefined
                }
                strokeWidth={day === today ? 1.5 : 1}
                data-day={day}
                data-date={day.split('-').map(Number).join('/')}
                fill={HEATMAP_LEVEL_TOKENS[level]}
                fillOpacity={startDay !== null && day < startDay ? 0.35 : 1}
                role="button"
                tabIndex={day === tabStopDay ? 0 : -1}
                aria-label={`${formatCalendarDay(day)}, ${nameDay(day, count)}`}
                className="cursor-pointer outline-none focus-visible:stroke-foreground focus-visible:[stroke-width:3.5px]"
                onClick={() => onSelectDay(day)}
                onPointerEnter={({ pointerType }) => {
                  // A finger opens the day; a tooltip under it would take the tap.
                  if (pointerType === 'mouse') setDescribedDay(day)
                }}
                onFocus={({ currentTarget }) => {
                  onFocusDay(day)
                  if (currentTarget.matches(':focus-visible'))
                    setDescribedDay(day)
                }}
              />
              {monthPeaks.has(day) ? (
                // Decorative: the pointer has to reach the cell below it.
                <circle
                  cx={x + rectSize / 2}
                  cy={y + rectSize / 2}
                  r={rectSize * MONTH_PEAK_RADIUS_RATIO}
                  fill="none"
                  // Only the hottest cell is dark (light themes) or bright (dark themes) enough to need the page color.
                  stroke={
                    level === 4 ? 'var(--background)' : 'var(--foreground)'
                  }
                  strokeWidth={MONTH_PEAK_STROKE_PX}
                  pointerEvents="none"
                  aria-hidden="true"
                />
              ) : null}
            </g>
          )
        })}
      </svg>
      {/* One tooltip that moves to the day, instead of one for each of 365 days. */}
      {described ? (
        <Tooltip open>
          <TooltipTrigger asChild>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute"
              style={{
                left: HEATMAP_LEFT_PAD_PX + described.column * pitch,
                top: HEATMAP_TOP_PAD_PX + described.row * pitch,
                width: rectSize,
                height: rectSize,
              }}
            />
          </TooltipTrigger>
          <TooltipContent className="pointer-events-none">
            <p className="font-medium">{formatCalendarDay(described.day)}</p>
            <p>
              {describedCount
                ? describeActivityDay(describedCount, { categoryName })
                : nameEmptyDay(described.day)}
            </p>
          </TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  )
}
