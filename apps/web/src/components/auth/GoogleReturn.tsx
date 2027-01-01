'use client'

import { useClerk } from '@clerk/nextjs'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { log } from '@/lib/logger'

import { AuthNotice } from './AuthNotice'
import { describeAuthError, UNKNOWN_REFUSAL } from './authReasons'
import { SignInHelp } from './SignInHelp'
import { SignInProgress } from './SignInProgress'

/**
 * Lets Clerk finish the answer of Google, and then leads on.
 *
 * Somebody who said no at Google gets back to the form that they came from, which says so. Somebody without an
 * account gets one here, or goes on to the username, and a step that only Clerk's form knows gets its own address.
 * Clerk's component for this page hears of a refused account and says nothing, so the same call is made here.
 * `/login/sso-callback`, `/sign-up/sso-callback` and `/oauth/sso-callback` render it.
 * @param nextPath - Where somebody goes after the sign-in.
 * @example <GoogleReturn nextPath="/home" />
 */
export function GoogleReturn({ nextPath }: { nextPath: string }) {
  const clerk = useClerk()
  const [refusal, setRefusal] = useState<string | null>(null)
  // Without these Clerk goes on with its own pages, from which no way leads back to this one.
  const query = new URLSearchParams({ redirect_url: nextPath }).toString()
  useInitialEffect(() => {
    clerk
      .handleRedirectCallback({
        signInForceRedirectUrl: nextPath,
        signUpForceRedirectUrl: nextPath,
        signInUrl: `/login?${query}`,
        signUpUrl: `/sign-up?${query}`,
        firstFactorUrl: `/login/factor-one?${query}`,
        secondFactorUrl: `/login/factor-two?${query}`,
        resetPasswordUrl: `/login/reset-password?${query}`,
        signInProtectCheckUrl: `/login/protect-check?${query}`,
        continueSignUpUrl: `/sign-up/continue?${query}`,
        verifyEmailAddressUrl: `/sign-up/verify-email-address?${query}`,
        signUpProtectCheckUrl: `/sign-up/protect-check?${query}`,
      })
      .catch((error: unknown) => {
        log.warn('The way back from Google did not work:', error)
        const text = describeAuthError(error)[0]?.text ?? UNKNOWN_REFUSAL
        // Nobody has typed anything here.
        setRefusal(
          text === UNKNOWN_REFUSAL
            ? 'The sign-in service refused it, and gave no reason that we know. Go back, and choose another way.'
            : text,
        )
      })
  })

  if (refusal !== null)
    return (
      <AuthNotice
        title="Google could not sign you in"
        note={<SignInHelp topic="sign-in" />}
        actions={
          <Button asChild>
            <a href={`/login?${query}`}>Back to the sign-in</a>
          </Button>
        }
      >
        <p role="alert">{refusal}</p>
      </AuthNotice>
    )
  return (
    // An account that Google has just begun is made here, and that can need the check for a person.
    <SignInProgress check={<div id="clerk-captcha" />} />
  )
}
