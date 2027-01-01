'use client'

import { useState } from 'react'

import { Button } from '@/components/ui/button'

import { AuthNotice } from './AuthNotice'
import { stopMacSignIn } from './macSignIn'
import { SignInHelp } from './SignInHelp'

/** A tab that is still here this long after `window.close()` was not closed. */
const CLOSE_NEEDS_MS = 300

/**
 * Says why a browser page of the Mac app's sign-in cannot go on, and what to do.
 * `/oauth/start` and `/oauth/callback` show it.
 * @param title - What did not work.
 * @param errorMessage - Why, and the next step.
 * @param onRetry - Tries again on this page, when that can help.
 * @param signInHref - Our own sign-in page, when it can take over.
 * @param state - The sign-in that the Mac app waits for. With it, the way back tells the app that it is over.
 * @example <OAuthError title="Sign-in did not work" errorMessage="Go back to CoreLive and start again." />
 */
export function OAuthError({
  title,
  errorMessage,
  onRetry,
  signInHref,
  state,
}: {
  title: string
  errorMessage: string
  onRetry?: () => void
  signInHref?: string
  state?: string
}) {
  const [isStillOpen, setIsStillOpen] = useState(false)

  return (
    <AuthNotice
      title={title}
      actions={
        <>
          {onRetry && (
            <Button type="button" onClick={onRetry}>
              Try again
            </Button>
          )}
          {signInHref && (
            <Button asChild>
              <a href={signInHref}>Sign in here</a>
            </Button>
          )}
          <Button
            asChild
            variant={onRetry || signInHref ? 'outline' : 'default'}
          >
            {/* macOS brings the app to the front. With a sign-in, its window hears that the browser has stopped it.
                Without one the app itself does nothing for this link. Any other link opens LiveEditor, which
                closes the sign-in window. */}
            <a
              href={
                state === undefined
                  ? 'corelive://oauth/open'
                  : stopMacSignIn(state)
              }
            >
              Back to CoreLive
            </a>
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              window.close()
              setTimeout(() => setIsStillOpen(true), CLOSE_NEEDS_MS)
            }}
          >
            Close this tab
          </Button>
        </>
      }
      note={
        <>
          <p role="status" className={isStillOpen ? 'mb-2' : undefined}>
            {isStillOpen
              ? 'Your browser keeps this tab open. You can close it yourself.'
              : null}
          </p>
          <SignInHelp topic="browser" />
        </>
      }
    >
      <p role="alert">{errorMessage}</p>
    </AuthNotice>
  )
}
