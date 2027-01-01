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
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { log } from '@/lib/logger'

import { ElectronOAuthButtons } from './ElectronOAuthButtons'

vi.mock('@/lib/logger', () => ({ log: { error: vi.fn(), warn: vi.fn() } }))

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
    expect(openingButton).toHaveAttribute('aria-disabled', 'true')

    // And it can't be double-fired: a second press on the waiting button
    // starts no second flow (one browser tab, not two).
    fireEvent.click(openingButton)
    expect(start).toHaveBeenCalledTimes(1)
  })

  test('surfaces a calm error when the native flow fails to start', async () => {
    // Arrange: the main process reports it could not start the flow, with a
    // specific reason. The distinct message in the log proves that this is the
    // `result.success === false` branch, not the catch path.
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
    const errorMessage = await screen.findByRole('alert')
    expect(errorMessage).toHaveTextContent(
      /^Your browser did not open\. Open it yourself, then press the button again\.$/,
    )
    expect(log.error).toHaveBeenCalledExactlyOnceWith(
      '[OAuth] The browser did not open:',
      'No supported browser found',
    )
    expect(
      screen.getByRole('button', { name: /continue in your browser/i }),
    ).toBeEnabled()
  })

  test('offers to open the browser again or to cancel while the browser has the sign-in', async () => {
    // Arrange: the browser opens, but the person closes its tab, and nothing reports that.
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2027, 0, 1, 14, 46, 58))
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
      ).toHaveAttribute('aria-disabled', 'true')

      // Act
      act(() => {
        vi.advanceTimersByTime(2_000)
      })

      // Assert: the window says where to go on, and nothing opened a second tab.
      expect(screen.getByRole('status')).toHaveTextContent(
        /^Finish in your browser\. This window closes when you are signed in\. The sign-in stays open until (2:57 PM|14:57)\.$/,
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

  // Value: protects=the person reads what to do, and whoever looks into the log reads why; fails_when=the code of a mistake stands in the window, or nowhere at all; no_claim=what the code means.
  test('a reason that nobody expected stands in the log, and not in the window', async () => {
    // Arrange
    plantOAuthBridge({ success: true })
    render(<ElectronOAuthButtons />)

    // Act
    act(() => {
      window.dispatchEvent(
        new CustomEvent('electron-oauth-error', { detail: 'ticket_invalid' }),
      )
    })

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /^Something happened that we did not expect\. Press the button to try again\.$/,
    )
    expect(log.warn).toHaveBeenCalledExactlyOnceWith(
      '[OAuth] The sign-in did not work:',
      'ticket_invalid',
    )
  })

  // Value: protects=whoever uses the keyboard keeps their place for the two seconds in which the browser opens; fails_when=the pressed button is disabled; no_claim=where the focus goes in the browser.
  test('the pressed button keeps the keyboard while the browser opens', async () => {
    // Arrange
    plantOAuthBridge({ success: true })
    render(<ElectronOAuthButtons />)

    // Act
    await userEvent.click(
      screen.getByRole('button', { name: 'Continue in your browser' }),
    )

    // Assert
    const button = screen.getByRole('button', { name: 'Opening browser…' })
    expect(button).toHaveFocus()
    expect(button).toBeEnabled()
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

  // Value: protects=a no in the browser is no failure; fails_when=the window says that the sign-in did not work, in red; no_claim=the link that the browser page opens.
  test('a no in the browser stops the sign-in quietly', async () => {
    // Arrange
    plantOAuthBridge({ success: true })
    const steps: string[] = []
    render(<ElectronOAuthButtons onStepChange={(step) => steps.push(step)} />)

    // Act
    act(() => {
      window.dispatchEvent(
        new CustomEvent('electron-oauth-error', { detail: 'access_denied' }),
      )
    })

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You stopped it in the browser. Press the button to start again.',
    )
    expect(screen.getByRole('alert')).not.toHaveClass('text-destructive')
    expect(steps.at(-1)).toBe('stopped')
  })

  // Value: protects="Sign-in stopped" is true; fails_when=a no in an older tab leaves the sign-in of "Open browser again" open; no_claim=what the other tab shows.
  test('a no in one browser tab ends the sign-in of every tab', async () => {
    // Arrange
    const bridge = plantOAuthBridge({ success: true })
    let report = (_: { error: string }): void => undefined
    window.electronAPI!.oauth.onError = (listener): (() => void) => {
      report = listener
      return () => undefined
    }
    render(<ElectronOAuthButtons />)

    // Act
    act(() => report({ error: 'access_denied' }))

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You stopped it in the browser.',
    )
    expect(bridge.cancel).toHaveBeenCalledTimes(1)
  })

  // Value: protects=the advice "press the button again" works with the keyboard; fails_when=the focus stays on the page after a failure; no_claim=the real window.
  test('gives the keyboard back to the button when the browser did not open', async () => {
    // Arrange
    plantOAuthBridge({ success: false, error: 'No supported browser found' })
    render(<ElectronOAuthButtons />)
    const button = screen.getByRole('button', {
      name: /continue in your browser/i,
    })
    button.focus()

    // Act
    fireEvent.click(button)
    button.blur()
    await screen.findByRole('alert')

    // Assert: React draws the message first and moves the focus right after it. A person never sees the time between,
    // but this test can look into it on a busy machine.
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', { name: /continue in your browser/i }),
      ).toHaveFocus(),
    )
  })
})
