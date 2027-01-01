import type * as React from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { INLINE_BUTTON_CLASS } from './inlineButton'
import { updateJournalUrl } from './journalLink'

/**
 * The heading of Activity, with what it counts and the way back from one category.
 *
 * {@link ContributionGraph} and {@link RecentActivityCard} show it. The way back stands here too, because on a
 * phone the filters of the Journal are far below.
 * @param summary - The number of lines, when it is known.
 * @param note - Stands behind the number, and behind the category when there is one.
 * @param categoryName - The category that the page shows, when it is not all of them.
 * @param action - Stands beside it while all categories show. "Year in review" is about all lines, so it does not stand beside one.
 * @example <ActivityTitle id="activity-heading" headingRef={headingRef} summary="86 finished lines" categoryName="Work" />
 */
export function ActivityTitle({
  id,
  headingRef,
  summary,
  note = '',
  categoryName,
  action,
}: {
  id: string
  headingRef: React.RefObject<HTMLHeadingElement | null>
  summary?: string
  note?: string
  categoryName?: string
  action?: React.ReactNode
}) {
  const heading = (
    <h2
      id={id}
      ref={headingRef}
      tabIndex={-1}
      className="rounded-sm type-h3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      Activity
    </h2>
  )
  const textClass = 'type-small tabular-nums text-muted-foreground'
  if (categoryName === undefined)
    return (
      <div className="flex flex-wrap items-baseline gap-x-3">
        {heading}
        {summary ? <p className={textClass}>{`${summary}${note}`}</p> : null}
        {action}
      </div>
    )
  return (
    <div className="flex items-baseline gap-x-3">
      {heading}
      {/* A long name must not make a second line, or the days move down. */}
      <p className={cn(textClass, 'min-w-0 truncate')} title={categoryName}>
        {`${summary} in ${categoryName}${note}`}
      </p>
      <Button
        type="button"
        variant="link"
        className={INLINE_BUTTON_CLASS}
        onClick={() => {
          updateJournalUrl({ category: '', direct: '' })
          // The button goes away.
          headingRef.current?.focus({ preventScroll: true })
        }}
      >
        All categories
      </Button>
    </div>
  )
}
