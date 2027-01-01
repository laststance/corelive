'use client'

import { ChevronDown } from 'lucide-react'
import { useId, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import { formatCalendarDay } from '@/lib/formatCalendarDay'

import type { ActivityDay } from './recentActivity'

/**
 * Opens details for any day in the selected period, including an entirely quiet period.
 * @example <ActivityDaySelector days={days} isOneCategory={false} onOpenDay={openDay} />
 */
export function ActivityDaySelector({
  days,
  isOneCategory,
  onOpenDay,
}: {
  days: ActivityDay[]
  /** The days have the lines of one category only. */
  isOneCategory: boolean
  onOpenDay: (date: string) => void
}) {
  const selectId = useId()
  const today = useLocalDayKey()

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
          className="min-h-9 w-full cursor-pointer appearance-none rounded-md border bg-card pr-9 pl-3 text-sm focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11"
        >
          {[...days].reverse().map(({ date, count }) => (
            <option key={date} value={date}>
              {formatCalendarDay(date)} ·{' '}
              {describeOption(count, {
                isToday: date === today,
                isOneCategory,
              })}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 opacity-50"
        />
      </div>
      <Button variant="outline" type="submit">
        Open day
      </Button>
    </form>
  )
}

/** What stands behind the date in the list. Beside one category, nobody knows whether the day was a rest day.
 * @example describeOption(0, { isToday: true, isOneCategory: false }) // => 'Still open'
 */
function describeOption(
  count: number,
  { isToday, isOneCategory }: { isToday: boolean; isOneCategory: boolean },
): string {
  if (count > 0) return `${count} finished`
  if (isOneCategory) return 'No finished line'
  return isToday ? 'Still open' : 'Rest day'
}
