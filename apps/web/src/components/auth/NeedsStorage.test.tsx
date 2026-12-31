import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { NeedsStorage } from './NeedsStorage'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// Value: protects=knowing why nobody can sign in; fails_when=the form waits for ever in a browser that blocks cookies and site data; no_claim=what Clerk does there, which browser QA covers.
test('a browser that denies its storage gets the reason instead of the form', () => {
  // Arrange
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  })

  // Act
  render(<NeedsStorage>Sign-in form</NeedsStorage>)

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This browser blocks cookies and site data, and CoreLive needs them to sign you in. Allow them for this site, then reload the page.',
  )
  expect(screen.queryByText('Sign-in form')).toBeNull()
})

test('with storage the form shows', () => {
  // Arrange / Act
  render(<NeedsStorage>Sign-in form</NeedsStorage>)

  // Assert
  expect(screen.getByText('Sign-in form')).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
})
