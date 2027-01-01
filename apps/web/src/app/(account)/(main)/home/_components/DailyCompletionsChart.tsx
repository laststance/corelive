'use client'

import { useRef, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  useActiveTooltipLabel,
  useXAxisScale,
  useYAxisScale,
  XAxis,
  YAxis,
} from 'recharts'

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import { formatCalendarDay } from '@/lib/formatCalendarDay'

import { DailyCompletionsFrame } from './DailyCompletionsFrame'
import { describeActivityDay } from './getDayState'
import type { ActivityDay } from './recentActivity'

const CHART_CONFIG = {
  count: { label: 'Finished lines' },
} satisfies ChartConfig

type DayControlsProps = {
  days: ActivityDay[]
  /** The category that the page shows, when it is not all of them. */
  categoryName?: string
  onOpenDay: (date: string) => void
}

/**
 * Gives each day without a line its own pointer target spanning its categorical band.
 * {@link DailyCompletionsChart} mounts the markers inside the measured chart.
 * @example <EmptyDayMarkers days={days} onOpenDay={openDay} />
 */
function EmptyDayMarkers({ days, categoryName, onOpenDay }: DayControlsProps) {
  const x = useXAxisScale()
  const baseline = useYAxisScale()?.(0)
  const today = useLocalDayKey()
  if (!x || baseline === undefined) return null

  return days
    .filter(({ count }) => count === 0)
    .map(({ date }) => {
      const start = x(date, { position: 'start' })
      const end = x(date, { position: 'end' })
      if (start === undefined || end === undefined) return null
      const width = end - start
      return (
        <g
          key={date}
          className="cursor-pointer"
          aria-label={
            categoryName === undefined && date !== today
              ? `Rest day, ${formatCalendarDay(date)}`
              : `${describeActivityDay(0, { isToday: date === today, categoryName })}, ${formatCalendarDay(date)}`
          }
          onClick={() => onOpenDay(date)}
        >
          {/* Adjacent days share an edge. Extra vertical space makes a narrow day easier to tap. */}
          <rect
            x={start}
            y={baseline - 18}
            width={width}
            height={24}
            fill="transparent"
          />
          <circle
            cx={start + width / 2}
            cy={baseline}
            r={Math.min(3, width / 2)}
            fill="var(--muted-foreground)"
            pointerEvents="none"
          />
        </g>
      )
    })
}

/**
 * Tells the frame around the chart which day the arrow keys have reached.
 * Only a component inside the chart can read it; {@link DailyCompletionsChart} mounts it there.
 * @example <ReportActiveDay onChange={(date) => (activeDayRef.current = date)} />
 */
function ReportActiveDay({
  onChange,
}: {
  onChange: (date: string | null) => void
}) {
  const label = useActiveTooltipLabel()
  useCycleEffect(() => {
    onChange(typeof label === 'string' ? label : null)
  }, [label, onChange])
  return null
}

/**
 * Plots one bar per local day. The paired native select exposes the same
 * dates and counts and opens the same detail dialog from the keyboard.
 * {@link RecentActivityCard} loads this file after the page, because of the size of recharts.
 * @example
 * <DailyCompletionsChart days={activity.days} onOpenDay={openDay} />
 */
export function DailyCompletionsChart({
  days,
  categoryName,
  onOpenDay,
}: DayControlsProps) {
  const activeDayRef = useRef<string | null>(null)
  const today = useLocalDayKey()
  const [rememberActiveDay] = useState(() => (date: string | null): void => {
    activeDayRef.current = date
  })

  return (
    <DailyCompletionsFrame>
      <ChartContainer
        config={CHART_CONFIG}
        className="h-40 w-full rounded-sm focus-within:outline-2 focus-within:outline-ring"
        data-testid="daily-completions-chart"
        // The arrow keys of the chart move by a day; Enter opens the day they are on.
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !activeDayRef.current) return
          event.preventDefault()
          onOpenDay(activeDayRef.current)
        }}
      >
        <BarChart
          accessibilityLayer
          aria-label="Finished lines per day"
          data={days}
          margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="date"
            // Recharts paints tick labels inline from the axis stroke, so a class cannot recolor them.
            stroke="var(--muted-foreground)"
            tickFormatter={(date: string) => formatCalendarDay(date, 'short')}
            minTickGap={22}
            interval="preserveStartEnd"
            axisLine={false}
            tickLine={false}
            tickMargin={8}
          />
          <YAxis
            allowDecimals={false}
            stroke="var(--muted-foreground)"
            width="auto"
            tickCount={4}
            axisLine={false}
            tickLine={false}
          />
          <ChartTooltip
            isAnimationActive={false}
            content={
              <ChartTooltipContent
                labelFormatter={(date) =>
                  typeof date === 'string' ? formatCalendarDay(date) : null
                }
                formatter={(value, _name, { payload }) =>
                  describeActivityDay(Number(value), {
                    isToday: payload?.date === today,
                    categoryName,
                  })
                }
                hideIndicator
              />
            }
          />
          <Bar
            dataKey="count"
            className="cursor-pointer"
            fill="var(--muted-foreground)"
            radius={[3, 3, 0, 0]}
            maxBarSize={32}
            onClick={({ originalDataIndex }) => {
              const day = days[originalDataIndex]
              if (day) onOpenDay(day.date)
            }}
            isAnimationActive={false}
          />
          <EmptyDayMarkers
            days={days}
            categoryName={categoryName}
            onOpenDay={onOpenDay}
          />
          <ReportActiveDay onChange={rememberActiveDay} />
        </BarChart>
      </ChartContainer>
    </DailyCompletionsFrame>
  )
}
