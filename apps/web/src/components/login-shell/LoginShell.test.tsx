/**
 * @fileoverview LoginShell — the Electron login window's four states.
 *
 * The sentinel: the login window is the desktop app's ONLY sign-in surface, and
 * its sign-in affordance is decided by CAPABILITY (`useShowElectronOAuth`), not
 * a call-time `?.`. The web renderer ships via Vercel independently of the
 * packaged app, so an OLDER install whose frozen preload predates the oauth
 * bridge loads this same shell — it must degrade to the Dashboard fallback rather
 * than render dead buttons, and a plain browser tab must never see the card.
 *
 * Triggered when: `pnpm test` (Vitest, happy-dom).
 *
 * @example
 *   pnpm test -- LoginShell
 */
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { LoginShell } from './LoginShell'

// happy-dom drops `color-mix()`, so wiring is asserted with plain rgb stand-ins; the real ramp is pinned in constants.test.ts.
vi.mock('./constants', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    LOGIN_RIBBON_LEVEL_FILLS: [0, 1, 2, 3, 4].map(
      (n) => `rgb(${n}, ${n}, ${n})`,
    ),
  }
})

// Clerk session, controllable per spec. Signed out by default: that is the
// state the login window exists for.
const { clerkUserRef } = vi.hoisted(() => {
  const clerkUserRef: {
    current: {
      isLoaded: boolean
      isSignedIn: boolean
      user?: { emailAddresses: { emailAddress: string }[] }
    }
  } = { current: { isLoaded: true, isSignedIn: false } }
  return { clerkUserRef }
})

vi.mock('@clerk/nextjs', () => ({
  useUser: () => clerkUserRef.current,
}))

// Stub ONLY the Clerk-dependent OAuth buttons (they need a ClerkProvider); keep
// the REAL `useShowElectronOAuth` capability hook — that skew-guard is the thing
// under test, so it must run against the actual `window.electronAPI` we plant.
vi.mock('@/components/auth/ElectronOAuthButtons', async (importOriginal) => {
  // Structural shape of the one real export we keep (the capability hook). The
  // module type isn't imported inline (`typeof import()` is lint-forbidden) and
  // a value import would be type-only here — restating the stable `() => boolean`
  // contract keeps the spread typed without either.
  const actual = await importOriginal<{ useShowElectronOAuth: () => boolean }>()
  return {
    ...actual,
    // A press plays the moment in which the browser has the sign-in.
    ElectronOAuthButtons: ({
      onStepChange,
    }: {
      onStepChange: (step: string) => void
    }) => (
      <button
        type="button"
        data-testid="oauth-buttons"
        // Two letters play the other steps.
        onClick={() => onStepChange('waiting')}
        onKeyDown={({ key }) => {
          if (key === 'o') onStepChange('opening')
          if (key === 's') onStepChange('still-open')
        }}
      >
        Continue in your browser
      </button>
    ),
  }
})

/**
 * Plants a fake `window.electronAPI` as the login preload would: `{ oauth: {} }`
 * mimics the current preload, `{}` a frozen pre-oauth one.
 * @param api - The partial electronAPI to expose.
 * @returns Nothing; mutates the happy-dom window object.
 * @example
 * exposeElectronAPI({ oauth: {} })
 */
function exposeElectronAPI(api: Record<string, unknown>): void {
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    writable: true,
    value: api,
  })
}

describe('LoginShell', () => {
  afterEach(() => {
    // Each case decides the environment from scratch — drop any planted bridge so
    // the browser-tab case genuinely sees NO electronAPI.
    Reflect.deleteProperty(window, 'electronAPI')
    clerkUserRef.current = { isLoaded: true, isSignedIn: false }
  })

  test('opens LiveEditor again from the signed-in recovery screen without starting OAuth again', async () => {
    // Arrange
    const show = vi.fn().mockResolvedValue(undefined)
    exposeElectronAPI({ oauth: {}, liveEditor: { show } })
    clerkUserRef.current = { isLoaded: true, isSignedIn: true }
    const user = userEvent.setup()
    render(<LoginShell />)

    // Act
    await user.click(screen.getByRole('button', { name: 'Open LiveEditor' }))

    // Assert
    expect(show).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status')).toHaveTextContent(
      'LiveEditor should be open now. If you do not see it, quit CoreLive and open it again.',
    )
    expect(screen.queryByTestId('oauth-buttons')).not.toBeInTheDocument()
    // The async transition re-enables the button in a later commit, which can land after the click resolves.
    expect(
      await screen.findByRole('button', { name: 'Open LiveEditor' }),
    ).toBeEnabled()
  })

  test('keeps recovery available when the native reveal request fails', async () => {
    // Arrange
    const show = vi
      .fn()
      .mockRejectedValue(new Error('Native window unavailable'))
    exposeElectronAPI({ oauth: {}, liveEditor: { show } })
    clerkUserRef.current = { isLoaded: true, isSignedIn: true }
    const user = userEvent.setup()
    render(<LoginShell />)

    // Act
    await user.click(screen.getByRole('button', { name: 'Open LiveEditor' }))

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'LiveEditor did not open. Quit CoreLive and open it again.',
    )
    // The alert commits inside the action; the idle button only returns once the whole transition settles.
    expect(
      await screen.findByRole('button', { name: 'Open LiveEditor' }),
    ).toBeEnabled()
  })

  test('sends a plain browser tab to the Dashboard instead of showing the front door', () => {
    // Arrange: no preload at all — corelive.app/login-shell opened in a tab.

    // Act
    render(<LoginShell />)

    // Assert: the notice, and none of the front door.
    expect(
      screen.getByRole('heading', {
        name: 'This page belongs to CoreLive for Mac',
      }),
    ).toBeVisible()
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    expect(
      screen.getByRole('link', { name: 'Go to Dashboard' }),
    ).toHaveAttribute('href', '/home')
    expect(screen.queryByTestId('oauth-buttons')).not.toBeInTheDocument()
  })

  test('holds a calm loading state until Clerk resolves', () => {
    // Arrange: inside the login window, Clerk still loading.
    exposeElectronAPI({ oauth: {} })
    clerkUserRef.current = { isLoaded: false, isSignedIn: false }

    // Act
    render(<LoginShell />)

    // Assert: no buttons yet — a click before Clerk resolves would go nowhere.
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByTestId('oauth-buttons')).not.toBeInTheDocument()
  })

  // Value: protects=a window that can never sign in says so; fails_when="Loading…" stays for ever; no_claim=why Clerk did not come.
  test('says after ten seconds that sign-in could not load, with a way to try again', () => {
    // Arrange
    vi.useFakeTimers()
    try {
      exposeElectronAPI({ oauth: {} })
      clerkUserRef.current = { isLoaded: false, isSignedIn: false }
      render(<LoginShell />)

      // Act
      act(() => {
        vi.advanceTimersByTime(10_000)
      })

      // Assert
      expect(
        screen.getByRole('heading', { name: 'Sign-in could not load' }),
      ).toBeVisible()
      expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
    } finally {
      vi.useRealTimers()
    }
  })

  test('offers native sign-in when the login preload exposes the oauth bridge', () => {
    // Arrange: the current login preload has exposed window.electronAPI.oauth.
    exposeElectronAPI({ oauth: {} })

    // Act
    render(<LoginShell />)

    // Assert: the OAuth buttons are reachable — a signed-out user can start the
    // native browser sign-in right here in the login window.
    expect(screen.getByTestId('oauth-buttons')).toBeInTheDocument()
  })

  test('tells an old installation how to update instead of showing dead buttons', () => {
    // Arrange: preload skew — an installed app's frozen preload exposes
    // electronAPI without the oauth bridge.
    exposeElectronAPI({})

    // Act
    render(<LoginShell />)

    // Assert: NO OAuth buttons (they'd be dead without the bridge), and the
    // window says what helps.
    expect(screen.queryByTestId('oauth-buttons')).not.toBeInTheDocument()
    expect(screen.getByText(/CoreLive Dashboard/i)).toBeVisible()
    expect(
      screen.getByRole('heading', { name: 'Update CoreLive to sign in' }),
    ).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Choose Check for Updates in the CoreLive menu, then open this window again.',
    )
  })

  test('tells the signed-out user what the window is for and that it is a choice, not a sign-in demand', () => {
    // Arrange: the signed-out front door with the oauth bridge present.
    exposeElectronAPI({ oauth: {} })

    // Act
    render(<LoginShell />)

    // Assert: a real heading for a11y that names the account, the sentence that
    // nobody needs one, and a way out — never a KPI/streak gate. The year itself
    // is in LiveEditor without an account, so the heading does not promise it.
    expect(
      screen.getByRole('heading', { name: 'Sign in to CoreLive Dashboard' }),
    ).toBeVisible()
    expect(
      screen.getByText(/CoreLive works without an account\./),
    ).toBeVisible()
    expect(screen.queryByText(/your year/i)).toBeNull()
  })

  // Value: protects=somebody without an account knows that this button is for them too; fails_when=the window only speaks of signing in; no_claim=what the browser shows.
  test('says that an account can be created in the browser', () => {
    // Arrange
    exposeElectronAPI({ oauth: {} })

    // Act
    render(<LoginShell />)

    // Assert
    expect(
      screen.getByText(
        /in the browser too\. Sign in or create an account there\./,
      ),
    ).toBeVisible()
  })

  // Value: protects=the way out of a choice; fails_when=the window can only be closed with the red button; no_claim=that macOS closes it, which a hidden window of Electron showed in QA.
  test.each([
    [
      'a press on "Not now"',
      async (): Promise<void> =>
        userEvent.click(screen.getByRole('button', { name: 'Not now' })),
    ],
    ['Escape', async () => userEvent.keyboard('{Escape}')],
  ])('closes the window with %s', async (_, leave) => {
    // Arrange
    exposeElectronAPI({ oauth: {} })
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    render(<LoginShell />)

    // Act
    await leave()

    // Assert
    expect(close).toHaveBeenCalledTimes(1)
    close.mockRestore()
  })

  // Value: protects=somebody who chose the wrong Google account finds help where it happens; fails_when=a step of the window has no help; no_claim=that the help fits into the window.
  test('has help before, and while the browser has the sign-in', async () => {
    // Arrange
    exposeElectronAPI({ oauth: {} })
    render(<LoginShell />)
    expect(screen.getByText('Trouble signing in?')).toBeVisible()

    // Act
    await userEvent.click(screen.getByTestId('oauth-buttons'))
    await userEvent.click(screen.getByText('Trouble signing in?'))

    // Assert: the help has the whole window.
    expect(
      screen.getByText('The browser took the wrong account.'),
    ).toBeVisible()
    // The help stands in every state, and "Cancel" only in one.
    expect(
      screen.getByText(
        'Press “Continue in your browser” once more, or “Open browser again”. The browser asks which account you want.',
      ),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Back' })).toHaveFocus()

    // Act: Escape only closes the help, and the sign-in goes on behind it.
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    await userEvent.keyboard('{Escape}')

    // Assert
    expect(
      screen.getByRole('heading', { name: 'Finish in your browser' }),
    ).toBeVisible()
    expect(screen.queryByText('The browser took the wrong account.')).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Trouble signing in?' }),
    ).toHaveFocus()
    expect(close).not.toHaveBeenCalled()
    close.mockRestore()
  })

  // Value: protects=a browser that opens late signs nobody in; fails_when=the window closes and the Mac app still waits; no_claim=what the app does then.
  test('leaving the window ends a sign-in that has just begun', async () => {
    // Arrange
    const cancel = vi.fn(async () => Promise.resolve(true))
    exposeElectronAPI({ oauth: { cancel } })
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    render(<LoginShell />)
    act(() => screen.getByTestId('oauth-buttons').focus())
    await userEvent.keyboard('o')

    // Act
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }))

    // Assert
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
    close.mockRestore()
  })

  test('the window can be left when the Mac app could not stop the sign-in', async () => {
    // Arrange
    exposeElectronAPI({ oauth: {} })
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    render(<LoginShell />)
    act(() => screen.getByTestId('oauth-buttons').focus())

    // Act
    await userEvent.keyboard('s')
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }))

    // Assert
    expect(close).toHaveBeenCalledTimes(1)
    close.mockRestore()
  })

  test('the news that somebody is signed in comes before the help', async () => {
    // Arrange
    exposeElectronAPI({ oauth: {} })
    const page = render(<LoginShell />)
    await userEvent.click(screen.getByText('Trouble signing in?'))

    // Act
    clerkUserRef.current = { isLoaded: true, isSignedIn: true }
    page.rerender(<LoginShell />)

    // Assert
    expect(
      screen.getByRole('heading', { name: 'You are signed in' }),
    ).toBeVisible()
  })

  // Value: protects=nobody waits for a bar that never fills; fails_when=the cells of the ribbon get darker to the right, as in a progress bar; no_claim=the color itself, which constants.test.ts covers.
  test('all cells of the ribbon have one tone while the window waits', async () => {
    // Arrange: signed-out front door with the oauth bridge present.
    exposeElectronAPI({ oauth: {} })
    const { container } = render(<LoginShell />)

    // Act
    await userEvent.click(screen.getByTestId('oauth-buttons'))

    // Assert
    const cells = Array.from(
      container.querySelectorAll<HTMLElement>('div[aria-hidden="true"] > span'),
    )
    expect(cells.map((cell) => cell.style.backgroundColor)).toEqual(
      Array.from({ length: 10 }, () => 'rgb(2, 2, 2)'),
    )
  })

  test('names the account once signed in, for installs whose main process does not close the window', () => {
    // Arrange: Clerk reports a session inside the login window.
    exposeElectronAPI({ oauth: {} })
    clerkUserRef.current = {
      isLoaded: true,
      isSignedIn: true,
      user: { emailAddresses: [{ emailAddress: 'hana@example.com' }] },
    }

    // Act
    render(<LoginShell />)

    // Assert: no sign-in affordance any more, just the pointer onward.
    expect(
      screen.getByRole('heading', { name: 'You are signed in' }),
    ).toBeVisible()
    expect(screen.getByText('hana@example.com')).toBeVisible()
    expect(screen.queryByTestId('oauth-buttons')).not.toBeInTheDocument()
  })
})
