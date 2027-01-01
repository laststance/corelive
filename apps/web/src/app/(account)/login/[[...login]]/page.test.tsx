/**
 * @fileoverview Login redirect pin. A `/skill-tree` visitor who signs in must land back
 * on `/skill-tree`; with `fallbackRedirectUrl` the env-level force URL (`/home`) won,
 * so the round trip silently dropped them on the dashboard. `forceRedirectUrl`
 * makes the proxy's `redirect_url` deterministic — and still `/home` without it.
 */
import { act, render, screen } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import LoginPage from './page'

const { signInProps } = vi.hoisted(() => ({
  signInProps: {
    current: null as Record<string, unknown> | null,
    /** Each destination that the form was ever given. */
    all: [] as unknown[],
  },
}))

// The form of Clerk, which has the steps that ours does not know. Ours is tested in `SignInForm.test.tsx`.
vi.mock('next/navigation', () => ({
  usePathname: () => '/login/factor-two',
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@clerk/nextjs', () => ({
  // Capture what the page hands Clerk's <SignIn>; the widget itself is not under test. Its stand-in is only a look.
  SignIn: ({ fallback: _, ...props }: Record<string, unknown>) => {
    signInProps.current = props
    if (!signInProps.all.includes(props.forceRedirectUrl))
      signInProps.all.push(props.forceRedirectUrl)
    return <div data-testid="sign-in" />
  },
  useUser: () => ({ user: null, isLoaded: true }),
  ClerkFailed: () => null,
}))

vi.mock('@/components/auth/ElectronLoginForm', () => ({
  ElectronLoginForm: () => null,
  useIsElectron: () => false,
}))

/**
 * Points the happy-dom location at the login URL under test.
 * @param search - Query string including the leading `?`, or `''`.
 * @returns Nothing.
 * @example
 * visitLogin('?redirect_url=/skill-tree')
 */
function visitLogin(search: string): void {
  window.history.replaceState(null, '', `/login/factor-two${search}`)
}

beforeEach(() => {
  signInProps.current = null
  signInProps.all = []
})

describe('login page post-sign-in destination', () => {
  // Value: protects=the Mac app gets the sign-in that it waits for; fails_when=Clerk's form keeps the start address of the prepared page, which knows no destination yet; no_claim=the steps of Clerk's form.
  test('a page that is loaded anew gives the asked destination to Clerk’s form from the beginning', async () => {
    // Arrange: the server prepares one page for everybody.
    visitLogin('?redirect_url=%2Foauth%2Fcallback%3Fstate%3Dabc')
    const prepared = renderToString(<LoginPage />)
    signInProps.current = null
    const place = document.createElement('div')
    place.append(
      ...new DOMParser().parseFromString(prepared, 'text/html').body.childNodes,
    )
    document.body.append(place)

    // Act
    const root = await act(async () =>
      Promise.resolve(hydrateRoot(place, <LoginPage />)),
    )

    // Assert
    expect(signInProps.all).toEqual(['/oauth/callback?state=abc'])
    act(() => root.unmount())
    place.remove()
  })

  test('sends a /skill-tree visitor back to /skill-tree after signing in', () => {
    // Arrange
    visitLogin('?redirect_url=/skill-tree')

    // Act
    render(<LoginPage />)

    // Assert: a FORCE redirect, so the env force URL cannot override it.
    expect(screen.getByTestId('sign-in')).toBeInTheDocument()
    expect(signInProps.current).toEqual({ forceRedirectUrl: '/skill-tree' })
  })

  test('preserves the journal destination for a signed-out visitor following an empty search link', () => {
    // Arrange
    visitLogin('?redirect_url=%2Fhome%3Ffilter%3Dcompleted')

    // Act
    render(<LoginPage />)

    // Assert
    expect(signInProps.current).toEqual({
      forceRedirectUrl: '/home?filter=completed',
    })
  })

  test('still lands on /home when no redirect_url was given', () => {
    // Arrange
    visitLogin('')

    // Act
    render(<LoginPage />)

    // Assert
    expect(signInProps.current).toEqual({ forceRedirectUrl: '/home' })
  })

  test('refuses a cross-origin redirect_url and falls back to /home', () => {
    // Arrange
    visitLogin('?redirect_url=https://evil.example/phish')

    // Act
    render(<LoginPage />)

    // Assert
    expect(signInProps.current).toEqual({ forceRedirectUrl: '/home' })
  })

  test('refuses a same-origin redirect_url whose path is itself protocol-relative, so /login cannot bounce anyone off-site', () => {
    // Arrange: `/..//evil.example` parses against our own origin, but leaves the
    // path `//evil.example` — which a browser follows as https://evil.example/.
    visitLogin('?redirect_url=/..//evil.example')

    // Act
    render(<LoginPage />)

    // Assert
    expect(signInProps.current).toEqual({ forceRedirectUrl: '/home' })
  })

  test('refuses the same trick spelled with our own origin in front of it', () => {
    // Arrange: same-origin absolute URL, so only the path guard can reject it.
    visitLogin(
      `?redirect_url=${encodeURIComponent(`${window.location.origin}//evil.example`)}`,
    )

    // Act
    render(<LoginPage />)

    // Assert
    expect(signInProps.current).toEqual({ forceRedirectUrl: '/home' })
  })
})
