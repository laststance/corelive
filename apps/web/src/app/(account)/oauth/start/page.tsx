'use client'

import { useClerk, useUser } from '@clerk/nextjs'
import type { OAuthStrategy } from '@clerk/nextjs/types'
import { useSearchParams } from 'next/navigation'
import { Suspense, useRef, useState } from 'react'
import { match } from 'ts-pattern'

import { OAuthError } from '@/components/auth/OAuthError'
import { SignInProgress } from '@/components/auth/SignInProgress'
import { MessageCard } from '@/components/MessageCard'
import { Button } from '@/components/ui/button'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useInitialEffect } from '@/hooks/use-initial-effect'

/**
 * OAuth Start Page - System Browser Entry Point for Electron OAuth
 *
 * This page is opened in the system browser by Electron when the user
 * clicks "Continue with Google/GitHub" in the desktop app.
 *
 * Flow:
 * 1. Electron opens: https://corelive.app/oauth/start?provider=google&state=xxx
 * 2. This page uses Clerk's authenticateWithRedirect() to start OAuth
 * 3. Clerk redirects to OAuth provider (Google/GitHub)
 * 4. Provider redirects back to Clerk
 * 5. Clerk redirects to /oauth/sso-callback first so Clerk can finalize the browser session
 * 6. Clerk then redirects to /oauth/callback to create the one-time Electron sign-in token
 * 7. /oauth/callback page redirects to corelive:// deep link
 *
 * Why is this needed?
 * - Google OAuth blocks WebView authentication (403: disallowed_useragent)
 * - Clerk doesn't expose a direct /v1/oauth_authorize endpoint
 * - We need to use Clerk's SDK to initiate the OAuth flow properly
 */

type StartStatus = 'loading' | 'starting' | 'choosing' | 'error'

/** The link of the Mac app carries everything; without it only the app can start again. */
const INCOMPLETE_LINK =
  'This sign-in link is not complete. Go back to CoreLive and press “Continue in your browser” again.'

/** Browser callback route that hosts Clerk's redirect callback component. */
const OAUTH_CALLBACK_ROUTE = '/oauth/sso-callback'

/** Final route that creates the one-time Electron sign-in token. */
const OAUTH_COMPLETE_ROUTE = '/oauth/callback'

const OAuthStartContent = function OAuthStartContent() {
  const searchParams = useSearchParams()
  const { client } = useClerk()
  const { isLoaded: isUserLoaded, user } = useUser()
  const [status, setStatus] = useState<StartStatus>('loading')
  const [errorMessage, setErrorMessage] = useState<string>('')
  const hasStartedOAuth = useRef(false)
  const [hasComeBack, setHasComeBack] = useState(cameBackToThisPage)

  const provider = searchParams.get('provider') as 'google' | 'github' | null
  const state = searchParams.get('state')

  useCycleEffect(() => {
    const signIn = client?.signIn

    // Wait for Clerk to load
    if (!signIn) return

    // Validate parameters
    if (!provider || !['google', 'github'].includes(provider)) {
      setStatus('error')
      setErrorMessage(INCOMPLETE_LINK)
      return
    }

    if (!state) {
      setStatus('error')
      setErrorMessage(INCOMPLETE_LINK)
      return
    }

    if (hasStartedOAuth.current) {
      return
    }
    // Someone who comes back from Google wants something else than Google.
    if (hasComeBack && !user) {
      setStatus('choosing')
      return
    }

    const oauthCompleteUrl = buildOAuthCompleteUrl(state)

    // If the browser already has a Clerk session, skip restarting OAuth and
    // continue straight to the token-creation bridge page.
    if (isUserLoaded && user) {
      hasStartedOAuth.current = true
      setStatus('starting')
      window.location.replace(oauthCompleteUrl)
      return
    }

    // Start OAuth flow
    const startOAuth = async (): Promise<void> => {
      setStatus('starting')
      hasStartedOAuth.current = true

      try {
        const strategy: OAuthStrategy = `oauth_${provider}`
        const redirectUrl = buildOAuthCallbackUrl(state)

        // Use Clerk's documented browser redirect flow for OAuth.
        // redirectUrl hosts <AuthenticateWithRedirectCallback />, while
        // redirectUrlComplete is our own page that bridges the browser
        // session into Electron using a one-time sign-in token.
        await signIn.authenticateWithRedirect({
          strategy,
          redirectUrl,
          redirectUrlComplete: oauthCompleteUrl,
        })
      } catch (err) {
        console.error('OAuth start error:', err)
        if (isAlreadySignedInError(err)) {
          window.location.replace(oauthCompleteUrl)
          return
        }
        setStatus('error')
        setErrorMessage(
          'Your browser could not reach the sign-in. Check your connection and start again in CoreLive, or sign in another way here.',
        )
      }
    }

    void startOAuth()
  }, [client, hasComeBack, isUserLoaded, provider, state, user])

  // The browser can bring the whole page back from memory, with "Opening Google…" still on it.
  useInitialEffect(() => {
    const showChoice = (event: PageTransitionEvent): void => {
      if (!event.persisted) return
      hasStartedOAuth.current = false
      setHasComeBack(true)
    }
    window.addEventListener('pageshow', showChoice)
    return (): void => window.removeEventListener('pageshow', showChoice)
  })

  const providerName = provider === 'github' ? 'GitHub' : 'Google'
  // Our own sign-in page also takes a password, and then goes on to the last page of this flow.
  const signInHref = state
    ? `/login?redirect_url=${encodeURIComponent(buildOAuthCompleteUrl(state))}`
    : undefined

  return match(status)
    .with('error', () => (
      <OAuthError
        title="Sign-in did not start"
        errorMessage={errorMessage}
        signInHref={signInHref}
      />
    ))
    .with('choosing', () => (
      <MessageCard
        title="How do you want to sign in?"
        product="CoreLive"
        actions={
          <>
            <Button type="button" onClick={() => setHasComeBack(false)}>
              Continue with {providerName}
            </Button>
            <Button asChild variant="outline">
              <a href={signInHref}>Use email and password</a>
            </Button>
          </>
        }
      >
        <p>CoreLive opens again when you are signed in.</p>
      </MessageCard>
    ))
    .otherwise(() => (
      <SignInProgress
        title={
          status === 'loading' ? 'Signing you in…' : `Opening ${providerName}…`
        }
      >
        <p>CoreLive opens again when you are signed in.</p>
        {signInHref && !user ? (
          <p>
            <a
              href={signInHref}
              className="pointer-coarse:min-h-11 inline-flex items-center rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Use email and password instead
            </a>
          </p>
        ) : null}
      </SignInProgress>
    ))
}

/** Whether the Back button of the browser opened this page.
 * @example cameBackToThisPage() // => true after Back on Google's page
 */
function cameBackToThisPage(): boolean {
  if (typeof window === 'undefined') return false
  const [entry] = performance.getEntriesByType('navigation')
  return entry !== undefined && 'type' in entry && entry.type === 'back_forward'
}

/**
 * Extracts a human-readable OAuth start error from Clerk failures.
 *
 * @param error - Unknown error returned by Clerk's redirect flow.
 * @returns
 * - A specific Clerk error message when present.
 * - A safe fallback message for unexpected failures.
 * @example
 * getOAuthStartErrorMessage({ errors: [{ longMessage: 'Redirect URL is invalid' }] })
 * // => 'Redirect URL is invalid'
 */
function getOAuthStartErrorMessage(error: unknown): string {
  const clerkError = error as {
    errors?: Array<{ longMessage?: string; message?: string }>
    message?: string
  }

  return (
    clerkError?.errors?.[0]?.longMessage ||
    clerkError?.errors?.[0]?.message ||
    clerkError?.message ||
    'Failed to start authentication. Please try again from the app.'
  )
}

/**
 * Returns whether Clerk rejected OAuth start because the browser session
 * already belongs to an authenticated user.
 *
 * @param error - Unknown Clerk redirect error.
 * @returns
 * - `true` when Clerk says the browser is already signed in.
 * - `false` for all other failures.
 * @example
 * isAlreadySignedInError({ errors: [{ message: \"You're already signed in.\" }] }) // => true
 */
function isAlreadySignedInError(error: unknown): boolean {
  const normalizedMessage = getOAuthStartErrorMessage(error).toLowerCase()
  return normalizedMessage.includes('already signed in')
}

/**
 * Builds the Clerk callback route that hosts `<AuthenticateWithRedirectCallback />`.
 *
 * @param state - OAuth state token that must survive the browser redirect.
 * @returns Path to the Clerk callback route.
 * @example
 * buildOAuthCallbackUrl('state_123') // => '/oauth/sso-callback?state=state_123'
 */
function buildOAuthCallbackUrl(state: string): string {
  return `${OAUTH_CALLBACK_ROUTE}?state=${encodeURIComponent(state)}`
}

/**
 * Builds the completion route that exchanges the browser session for an
 * Electron one-time sign-in token.
 *
 * @param state - OAuth state token that must be passed back to Electron.
 * @returns Path to the Electron bridge callback route.
 * @example
 * buildOAuthCompleteUrl('state_123') // => '/oauth/callback?state=state_123'
 */
function buildOAuthCompleteUrl(state: string): string {
  return `${OAUTH_COMPLETE_ROUTE}?state=${encodeURIComponent(state)}`
}

/**
 * OAuth Start Page with Suspense wrapper.
 *
 * useSearchParams() requires Suspense boundary in Next.js App Router.
 */
const OAuthStartPage = function OAuthStartPage() {
  return (
    <Suspense fallback={<SignInProgress />}>
      <OAuthStartContent />
    </Suspense>
  )
}

export default OAuthStartPage
