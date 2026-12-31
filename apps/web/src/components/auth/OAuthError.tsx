'use client'

import { useState } from 'react'

import { MessageCard } from '@/components/MessageCard'
import { Button } from '@/components/ui/button'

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
 * @example <OAuthError title="Sign-in did not work" errorMessage="Go back to CoreLive and start again." />
 */
export function OAuthError({
  title,
  errorMessage,
  onRetry,
  signInHref,
}: {
  title: string
  errorMessage: string
  onRetry?: () => void
  signInHref?: string
}) {
  const [isStillOpen, setIsStillOpen] = useState(false)

  return (
    <MessageCard
      title={title}
      product="CoreLive"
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
            {/* macOS brings the app to the front, and the app itself does nothing for this link. Any other link
                opens LiveEditor, which closes the sign-in window. */}
            <a href="corelive://oauth/open">Open CoreLive</a>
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
    </MessageCard>
  )
}
