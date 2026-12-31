import type * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * One part of the Dashboard page: Today, Activity, the last days, the journal.
 *
 * The parts stand on the page itself, with a line between them and no box around them, so the page
 * reads as one record. {@link Dashboard} lists them.
 * @example <HomeSection aria-labelledby="today"><h2 id="today">Today</h2></HomeSection>
 */
export function HomeSection({
  className,
  ...props
}: React.ComponentProps<'section'>) {
  return (
    <section
      className={cn(
        'min-w-0 space-y-5 border-t py-8 first:border-t-0 first:pt-6',
        className,
      )}
      {...props}
    />
  )
}

/**
 * Heading of a {@link HomeSection}: its name, what it covers, and its controls on the right.
 * @param title - The `<h2>`; the caller owns it, because some take the focus.
 * @param description - One quiet sentence about what the section covers.
 * @param actions - Controls of the section.
 * @example <HomeSectionHeader title={<h2 className="type-h3">Activity</h2>} description="…" />
 */
export function HomeSectionHeader({
  title,
  description,
  actions,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 space-y-1">
        {title}
        {description ? (
          <div className="type-small text-muted-foreground">{description}</div>
        ) : null}
      </div>
      {actions}
    </div>
  )
}
