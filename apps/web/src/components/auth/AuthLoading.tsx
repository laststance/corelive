'use client'

import { ClerkFailed } from '@clerk/nextjs'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { cn } from '@/lib/utils'

import type { AuthFlow } from './authFlow'
import { useTabTitle } from './useTabTitle'

/** After this time a person wonders whether anything happens. */
const SLOW_AFTER_MS = 3_000
/** After this time nothing comes any more. */
const FAILED_AFTER_MS = 10_000

/**
 * Keeps the room of the form while Clerk loads, and says so when it does not load.
 * {@link AuthPage} shows it until Clerk knows whether somebody is signed in.
 * @param flow - Sets how many fields stand in for the form.
 * @param isLeaving - Somebody is signed in, and the next page is on its way.
 * @example <AuthLoading flow="sign-in" isLeaving={false} />
 */
export function AuthLoading({
  flow,
  isLeaving,
}: {
  flow: AuthFlow
  isLeaving: boolean
}) {
  const [progress, setProgress] = useState<'new' | 'slow' | 'failed'>('new')
  useTabTitle(isLeaving ? 'You are signed in' : null)
  useInitialEffect(() => {
    const timers = [
      setTimeout(
        () => setProgress((now) => (now === 'failed' ? now : 'slow')),
        SLOW_AFTER_MS,
      ),
      setTimeout(() => setProgress('failed'), FAILED_AFTER_MS),
    ]
    // Clerk itself retries for ten seconds; the browser reports a blocked script at once.
    const reportBlockedScript = ({ target }: Event): void => {
      if (target instanceof HTMLScriptElement && /clerk/i.test(target.src))
        setProgress('failed')
    }
    window.addEventListener('error', reportBlockedScript, true)
    return (): void => {
      timers.forEach(clearTimeout)
      window.removeEventListener('error', reportBlockedScript, true)
    }
  })

  if (isLeaving)
    return (
      <div role="status" className="space-y-3">
        <h1 className="type-h2 font-semibold">You are signed in</h1>
        <p className="type-body text-muted-foreground">Opening your page…</p>
        {progress === 'new' ? null : (
          <p className="type-body text-muted-foreground">
            This takes longer than usual.{' '}
            <a
              href="/home"
              className="rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Go to Dashboard
            </a>
          </p>
        )}
      </div>
    )
  if (progress === 'failed') return <AuthUnavailable />
  return (
    <>
      <p role="status" className="sr-only">
        {progress === 'slow'
          ? 'Still loading. This takes longer than usual.'
          : 'Loading the form…'}
      </p>
      <div aria-hidden="true">
        <Skeleton className="h-6 w-64" />
        <Skeleton
          className={cn('mt-2 h-10 w-full', flow === 'sign-up' && 'h-14')}
        />
        <Skeleton className="pointer-coarse:h-11 mt-8 h-9 w-full" />
        <div
          // The fields of the sign-up form have a line below them.
          className={cn('mt-20 space-y-8', flow === 'sign-up' && 'space-y-12')}
        >
          {(flow === 'sign-up'
            ? ['name', 'address', 'password']
            : ['name']
          ).map((field) => (
            <div key={field} className="space-y-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="pointer-coarse:h-11 h-9 w-full" />
            </div>
          ))}
          <Skeleton className="pointer-coarse:h-11 h-9 w-full" />
        </div>
        {progress === 'slow' ? (
          <p className="type-small mt-4 text-muted-foreground">
            This takes longer than usual…
          </p>
        ) : null}
      </div>
      <ClerkFailed>
        <ReportFailure onFailure={() => setProgress('failed')} />
      </ClerkFailed>
    </>
  )
}

/** Draws nothing. Clerk mounts its children when it has given up, and this passes the news on.
 * @example <ClerkFailed><ReportFailure onFailure={showReason} /></ClerkFailed>
 */
function ReportFailure({ onFailure }: { onFailure: () => void }) {
  useInitialEffect(() => {
    onFailure()
  })
  return null
}

/** Says why there is no form, and what helps.
 * @example <AuthUnavailable />
 */
function AuthUnavailable() {
  return (
    <div role="alert" data-auth-unavailable className="space-y-4">
      <div className="space-y-2">
        <h1 className="type-h2 font-semibold">The form could not load</h1>
        <p className="type-body text-muted-foreground">
          Check your connection. A blocker in the browser can stop it too, so
          allow this site there. Then reload the page.
        </p>
      </div>
      <Button type="button" onClick={() => window.location.reload()}>
        Reload the page
      </Button>
    </div>
  )
}
