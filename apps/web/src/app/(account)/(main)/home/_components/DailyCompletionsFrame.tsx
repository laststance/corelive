import type { ReactNode } from 'react'

/**
 * The caption of the daily chart and the box below it.
 *
 * {@link RecentActivityCard} shows it empty while the chart is loading, and the chart draws
 * inside it, so nothing below moves when the chart arrives.
 * @param children - The chart; an empty box of its height stands in for it.
 * @example <DailyCompletionsFrame />
 */
export function DailyCompletionsFrame({ children }: { children?: ReactNode }) {
  return (
    <figure className="min-w-0 space-y-3">
      <figcaption className="text-sm font-medium">
        <h3>Finished lines per day</h3>
      </figcaption>
      {children ?? <div className="h-40" />}
    </figure>
  )
}
