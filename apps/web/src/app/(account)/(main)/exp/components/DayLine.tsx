import type { ReactNode, Ref } from 'react'

import { cn } from '@/lib/utils'

/**
 * The line above the circles: what today added to all of them, or why the page does not know it.
 *
 * {@link ExpView} shows one at a time.
 * @param isQuiet - An explanation and not the sum of the day, so it is no heading.
 * @param action - The button that tries again, when something did not load.
 * @example <DayLine>3 finished lines today</DayLine>
 */
export function DayLine({
  ref,
  isQuiet = false,
  action,
  children,
}: {
  /** Takes the focus after a retry, because the button is gone then. */
  ref?: Ref<HTMLParagraphElement>
  isQuiet?: boolean
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
      <p
        ref={ref}
        role={action ? 'status' : undefined}
        tabIndex={-1}
        className={cn(
          'max-w-prose rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
          isQuiet ? 'type-body text-muted-foreground' : 'type-h3',
        )}
      >
        {children}
      </p>
      {action}
    </div>
  )
}

/** Says that the page has no numbers, and why.
 * @param isServerError - Whether an answer came; then the connection works.
 * @param action - The button that tries again.
 * @example <ExpFailure isOffline={false} isServerError action={<Button>Retry EXP+</Button>} />
 */
export function ExpFailure({
  isOffline,
  isServerError,
  lastTry,
  action,
}: {
  isOffline: boolean
  isServerError: boolean
  /** When somebody tried last without success, as a sentence. */
  lastTry: string
  action: ReactNode
}) {
  if (isOffline)
    return (
      <p role="status" className="type-body">
        You are offline. EXP+ shows up when you are back online.
      </p>
    )
  return (
    <div className="space-y-4">
      <div role="alert" className="space-y-1">
        <h2 className="type-h3">EXP+ could not load</h2>
        <p className="text-sm text-muted-foreground">
          {isServerError
            ? 'CoreLive had a problem. It is not your connection.'
            : 'Check your connection.'}{' '}
          Nothing was changed.{lastTry}
        </p>
      </div>
      {action}
    </div>
  )
}
