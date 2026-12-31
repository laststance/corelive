import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import OAuthStartPage from './page'

const mockAuthenticateWithRedirect = vi.fn()
const clerkState = vi.hoisted(() => ({
  user: null as { id: string } | null,
}))

vi.mock('@clerk/nextjs', () => ({
  useClerk: () => ({
    client: {
      signIn: {
        authenticateWithRedirect: mockAuthenticateWithRedirect,
      },
    },
  }),
  useUser: () => ({
    isLoaded: true,
    user: clerkState.user,
  }),
}))

const link = vi.hoisted(() => {
  const link: { query: Record<string, string> } = {
    query: { provider: 'google', state: 'state_123' },
  }
  return link
})
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(link.query),
}))

describe('OAuthStartPage', () => {
  beforeEach(() => {
    clerkState.user = null
    link.query = { provider: 'google', state: 'state_123' }
    mockAuthenticateWithRedirect.mockReset()
    mockAuthenticateWithRedirect.mockResolvedValue(undefined)
  })

  test('starts Google OAuth using Clerk redirect flow', async () => {
    render(
      <StrictMode>
        <OAuthStartPage />
      </StrictMode>,
    )

    await waitFor(() => {
      expect(mockAuthenticateWithRedirect).toHaveBeenCalledWith({
        strategy: 'oauth_google',
        redirectUrl: '/oauth/sso-callback?state=state_123',
        redirectUrlComplete: '/oauth/callback?state=state_123',
      })
    })
    expect(mockAuthenticateWithRedirect).toHaveBeenCalledTimes(1)
  })

  test('continues directly to the callback page when the browser is already signed in', async () => {
    clerkState.user = { id: 'user_123' }
    const replaceSpy = vi
      .spyOn(window.location, 'replace')
      .mockImplementation(() => undefined)

    render(<OAuthStartPage />)

    await waitFor(() => {
      expect(replaceSpy).toHaveBeenCalledWith('/oauth/callback?state=state_123')
    })
    expect(mockAuthenticateWithRedirect).not.toHaveBeenCalled()

    replaceSpy.mockRestore()
  })

  // Value: protects=a person with a password is not sent to Google for ever; fails_when=Back on Google's page starts Google again; no_claim=the sign-in page itself.
  test('asks how to sign in when someone comes back from Google', async () => {
    // Arrange: the browser reports that Back opened this page.
    const entries = vi
      .spyOn(performance, 'getEntriesByType')
      .mockReturnValue([
        Object.assign(Object.create(null), { type: 'back_forward' }),
      ])

    // Act
    render(<OAuthStartPage />)

    // Assert
    expect(
      await screen.findByRole('heading', {
        name: 'How do you want to sign in?',
      }),
    ).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Use email and password' }),
    ).toHaveAttribute(
      'href',
      '/login?redirect_url=%2Foauth%2Fcallback%3Fstate%3Dstate_123',
    )
    expect(mockAuthenticateWithRedirect).not.toHaveBeenCalled()

    // Act
    fireEvent.click(
      screen.getByRole('button', { name: 'Continue with Google' }),
    )

    // Assert
    await waitFor(() => {
      expect(mockAuthenticateWithRedirect).toHaveBeenCalledTimes(1)
    })
    entries.mockRestore()
  })

  test.each([
    ['no provider', { state: 'state_123' }],
    ['no state', { provider: 'google' }],
  ])(
    'a link with %s sends the person back to the Mac app',
    async (_, query) => {
      // Arrange
      link.query = query

      // Act
      render(<OAuthStartPage />)

      // Assert
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'This sign-in link is not complete. Go back to CoreLive and press “Continue in your browser” again.',
      )
      expect(mockAuthenticateWithRedirect).not.toHaveBeenCalled()
    },
  )
})
