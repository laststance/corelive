import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'

import { OAuthError } from './OAuthError'

// Value: protects=the way back to the Mac app after a failed sign-in is one press; fails_when=the page only says "Go back to CoreLive"; no_claim=that the app is installed; its DeepLinkManager ignores this path.
test('a sign-in that cannot go on has a button that opens the Mac app', () => {
  // Act
  render(
    <OAuthError
      title="Sign-in did not work"
      errorMessage="Go back to CoreLive and start again."
    />,
  )

  // Assert
  expect(
    screen.getByRole('link', { name: 'Back to CoreLive' }),
  ).toHaveAttribute('href', 'corelive://oauth/open')
})

// Value: protects=the window of the Mac app does not wait for a sign-in that is over; fails_when=the way back does not name the sign-in, or names an error that the app does not know; no_claim=what the app does with the link (OAuthManager.test.ts).
test('the way back tells the Mac app which sign-in was stopped', () => {
  // Act
  render(
    <OAuthError
      title="Sign-in did not work"
      errorMessage="The sign-in was stopped or refused."
      state="state_123"
    />,
  )

  // Assert
  expect(
    screen.getByRole('link', { name: 'Back to CoreLive' }),
  ).toHaveAttribute(
    'href',
    'corelive://oauth/callback?state=state_123&error=access_denied',
  )
})
