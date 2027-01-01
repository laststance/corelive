import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import OAuthStartPage from './page'

vi.mock('@/lib/logger', () => ({ log: { error: vi.fn(), warn: vi.fn() } }))

const clerkState = vi.hoisted(() => ({
  user: null as { emailAddresses: { emailAddress: string }[] } | null,
  authenticateWithRedirect: vi.fn(),
  signIn: {
    status: 'needs_identifier',
    firstFactorVerification: { error: null },
    password: vi.fn(),
    finalize: vi.fn(),
  },
  isLoaded: true,
  signOut: vi.fn(),
  sessions: [] as object[],
}))

vi.mock('@clerk/nextjs', () => ({
  ClerkFailed: () => null,
  useClerk: () => ({
    loaded: true,
    signOut: clerkState.signOut,
    client: {
      signedInSessions: clerkState.sessions,
      signIn: Object.assign(clerkState.signIn, {
        authenticateWithRedirect: clerkState.authenticateWithRedirect,
      }),
    },
  }),
  useSignIn: () => ({ signIn: clerkState.signIn }),
  useUser: () => ({
    isLoaded: clerkState.isLoaded,
    user: clerkState.user,
  }),
}))

const link = vi.hoisted(() => {
  const link: { query: Record<string, string> } = {
    query: { provider: 'google', state: 'state_123' },
  }
  return link
})
const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(link.query),
  usePathname: () => '/oauth/start',
  useRouter: () => router,
}))

describe('OAuthStartPage', () => {
  beforeEach(() => {
    clerkState.user = null
    clerkState.isLoaded = true
    clerkState.signIn.status = 'needs_identifier'
    router.push.mockReset()
    link.query = { provider: 'google', state: 'state_123' }
    clerkState.authenticateWithRedirect
      .mockReset()
      .mockImplementation(async () => {
        // Every real answer puts a new object into the one of Clerk.
        clerkState.signIn.firstFactorVerification = { error: null }
        return Promise.resolve({ error: null })
      })
    clerkState.sessions = []
    clerkState.signOut.mockReset().mockResolvedValue(undefined)
  })

  test('starts Google OAuth for the sign-in of the Mac app, once', async () => {
    // Arrange
    render(
      <StrictMode>
        <OAuthStartPage />
      </StrictMode>,
    )
    expect(clerkState.authenticateWithRedirect).not.toHaveBeenCalled()

    // Act
    fireEvent.click(
      screen.getByRole('button', { name: 'Continue with Google' }),
    )

    // Assert
    await waitFor(() => {
      expect(clerkState.authenticateWithRedirect).toHaveBeenCalledWith({
        strategy: 'oauth_google',
        redirectUrl: '/oauth/sso-callback?state=state_123',
        redirectUrlComplete: '/oauth/callback?state=state_123',
      })
    })
    expect(clerkState.authenticateWithRedirect).toHaveBeenCalledTimes(1)
  })

  // Value: protects=the Mac never gets an account that nobody chose; fails_when=the account of the browser is handed over at once; no_claim=the handing over itself.
  test('asks about the account of the browser, and continues directly to the callback page with a yes', async () => {
    // Arrange
    clerkState.user = { emailAddresses: [{ emailAddress: 'hana@example.com' }] }
    const replaceSpy = vi
      .spyOn(window.location, 'replace')
      .mockImplementation(() => undefined)
    render(<OAuthStartPage />)
    expect(screen.getByText('hana@example.com')).toBeVisible()
    expect(replaceSpy).not.toHaveBeenCalled()

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    // Assert
    expect(replaceSpy).toHaveBeenCalledExactlyOnceWith(
      '/oauth/callback?state=state_123',
    )
    expect(clerkState.authenticateWithRedirect).not.toHaveBeenCalled()
    replaceSpy.mockRestore()
  })

  test('another account signs the browser out first, and then asks for it', async () => {
    // Arrange
    clerkState.user = { emailAddresses: [{ emailAddress: 'hana@example.com' }] }
    clerkState.signOut.mockImplementation(async () => {
      clerkState.user = null
      return Promise.resolve()
    })
    render(<OAuthStartPage />)
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      'corelive://oauth/callback?state=state_123&error=access_denied',
    )

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Use another account' }))

    // Assert
    expect(
      await screen.findByRole('heading', {
        name: 'Sign in to CoreLive Dashboard',
      }),
    ).toBeVisible()
    expect(clerkState.signOut).toHaveBeenCalledTimes(1)
  })

  // Value: protects=whoever signs in here is led on, and not asked whether they meant it; fails_when=Clerk takes the person away for a moment at the end of a sign-in, and the page begins anew; no_claim=the handing over itself.
  test('the account that signs in with this form goes on to the Mac app at once', async () => {
    // Arrange
    const replaceSpy = vi
      .spyOn(window.location, 'replace')
      .mockImplementation(() => undefined)
    const page = render(<OAuthStartPage />)
    clerkState.signIn.password.mockImplementation(async () => {
      clerkState.signIn.firstFactorVerification = { error: null }
      clerkState.signIn.status = 'complete'
      return Promise.resolve({ error: null })
    })
    clerkState.signIn.finalize.mockImplementation(
      async ({ navigate }: { navigate: (going: object) => void }) => {
        // Clerk knows nobody while it leads on, and the new person right after it.
        clerkState.isLoaded = false
        act(() => page.rerender(<OAuthStartPage />))
        act(() => navigate({ session: {}, decorateUrl: (url: string) => url }))
        clerkState.isLoaded = true
        clerkState.user = {
          emailAddresses: [{ emailAddress: 'hana@example.com' }],
        }
        act(() => page.rerender(<OAuthStartPage />))
        return Promise.resolve({ error: null })
      },
    )
    fireEvent.input(screen.getByLabelText('Email address or username'), {
      target: { value: 'hana@example.com' },
    })
    fireEvent.input(screen.getByLabelText('Password'), {
      target: { value: 'my secret words' },
    })

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    // Assert
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledExactlyOnceWith(
        '/oauth/callback?state=state_123',
      ),
    )
    expect(
      screen.queryByRole('heading', { name: 'Use this account on your Mac?' }),
    ).toBeNull()
    expect(replaceSpy).not.toHaveBeenCalled()
    replaceSpy.mockRestore()
  })

  // Value: protects=the Mac never gets an account that nobody chose; fails_when=another tab signs somebody in while this page waits, and that account is handed over without a question; no_claim=how the browser hears of the other tab.
  test('an account that another tab signs in is asked about too', async () => {
    // Arrange
    const replaceSpy = vi
      .spyOn(window.location, 'replace')
      .mockImplementation(() => undefined)
    const page = render(<OAuthStartPage />)
    expect(screen.getByLabelText('Password')).toBeVisible()

    // Act
    clerkState.user = { emailAddresses: [{ emailAddress: 'hana@example.com' }] }
    page.rerender(<OAuthStartPage />)

    // Assert
    expect(
      await screen.findByRole('heading', {
        name: 'Use this account on your Mac?',
      }),
    ).toBeVisible()
    expect(screen.getByText('hana@example.com')).toBeVisible()
    expect(replaceSpy).not.toHaveBeenCalled()
    replaceSpy.mockRestore()
  })

  test('an account that another tab signs out is not offered any more', async () => {
    // Arrange
    clerkState.user = { emailAddresses: [{ emailAddress: 'hana@example.com' }] }
    const page = render(<OAuthStartPage />)

    // Act
    clerkState.user = null
    page.rerender(<OAuthStartPage />)

    // Assert
    expect(await screen.findByLabelText('Password')).toBeVisible()
  })

  test('an account on its way out is not handed over', () => {
    // Arrange
    clerkState.user = { emailAddresses: [{ emailAddress: 'hana@example.com' }] }
    clerkState.signOut.mockReturnValue(new Promise(() => undefined))
    const replaceSpy = vi
      .spyOn(window.location, 'replace')
      .mockImplementation(() => undefined)
    render(<OAuthStartPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Use another account' }))

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    // Assert
    expect(replaceSpy).not.toHaveBeenCalled()
    replaceSpy.mockRestore()
  })

  // Value: protects=nobody signs in beside an account that is still there; fails_when=Clerk reports no error for a lost request, and the form comes as if the browser was signed out; no_claim=how a request gets lost.
  test('another account is not asked for while the browser is still signed in', async () => {
    // Arrange
    clerkState.user = { emailAddresses: [{ emailAddress: 'hana@example.com' }] }
    clerkState.sessions = [{}]
    render(<OAuthStartPage />)

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Use another account' }))

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Signing out did not work. Check your connection, then try again.',
    )
    expect(screen.queryByLabelText('Password')).toBeNull()
  })

  // Value: protects=the page says what really happens; fails_when=somebody who has not typed anything yet reads that they are being signed in; no_claim=how long the service takes.
  test('before the service has answered, the page only says that it opens the sign-in', () => {
    // Arrange
    clerkState.isLoaded = false

    // Act
    render(<OAuthStartPage />)

    // Assert
    expect(
      screen.getByRole('heading', { name: 'Opening the sign-in…' }),
    ).toBeVisible()
    expect(screen.queryByText(/Signing you in/)).toBeNull()
  })

  // Value: protects=a person with a password is not sent to Google; fails_when=the page starts Google by itself, the first time or after Back on Google's page; no_claim=the sign-in itself.
  test.each(['navigate', 'back_forward'])(
    'asks how to sign in when the page opens by %s',
    async (type) => {
      // Arrange: the browser reports how this page was opened.
      const entries = vi
        .spyOn(performance, 'getEntriesByType')
        .mockReturnValue([Object.assign(Object.create(null), { type })])

      // Act
      render(<OAuthStartPage />)

      // Assert
      expect(
        await screen.findByRole('heading', {
          name: 'Sign in to CoreLive Dashboard',
        }),
      ).toBeVisible()
      expect(screen.getByLabelText('Email address or username')).toBeVisible()
      expect(screen.getByLabelText('Password')).toBeVisible()
      expect(
        screen.getByRole('link', { name: 'Create account' }),
      ).toHaveAttribute(
        'href',
        '/sign-up?redirect_url=%2Foauth%2Fcallback%3Fstate%3Dstate_123',
      )
      expect(clerkState.authenticateWithRedirect).not.toHaveBeenCalled()
      entries.mockRestore()
    },
  )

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
        'This sign-in link is not complete. Go back to CoreLive and open the browser from there again.',
      )
      expect(clerkState.authenticateWithRedirect).not.toHaveBeenCalled()
    },
  )
})
