'use client'

import { ChevronDown } from 'lucide-react'
import { useId, type FormEvent } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  useXAxisScale,
  useYAxisScale,
  XAxis,
  YAxis,
} from 'recharts'

import { Button } from '@/components/ui/button'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
import { formatCalendarDay } from '@/lib/formatCalendarDay'

import type { ActivityDay } from './recentActivity'

const CHART_CONFIG = {
  count: { label: 'Completed' },
} satisfies ChartConfig

type DayControlsProps = {
  days: ActivityDay[]
  onOpenDay: (date: string) => void
}

/**
 * Gives each rest day its own pointer target spanning its categorical band.
 * {@link DailyCompletionsChart} mounts the markers inside the measured chart.
 * @example <RestDayMarkers days={days} onOpenDay={openDay} />
 */
function RestDayMarkers({ days, onOpenDay }: DayControlsProps) {
  const x = useXAxisScale()
  const baseline = useYAxisScale()?.(0)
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
          aria-label={`Rest day, ${formatCalendarDay(date)}`}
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
 * Plots one bar per local day. The paired native select exposes the same
 * dates and counts and opens the same detail dialog from the keyboard.
 * @example
 * <DailyCompletionsChart days={activity.days} onOpenDay={openDay} />
 */
export function DailyCompletionsChart({ days, onOpenDay }: DayControlsProps) {
  return (
    <figure className="min-w-0 space-y-3">
      <figcaption className="text-sm font-medium">Daily completions</figcaption>
      <ChartContainer
        config={CHART_CONFIG}
        className="h-40 w-full rounded-sm focus-within:outline-2 focus-within:outline-ring"
        data-testid="daily-completions-chart"
      >
        <BarChart
          accessibilityLayer
          aria-label="Daily completion counts"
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
                formatter={(value) =>
                  value === 0 ? 'Rest day' : `${value} completed`
                }
                hideIndicator
              />
            }
          />
          <Bar
            dataKey="count"
            className="cursor-pointer"
            fill="var(--primary)"
            radius={[3, 3, 0, 0]}
            maxBarSize={32}
            onClick={({ originalDataIndex }) => {
              const day = days[originalDataIndex]
              if (day) onOpenDay(day.date)
            }}
            isAnimationActive={false}
          />
          <RestDayMarkers days={days} onOpenDay={onOpenDay} />
        </BarChart>
      </ChartContainer>
    </figure>
  )
}

/**
 * Opens details for any day in the selected period, including an entirely quiet period.
 * @example <ActivityDaySelector days={days} onOpenDay={openDay} />
 */
export function ActivityDaySelector({ days, onOpenDay }: DayControlsProps) {
  const selectId = useId()

  const handleDaySubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    const day = new FormData(event.currentTarget).get('day')
    if (typeof day === 'string') onOpenDay(day)
  }

  return (
    <form
      onSubmit={handleDaySubmit}
      className="flex flex-wrap items-center gap-2"
    >
      <label htmlFor={selectId} className="sr-only">
        Day to view
      </label>
      {/* Native on purpose: phones open their own wheel for up to 30 days. Only the arrow is ours. */}
      <div className="relative max-w-full">
        <select
          id={selectId}
          name="day"
          className="pointer-coarse:min-h-11 min-h-9 w-full cursor-pointer appearance-none rounded-md border bg-card pl-3 pr-9 text-sm focus-visible:outline-2 focus-visible:outline-ring"
        >
          {[...days].reverse().map(({ date, count }) => (
            <option key={date} value={date}>
              {formatCalendarDay(date)} ·{' '}
              {count === 0 ? 'Rest day' : `${count} completed`}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 opacity-50"
        />
      </div>
      <Button
        variant="outline"
        type="submit"
        className="pointer-coarse:min-h-11"
      >
        View day
      </Button>
    </form>
  )
}
