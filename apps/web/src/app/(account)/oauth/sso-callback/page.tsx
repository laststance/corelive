'use client'

import { AuthenticateWithRedirectCallback } from '@clerk/nextjs'
import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'

import { SignInProgress } from '@/components/auth/SignInProgress'

/**
 * Lets Clerk finish the answer of Google, between `/oauth/start` and `/oauth/callback`.
 * Clerk's component reads the answer and goes on to the address below.
 * @example <SSOCallbackContent />
 */
const SSOCallbackContent = function SSOCallbackContent() {
  const state = useSearchParams().get('state')
  const nextUrl = `/oauth/callback?state=${encodeURIComponent(state || '')}`

  return (
    <>
      <SignInProgress />
      <AuthenticateWithRedirectCallback
        signInForceRedirectUrl={nextUrl}
        signUpForceRedirectUrl={nextUrl}
      />
    </>
  )
}

/**
 * `/oauth/sso-callback`, the second of three browser pages for a sign-in from the Mac app.
 * @example
 * // Clerk opens /oauth/sso-callback?state=xxx after Google.
 */
const SSOCallbackPage = function SSOCallbackPage() {
  return (
    <Suspense fallback={<SignInProgress />}>
      <SSOCallbackContent />
    </Suspense>
  )
}

export default SSOCallbackPage
