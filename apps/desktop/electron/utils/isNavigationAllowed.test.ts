import { describe, expect, test } from 'vitest'

import {
  isLocalEditorDocument,
  isLocalSettingsDocument,
  LOCAL_EDITOR_URL,
  LOCAL_SETTINGS_URL,
} from '../offline/localEditorOrigin'

import { isNavigationAllowed } from './isNavigationAllowed'

describe('where a window of the Mac app may go', () => {
  test.each([
    ['LiveEditor', isLocalEditorDocument, LOCAL_EDITOR_URL, LOCAL_SETTINGS_URL],
    ['Settings', isLocalSettingsDocument, LOCAL_SETTINGS_URL, LOCAL_EDITOR_URL],
  ])(
    '%s stays on its own document, also in a frame',
    (_window, isOwnDocument, ownAddress, otherAddress) => {
      // Arrange
      const window = { isOwnDocument, dashboardOrigin: 'https://corelive.app' }

      // Act
      const own = isNavigationAllowed(ownAddress, {
        ...window,
        isMainFrame: true,
      })
      const otherWindow = isNavigationAllowed(otherAddress, {
        ...window,
        isMainFrame: true,
      })
      const website = isNavigationAllowed('https://corelive.app/home', {
        ...window,
        isMainFrame: true,
      })
      const frame = isNavigationAllowed('https://untrusted.example/', {
        ...window,
        isMainFrame: false,
      })

      // Assert
      expect(own).toBe(true)
      expect(otherWindow).toBe(false)
      expect(website).toBe(false)
      expect(frame).toBe(false)
    },
  )

  test.each([
    [
      'opens the website in the sign-in window',
      'https://corelive.app/login-shell',
      true,
      true,
    ],
    [
      'lets Clerk refresh the session in the sign-in window',
      'https://clerk.corelive.app/v1/client/handshake?redirect_url=https%3A%2F%2Fcorelive.app%2Fhome',
      true,
      true,
    ],
    [
      'blocks another website in the sign-in window',
      'https://untrusted.example/',
      true,
      false,
    ],
    [
      'blocks another website when Electron does not name the frame',
      'https://untrusted.example/',
      undefined,
      false,
    ],
    [
      'lets a frame inside the sign-in window load another website',
      'https://untrusted.example/',
      false,
      true,
    ],
  ])('%s', (_behavior, address, isMainFrame, allowed) => {
    // Arrange
    const signInWindow = {
      isOwnDocument: null,
      isMainFrame,
      dashboardOrigin: 'https://corelive.app',
    }

    // Act
    const permitted = isNavigationAllowed(address, signInWindow)

    // Assert
    expect(permitted).toBe(allowed)
  })
})
