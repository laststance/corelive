'use client'

import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { useInitialEffect } from '@/hooks/use-initial-effect'

import { AuthNotice } from './AuthNotice'
import { isProofAsked } from './isProofAsked'
import { SignInHelp } from './SignInHelp'

/** After this time something is in the way, most often a blocked script. */
const SLOW_AFTER_S = 12

/**
 * A step of the sign-in that goes on by itself, and that says so when it does not.
 * The three browser pages of the Mac app's sign-in show it, so that they look like one.
 * @param title - What happens now.
 * @param children - What comes next, or a way out.
 * @param check - The place for Clerk's check for a person. It stays where it is while the words around it change,
 * because nobody can answer a check that is drawn anew, and answering takes as long as it takes.
 * @example <SignInProgress title="Signing you in…">CoreLive opens in a moment.</SignInProgress>
 */
export function SignInProgress({
  title = 'Signing you in…',
  children,
  check,
}: {
  title?: string
  children?: ReactNode
  check?: ReactNode
}) {
  const [waited, setWaited] = useState(0)
  const [isAsked, setIsAsked] = useState(false)
  useInitialEffect(() => {
    const clock = setInterval(() => {
      const isAskedNow = isProofAsked()
      setIsAsked(isAskedNow)
      if (!isAskedNow) setWaited((seconds) => seconds + 1)
    }, 1_000)
    return (): void => clearInterval(clock)
  })
  const isSlow = waited >= SLOW_AFTER_S && !isAsked

  return (
    <AuthNotice
      title={isSlow ? 'This takes longer than usual' : title}
      note={isSlow ? <SignInHelp topic="browser" /> : undefined}
      actions={
        isSlow ? (
          <Button type="button" onClick={() => window.location.reload()}>
            Reload the page
          </Button>
        ) : undefined
      }
    >
      {isSlow ? (
        <div className="space-y-3">
          <p role="status">
            Check your connection. A blocker in the browser can stop the sign-in
            too, so allow this site there.
          </p>
          {children ? <div className="space-y-2">{children}</div> : null}
        </div>
      ) : (
        <div role="status" className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-1 size-4 shrink-0 rounded-full border-2 border-border border-t-primary motion-safe:animate-spin"
          />
          <div className="min-w-0 space-y-2">
            {isAsked
              ? 'Answer the question below, and it goes on by itself.'
              : (children ?? 'This takes a moment.')}
          </div>
        </div>
      )}
      {check}
    </AuthNotice>
  )
}
