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
  expect(screen.getByRole('link', { name: 'Open CoreLive' })).toHaveAttribute(
    'href',
    'corelive://oauth/open',
  )
})
