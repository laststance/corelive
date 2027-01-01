'use client'

import { useUser } from '@clerk/nextjs'
import { useSearchParams } from 'next/navigation'
import { Suspense, useRef, useState } from 'react'
import { match } from 'ts-pattern'

import { AuthNotice } from '@/components/auth/AuthNotice'
import { isStoppedByChoice } from '@/components/auth/describeSignInError'
import { OAuthError } from '@/components/auth/OAuthError'
import { SignInHelp } from '@/components/auth/SignInHelp'
import { SignInProgress } from '@/components/auth/SignInProgress'
import { Button } from '@/components/ui/button'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { log } from '@/lib/logger'

/**
 * OAuth Callback Page - Browser-to-Electron Bridge with Sign-In Token
 *
 * This page is loaded in the system browser after Clerk completes OAuth.
 * It fetches a sign-in token and passes it to Electron via deep link.
 *
 * Flow:
 * 1. User completes OAuth in browser → Clerk creates session in browser
 * 2. This page calls /api/oauth/create-signin-token to get a one-time token
 * 3. Token is passed to Electron via deep link: corelive://oauth/callback?token=xxx
 * 4. Electron WebView uses token with signIn.create({ strategy: 'ticket', ticket: token })
 * 5. WebView now has its own authenticated session
 *
 * Why is this needed?
 * - Google OAuth blocks WebView authentication (403: disallowed_useragent)
 * - Clerk session in browser cannot be shared with Electron WebView (separate cookie storage)
 * - Sign-in tokens allow creating a new session in the WebView
 */

type CallbackStatus =
  | 'loading'
  | 'creating-token'
  | 'redirecting'
  | 'success'
  | 'error'
  | 'return-error'

/** Says why the page could not hand the sign-in over. The browser's own words for a lost request are for programmers.
 * @example describeReturnFailure(new TypeError('Failed to fetch')) // => 'There was no answer. Check your connection, then try again.'
 */
function describeReturnFailure(failure: unknown): string {
  if (failure instanceof TypeError)
    return 'There was no answer. Check your connection, then try again.'
  return failure instanceof Error
    ? failure.message
    : 'You are signed in, but CoreLive did not open yet. Please try again.'
}

/**
 * Requests a fresh native sign-in ticket for the automatic callback or explicit browser retry.
 * Keeps the short-lived return URL out of DOM attributes and logs.
 * @param state - The native OAuth attempt that must receive this ticket.
 * @returns A private state-bound URL and local deadlines for a synchronous native return.
 * @throws When the server cannot issue a usable sign-in ticket.
 * @example const returnUrl = await requestDesktopReturn('pending-oauth-state')
 */
async function requestDesktopReturn(
  state: string,
): Promise<{ url: string; validUntil: number; wallClockDeadline: number }> {
  // Count network time against the ticket lifetime without comparing different machines' clocks.
  const requestedAt = performance.now()
  const requestedAtWallClock = Date.now()
  const response = await fetch('/api/oauth/create-signin-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  })
  // Keep issuance failures visible as recoverable browser errors.
  if (!response.ok) {
    // An expired browser session needs a new sign-in, not repeated ticket requests.
    if (response.status === 401) {
      throw new Error(
        'This browser is not signed in. Sign in here, and CoreLive opens by itself. Or start the sign-in again from CoreLive.',
        { cause: 401 },
      )
    }
    throw new Error(
      'You are signed in, but CoreLive did not open yet. Please try again.',
    )
  }
  const payload: unknown = await response.json().catch(() => null)
  if (!payload || typeof payload !== 'object') {
    throw new Error(
      'You are signed in, but CoreLive did not open yet. Please try again.',
    )
  }
  const token = 'token' in payload ? payload.token : undefined
  const expiresInSeconds =
    'expiresInSeconds' in payload ? payload.expiresInSeconds : undefined
  // Reject malformed tickets before attempting the custom protocol.
  if (
    typeof token !== 'string' ||
    token === '' ||
    typeof expiresInSeconds !== 'number' ||
    !Number.isFinite(expiresInSeconds) ||
    expiresInSeconds <= 0 ||
    expiresInSeconds > 60
  ) {
    throw new Error(
      'You are signed in, but CoreLive did not open yet. Please try again.',
    )
  }
  const validUntil = requestedAt + expiresInSeconds * 1000
  // macOS browsers can pause the monotonic clock during sleep; either local clock may expire the ticket.
  const wallClockDeadline = requestedAtWallClock + expiresInSeconds * 1000
  // A very slow request can consume the ticket before it is safe to return to the app.
  if (
    validUntil <= performance.now() + 5000 ||
    wallClockDeadline <= Date.now() + 5000
  ) {
    throw new Error('That took too long. Please try again.')
  }
  // Desktop sign-in requires a short-lived ticket bound to the pending native OAuth attempt.
  return {
    // eslint-disable-next-line browser-security/no-credentials-in-query-params -- State-bound Clerk ticket is consumed only by the app's custom protocol.
    url: `corelive://oauth/callback?state=${encodeURIComponent(state)}&token=${encodeURIComponent(token)}`,
    validUntil,
    wallClockDeadline,
  }
}

const OAuthCallbackContent = function OAuthCallbackContent() {
  const searchParams = useSearchParams()
  const email = useUser().user?.emailAddresses[0]?.emailAddress
  const state = searchParams.get('state')
  const error = searchParams.get('error')
  const errorDescription = searchParams.get('error_description')
  const [status, setStatus] = useState<CallbackStatus>('loading')
  const [errorMessage, setErrorMessage] = useState<string>('')
  const [returnRefreshed, setReturnRefreshed] = useState(false)
  const recoveryContent = useRef<HTMLDivElement>(null)
  const preparedReturn = useRef<Awaited<
    ReturnType<typeof requestDesktopReturn>
  > | null>(null)

  // Restore keyboard position after a retry replaces the loading state.
  useCycleEffect(() => {
    if (
      status === 'return-error' ||
      (status === 'success' && returnRefreshed)
    ) {
      recoveryContent.current
        ?.querySelector<HTMLButtonElement>('button')
        ?.focus()
    }
  }, [status, returnRefreshed])

  useCycleEffect(() => {
    let isMounted = true
    let redirectTimer: number | undefined
    let successTimer: number | undefined

    // Handle OAuth error from Clerk
    if (error) {
      setStatus('error')
      log.error('The sign-in came back with an error:', {
        error,
        errorDescription,
      })
      setErrorMessage(
        // A screen reader hears this sentence and not the title, so it has to say what came of it.
        `${isStoppedByChoice(error) ? 'Nobody was signed in.' : 'The sign-in was refused.'} ${state ? 'You can try it here once more, or go back to CoreLive.' : 'Go back to CoreLive, and start it there once more.'}`,
      )
      return
    }

    // Validate required parameters
    if (!state) {
      setStatus('error')
      setErrorMessage(
        'This sign-in link is not complete. Go back to CoreLive and open the browser from there again.',
      )
      return
    }

    // Fetch sign-in token and redirect to Electron
    const createTokenAndRedirect = async (): Promise<void> => {
      try {
        if (!isMounted) return

        setStatus('creating-token')

        const desktopReturn = await requestDesktopReturn(state)

        if (!isMounted) return

        preparedReturn.current = desktopReturn
        setStatus('redirecting')

        // Redirect to Electron app via deep link
        // Small delay to show UI update
        redirectTimer = window.setTimeout(() => {
          window.location.assign(desktopReturn.url)
        }, 100)

        // After a short delay, show success message
        // (User may need to manually return to app if deep link doesn't auto-focus)
        successTimer = window.setTimeout(() => {
          if (!isMounted) return
          setStatus('success')
        }, 2000)
      } catch (err) {
        if (!isMounted) return

        console.error('OAuth callback error:', err)
        setStatus(
          err instanceof Error && err.cause === 401 ? 'error' : 'return-error',
        )
        setErrorMessage(describeReturnFailure(err))
      }
    }

    void createTokenAndRedirect()

    return (): void => {
      isMounted = false
      if (redirectTimer !== undefined) window.clearTimeout(redirectTimer)
      if (successTimer !== undefined) window.clearTimeout(successTimer)
    }
  }, [state, error, errorDescription])

  // External-protocol navigation must happen directly inside the click gesture.
  const reopenDesktopApp = (): void => {
    if (!state) return
    const desktopReturn = preparedReturn.current
    // A still-valid ticket avoids awaiting network work before native navigation.
    if (
      desktopReturn &&
      desktopReturn.validUntil > performance.now() + 5000 &&
      desktopReturn.wallClockDeadline > Date.now() + 5000
    ) {
      window.location.assign(desktopReturn.url)
      return
    }

    setStatus('creating-token')
    // An expired ticket needs another explicit click after its replacement is ready.
    void requestDesktopReturn(state)
      .then((freshReturn) => {
        preparedReturn.current = freshReturn
        setReturnRefreshed(true)
        setStatus('success')
      })
      .catch((retryError: unknown) => {
        setErrorMessage(describeReturnFailure(retryError))
        setStatus(
          retryError instanceof Error && retryError.cause === 401
            ? 'error'
            : 'return-error',
        )
      })
  }

  return (
    // A failure announces itself; read out by both, it would be heard twice.
    <div
      ref={recoveryContent}
      aria-live={
        status === 'error' || status === 'return-error' ? 'off' : 'polite'
      }
    >
      {match(status)
        .with('loading', 'creating-token', () => <SignInProgress />)
        .with('redirecting', () => (
          <SignInProgress title="Opening CoreLive…">
            Allow your browser to open CoreLive if it asks.
          </SignInProgress>
        ))
        .with('success', () => (
          <AuthNotice
            title="You are signed in"
            note={<SignInHelp topic="browser" />}
            actions={
              <Button type="button" onClick={reopenDesktopApp}>
                Open CoreLive
              </Button>
            }
          >
            <p className="text-foreground">
              {returnRefreshed
                ? 'It is ready again. Press Open CoreLive.'
                : 'CoreLive should be open now. If it did not open, press the button.'}
            </p>
            <p>
              Is this Mac new for your account? Then press{' '}
              <span className="font-medium text-foreground">
                Connect this Mac
              </span>{' '}
              in CoreLive, in Settings{'\u00a0'}▸{'\u00a0'}Account. Nothing is
              sent before that.
            </p>
            {email ? (
              <p className="wrap-anywhere">
                This browser uses the account{' '}
                <span className="font-medium text-foreground">{email}</span>. If
                it is not yours, press{' '}
                <span className="font-medium text-foreground">Not now</span> or{' '}
                <span className="font-medium text-foreground">Sign out</span>{' '}
                there.
              </p>
            ) : null}
          </AuthNotice>
        ))
        .with('error', 'return-error', (failure) => (
          <OAuthError
            title={
              failure === 'return-error'
                ? 'Could not return to CoreLive'
                : // The window of the Mac app calls it the same.
                  error && isStoppedByChoice(error)
                  ? 'Sign-in stopped'
                  : 'Sign-in did not work'
            }
            errorMessage={errorMessage}
            onRetry={failure === 'return-error' ? reopenDesktopApp : undefined}
            // A sign-in that is missing, over or refused can begin again right here; it comes back to this page.
            signInHref={
              failure === 'error' && state
                ? `/login?redirect_url=${encodeURIComponent(`/oauth/callback?state=${encodeURIComponent(state)}`)}`
                : undefined
            }
            state={failure === 'error' && state ? state : undefined}
          />
        ))
        .exhaustive()}
    </div>
  )
}

/**
 * OAuth Callback Page with Suspense wrapper.
 *
 * useSearchParams() requires Suspense boundary in Next.js App Router.
 */
const OAuthCallbackPage = function OAuthCallbackPage() {
  return (
    <Suspense fallback={<SignInProgress />}>
      <OAuthCallbackContent />
    </Suspense>
  )
}

export default OAuthCallbackPage
