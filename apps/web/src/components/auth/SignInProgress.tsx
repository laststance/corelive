'use client'

import { useState, type ReactNode } from 'react'

import { MessageCard } from '@/components/MessageCard'
import { Button } from '@/components/ui/button'
import { useInitialEffect } from '@/hooks/use-initial-effect'

import { SignInHelp } from './SignInHelp'

/** After this time something is in the way, most often a blocked script. */
const SLOW_AFTER_MS = 12_000

/**
 * A step of the sign-in that goes on by itself, and that says so when it does not.
 * The three browser pages of the Mac app's sign-in show it, so that they look like one.
 * @param title - What happens now.
 * @param children - What comes next, or a way out.
 * @example <SignInProgress title="Signing you in…">CoreLive opens in a moment.</SignInProgress>
 */
export function SignInProgress({
  title = 'Signing you in…',
  children,
}: {
  title?: string
  children?: ReactNode
}) {
  const [isSlow, setIsSlow] = useState(false)
  useInitialEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_AFTER_MS)
    return (): void => clearTimeout(timer)
  })

  if (isSlow)
    return (
      <MessageCard
        title="This takes longer than usual"
        product="CoreLive"
        note={<SignInHelp topic="browser" />}
        actions={
          <Button type="button" onClick={() => window.location.reload()}>
            Reload the page
          </Button>
        }
      >
        <p role="status">
          Check your connection. A blocker in the browser can stop the sign-in
          too, so allow this site there.
        </p>
        {children ? <div className="space-y-2">{children}</div> : null}
      </MessageCard>
    )
  return (
    <MessageCard title={title} product="CoreLive">
      <div role="status" className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-1 size-4 shrink-0 rounded-full border-2 border-border border-t-primary motion-safe:animate-spin"
        />
        <div className="min-w-0 space-y-2">
          {children ?? 'This takes a moment.'}
        </div>
      </div>
    </MessageCard>
  )
}
