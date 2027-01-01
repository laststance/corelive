import { render } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import SSOCallbackPage from './page'

const clerk = vi.hoisted(() => ({
  callback: vi.fn(async () => Promise.resolve()),
}))
vi.mock('@clerk/nextjs', () => ({
  useClerk: () => ({ handleRedirectCallback: clerk.callback }),
}))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('state=a1'),
}))

// Value: protects=a sign-in from the Mac app that needs one more step comes back to the Mac app; fails_when=Clerk goes on with its own pages; no_claim=what Google answers.
test('a sign-in that is not finished goes on with our own pages and keeps its way back', () => {
  // Act
  render(<SSOCallbackPage />)

  // Assert
  const query = 'redirect_url=%2Foauth%2Fcallback%3Fstate%3Da1'
  expect(clerk.callback.mock.calls.at(-1)?.at(0)).toStrictEqual({
    signInForceRedirectUrl: '/oauth/callback?state=a1',
    signUpForceRedirectUrl: '/oauth/callback?state=a1',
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
})
