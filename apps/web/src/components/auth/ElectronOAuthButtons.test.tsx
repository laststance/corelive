/**
 * @fileoverview ElectronOAuthButtons — the login window's native sign-in CTA.
 *
 * The sentinel: this single amber button is the ONLY way a signed-out user
 * starts the system-browser OAuth flow from the login window (the Electron
 * main window is retired). If the click ever stops calling
 * `window.electronAPI.oauth.start('google')`, or stops surfacing a start
 * failure, the desktop front door silently goes dead — a signed-out user is
 * stranded with a button that does nothing. These pin the click → start →
 * loading/error contract.
 *
 * Triggered when: `pnpm test` (Vitest, happy-dom).
 *
 * @example
 *   pnpm test -- ElectronOAuthButtons
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ElectronOAuthButtons } from './ElectronOAuthButtons'

// useUser gates the "reset on signed-in" derivation; a signed-out user is the
// state under test (the card only renders this while signed out).
vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({ user: null }),
}))

// Force the Electron branch so the success/error listeners register exactly as
// they do in the packaged app (the effect early-returns outside Electron).
vi.mock('@corelive/desktop-contract/client', () => ({
  isElectronEnvironment: () => true,
}))

type OAuthStartResult = { success: boolean; error?: string }

/**
 * Plants a login-preload-shaped `window.electronAPI.oauth` whose `start`
 * resolves to the given result, returning the spy so the test can assert the
 * provider it was called with.
 */
function plantOAuthBridge(result: OAuthStartResult) {
  const start = vi.fn(async () => result)
  const cancel = vi.fn(async () => true)
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    writable: true,
    value: {
      oauth: {
        start,
        cancel,
        onError: vi.fn(() => (): void => {}),
      },
    },
  })
  return Object.assign(start, { cancel })
}

describe('ElectronOAuthButtons', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'electronAPI')
    vi.clearAllMocks()
  })

  test('launches the Google system-browser sign-in when the front-door button is pressed', async () => {
    // Arrange: the login preload exposes a working oauth bridge.
    const start = plantOAuthBridge({ success: true })
    render(<ElectronOAuthButtons />)

    // Act: the signed-out user presses the only sign-in affordance.
    fireEvent.click(
      screen.getByRole('button', { name: /continue in your browser/i }),
    )

    // Assert: it starts the native Google flow and reflects the in-flight state
    // (so the user sees the browser is opening).
    expect(start).toHaveBeenCalledWith('google')
    const openingButton = await screen.findByRole('button', {
      name: /opening browser/i,
    })
    expect(openingButton).toBeDisabled()

    // And it can't be double-fired: a second press on the now-disabled button
    // starts no second flow (one browser tab, not two).
    fireEvent.click(openingButton)
    expect(start).toHaveBeenCalledTimes(1)
  })

  test('surfaces a calm error when the native flow fails to start', async () => {
    // Arrange: the main process reports it could not start the flow, with a
    // specific reason. Using a distinct message (not the generic fallback) pins
    // that we surface the SERVER's reason verbatim — proving this is the
    // `result.success === false` branch, not the catch-path's hardcoded string.
    plantOAuthBridge({
      success: false,
      error: 'No supported browser found',
    })
    render(<ElectronOAuthButtons />)

    // Act
    fireEvent.click(
      screen.getByRole('button', { name: /continue in your browser/i }),
    )

    // Assert: the failure is announced (role=alert) rather than swallowed, and
    // the button returns to its idle, re-pressable state.
    const errorMessage = await screen.findByText(/no supported browser found/i)
    expect(errorMessage).toHaveAttribute('role', 'alert')
    expect(
      screen.getByRole('button', { name: /continue in your browser/i }),
    ).toBeEnabled()
  })

  test('offers to open the browser again or to cancel while the browser has the sign-in', async () => {
    // Arrange: the browser opens, but the person closes its tab, and nothing reports that.
    vi.useFakeTimers()
    try {
      const start = plantOAuthBridge({ success: true })
      render(<ElectronOAuthButtons />)
      fireEvent.click(
        screen.getByRole('button', { name: /continue in your browser/i }),
      )
      await act(async () => {
        await Promise.resolve()
      })
      expect(
        screen.getByRole('button', { name: /opening browser/i }),
      ).toBeDisabled()

      // Act
      act(() => {
        vi.advanceTimersByTime(2_000)
      })

      // Assert: the window says where to go on, and nothing opened a second tab.
      expect(screen.getByRole('status')).toHaveTextContent(
        'Finish in your browser. This window closes when you are signed in. The sign-in stays open for ten minutes.',
      )
      expect(
        screen.getByRole('button', { name: 'Open browser again' }),
      ).toBeEnabled()
      expect(start).toHaveBeenCalledTimes(1)

      // Act
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      // The Mac app forgets it too, so the open tab cannot sign anybody in any more.
      expect(start.cancel).toHaveBeenCalledTimes(1)

      // Assert
      expect(
        screen.getByRole('button', { name: /continue in your browser/i }),
      ).toBeEnabled()
      expect(start).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  test('re-arms the sign-in button when the time of the Mac app for a sign-in is over', async () => {
    // Arrange
    vi.useFakeTimers()
    try {
      const start = plantOAuthBridge({ success: true })
      render(<ElectronOAuthButtons />)
      fireEvent.click(
        screen.getByRole('button', { name: /continue in your browser/i }),
      )
      await act(async () => {
        await Promise.resolve()
      })

      // Act
      act(() => {
        vi.advanceTimersByTime(2_000)
      })
      act(() => {
        vi.advanceTimersByTime(600_000)
      })

      // Assert
      expect(
        screen.getByRole('button', { name: /continue in your browser/i }),
      ).toBeEnabled()
      expect(screen.getByRole('alert')).toHaveTextContent(
        'This sign-in took too long. Press the button to start again.',
      )
      expect(start).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  // Value: protects=nobody reads a message for programmers; fails_when=the raw text of the Mac app or of Clerk is shown; no_claim=that each cause is found.
  test.each([
    [
      'Invalid OAuth callback: missing state parameter',
      'The answer from your browser was not complete. Press the button to start again.',
    ],
    [
      'Google sign-in did not complete in Electron. Clerk status: needs_second_factor',
      'Your account asks for one more step. Sign in at corelive.app in your browser first, then press the button again.',
    ],
  ])('explains "%s" in plain words', async (reason, sentence) => {
    // Arrange
    plantOAuthBridge({ success: true })
    render(<ElectronOAuthButtons />)

    // Act
    act(() => {
      window.dispatchEvent(
        new CustomEvent('electron-oauth-error', { detail: reason }),
      )
    })

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(sentence)
    expect(screen.queryByText(reason)).toBeNull()
  })

  // Value: protects=a person who cancelled knows that the open tab can still sign them in; fails_when=the window looks as if the sign-in was gone; no_claim=why the Mac app could not cancel.
  test('says that the browser tab still counts when the Mac app could not cancel', async () => {
    // Arrange
    const start = plantOAuthBridge({ success: true })
    start.cancel.mockResolvedValue(false)
    vi.useFakeTimers()
    render(<ElectronOAuthButtons />)
    fireEvent.click(
      screen.getByRole('button', { name: /continue in your browser/i }),
    )
    await act(async () => vi.advanceTimersByTimeAsync(5_000))

    // Act
    fireEvent.keyDown(window, { key: 'Escape' })
    await act(async () => vi.advanceTimersByTimeAsync(0))
    vi.useRealTimers()

    // Assert
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The sign-in is still open in your browser. To stop it, close that browser tab.',
    )
  })

  // Value: protects=somebody who chose the wrong Google account finds help where it happens; fails_when=the waiting step has no help; no_claim=that the help fits into the window.
  test('has help while the browser has the sign-in', async () => {
    // Arrange
    vi.useFakeTimers()
    plantOAuthBridge({ success: true })
    render(<ElectronOAuthButtons />)

    // Act
    fireEvent.click(
      screen.getByRole('button', { name: /continue in your browser/i }),
    )
    await act(async () => vi.advanceTimersByTimeAsync(2_000))
    vi.useRealTimers()
    fireEvent.click(screen.getByText('Trouble signing in?'))

    // Assert
    expect(
      screen.getByText('The browser took the wrong account.'),
    ).toBeVisible()
  })
})
