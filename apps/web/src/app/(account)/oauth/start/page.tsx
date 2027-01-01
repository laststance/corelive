'use client'

import { useClerk, useUser } from '@clerk/nextjs'
import { useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'

import { AuthFrame } from '@/components/auth/AuthFrame'
import { AuthNotice } from '@/components/auth/AuthNotice'
import { AuthForm } from '@/components/auth/AuthPage'
import { stopMacSignIn } from '@/components/auth/macSignIn'
import { NeedsStorage } from '@/components/auth/NeedsStorage'
import { OAuthError } from '@/components/auth/OAuthError'
import { SignInHelp } from '@/components/auth/SignInHelp'
import { SignInProgress } from '@/components/auth/SignInProgress'
import { Button } from '@/components/ui/button'
import { log } from '@/lib/logger'

/**
 * OAuth Start Page - System Browser Entry Point for the sign-in of the Mac app
 *
 * The Mac app opens this page in the system browser when somebody presses "Continue in your browser",
 * because Google refuses to sign in inside of an app.
 *
 * Flow:
 * 1. The Mac app opens: https://corelive.app/oauth/start?provider=google&state=xxx
 * 2. This page shows our sign-in form, or asks whether the account of this browser is the right one
 * 3. Google sends people back to /oauth/sso-callback first, so that Clerk can finish the browser session
 * 4. Both ways end at /oauth/callback, which creates the one-time sign-in token for the Mac app
 * 5. /oauth/callback opens the corelive:// link
 */

/** The link of the Mac app carries everything; without it only the app can start again. */
const INCOMPLETE_LINK =
  'This sign-in link is not complete. Go back to CoreLive and open the browser from there again.'

/** Browser callback route that hosts Clerk's redirect callback component. */
const OAUTH_CALLBACK_ROUTE = '/oauth/sso-callback'

/** Final route that creates the one-time Electron sign-in token. */
const OAUTH_COMPLETE_ROUTE = '/oauth/callback'

/** Stands there until it is known whether this browser is signed in. Nobody is being signed in yet. */
const OPENING = <SignInProgress title="Opening the sign-in…" />

const OAuthStartContent = function OAuthStartContent() {
  const searchParams = useSearchParams()
  const { isLoaded, user } = useUser()
  /** Clerk knows nobody for a moment at the end of a sign-in, and the form has to stay until it has led on. */
  const [hasLoaded, setHasLoaded] = useState(false)
  if (isLoaded && !hasLoaded) setHasLoaded(true)
  /** Who signs in with the form of this page is not asked whether that was right. Another tab can sign somebody in
   * too, and that account nobody has chosen for the Mac. */
  const [isSignedInHere, setIsSignedInHere] = useState(false)
  /** The browser lets its account go, or could not. Until it is gone the question stays. */
  const [isChanging, setIsChanging] = useState(false)

  const provider = searchParams.get('provider')
  const state = searchParams.get('state')
  if (!state || !provider || !['google', 'github'].includes(provider))
    return (
      <OAuthError
        title="Sign-in did not start"
        errorMessage={INCOMPLETE_LINK}
      />
    )

  const completeUrl = `${OAUTH_COMPLETE_ROUTE}?state=${encodeURIComponent(state)}`
  if (!hasLoaded) return OPENING
  if ((user && !isSignedInHere) || isChanging)
    return (
      <KnownAccount
        email={user?.emailAddresses[0]?.emailAddress}
        completeUrl={completeUrl}
        state={state}
        onChange={setIsChanging}
      />
    )
  return (
    <AuthFrame>
      <NeedsStorage>
        <AuthForm
          flow="sign-in"
          nextPath={completeUrl}
          query={`?${new URLSearchParams({ redirect_url: completeUrl }).toString()}`}
          googleReturn={`${OAUTH_CALLBACK_ROUTE}?state=${encodeURIComponent(state)}`}
          onSignedIn={() => setIsSignedInHere(true)}
        />
      </NeedsStorage>
    </AuthFrame>
  )
}

/**
 * Asks whether the Mac should use the account that this browser is signed in to, before anything is handed over.
 * @param email - The address of that account.
 * @param completeUrl - The page that hands the sign-in over to the Mac app.
 * @param state - The sign-in that the Mac app waits for.
 * @param onChange - Hears that the browser begins to let the account go, and that it is gone.
 * @example <KnownAccount email="hana@example.com" completeUrl="/oauth/callback?state=x" state="x" onChange={setIsChanging} />
 */
function KnownAccount({
  email,
  completeUrl,
  state,
  onChange,
}: {
  email: string | undefined
  completeUrl: string
  state: string
  onChange: (isChanging: boolean) => void
}) {
  const clerk = useClerk()
  const [progress, setProgress] = useState<'idle' | 'leaving' | 'failed'>(
    'idle',
  )
  const changeAccount = async (): Promise<void> => {
    if (progress === 'leaving') return
    onChange(true)
    setProgress('leaving')
    try {
      // With a function of ours Clerk does not go to the start page afterwards.
      await clerk.signOut(() => undefined)
      // Clerk reports no error when its request got lost.
      if (clerk.client?.signedInSessions.length) throw new Error('No answer')
      onChange(false)
    } catch (error) {
      log.error('The browser could not sign out:', error)
      setProgress('failed')
    }
  }
  return (
    <AuthNotice
      title="Use this account on your Mac?"
      note={<SignInHelp topic="browser" />}
      actions={
        <>
          <Button
            type="button"
            autoFocus
            aria-disabled={progress === 'leaving'}
            onClick={() => {
              // The account is on its way out.
              if (progress !== 'leaving') window.location.replace(completeUrl)
            }}
          >
            Continue
          </Button>
          <Button
            type="button"
            variant="outline"
            aria-disabled={progress === 'leaving'}
            onClick={() => void changeAccount()}
          >
            {progress === 'leaving' ? 'Signing out…' : 'Use another account'}
          </Button>
          <Button asChild variant="ghost">
            <a href={stopMacSignIn(state)}>Cancel</a>
          </Button>
        </>
      }
    >
      {email ? (
        <p className="font-medium wrap-anywhere text-foreground">{email}</p>
      ) : null}
      <p className="text-foreground">
        A Mac stays with the first account that you connect it with. It sends
        nothing to another one while the first one exists.
      </p>
      <p>To use another account, you sign out here first.</p>
      {progress === 'failed' ? (
        <p role="alert" className="text-destructive">
          Signing out did not work. Check your connection, then try again.
        </p>
      ) : null}
    </AuthNotice>
  )
}

/**
 * OAuth Start Page with Suspense wrapper.
 *
 * useSearchParams() requires Suspense boundary in Next.js App Router.
 */
const OAuthStartPage = function OAuthStartPage() {
  return (
    <Suspense fallback={OPENING}>
      <OAuthStartContent />
    </Suspense>
  )
}

export default OAuthStartPage
