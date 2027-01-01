import { describe, expect, test } from 'vitest'

import {
  LOCAL_EDITOR_URL,
  LOCAL_SETTINGS_URL,
} from '../offline/localEditorOrigin'

import { isNavigationAllowed } from './isNavigationAllowed'

const WEBSITE = 'https://corelive.app/home'
const OTHER_WEBSITE = 'https://untrusted.example/'

/** The open windows of a packaged app, each with web contents of its own.
 * @example const { editor, windows } = openWindows()
 */
function openWindows() {
  const editor = { name: 'LiveEditor' }
  const settings = { name: 'Settings' }
  const signIn = { name: 'sign-in window' }
  const windows = {
    getLiveEditorWindow: () => ({ webContents: editor }),
    getSettingsWindow: () => ({ webContents: settings }),
    getDashboardOrigin: () => 'https://corelive.app',
  }
  return { editor, settings, signIn, windows }
}

describe('where a window of the Mac app may go', () => {
  test.each([
    ['LiveEditor', 'editor', LOCAL_EDITOR_URL, LOCAL_SETTINGS_URL],
    ['Settings', 'settings', LOCAL_SETTINGS_URL, LOCAL_EDITOR_URL],
  ] as const)(
    '%s stays on its own document, also in a frame',
    (_window, name, ownAddress, addressOfTheOther) => {
      // Arrange
      const { windows, ...open } = openWindows()
      const isAllowed = (navigationUrl: string, isMainFrame = true) =>
        isNavigationAllowed(
          { contents: open[name], navigationUrl, isMainFrame },
          windows,
          false,
        )

      // Act
      const own = isAllowed(ownAddress)
      const others = [
        isAllowed(addressOfTheOther),
        isAllowed(WEBSITE),
        isAllowed(OTHER_WEBSITE),
        isAllowed(OTHER_WEBSITE, false),
      ]

      // Assert
      expect(own).toBe(true)
      expect(others).toEqual([false, false, false, false])
    },
  )

  test.each([
    ['opens the website', WEBSITE, true, true],
    [
      'lets Clerk refresh the session',
      'https://clerk.corelive.app/v1/client/handshake?redirect_url=https%3A%2F%2Fcorelive.app%2Fhome',
      true,
      true,
    ],
    ['does not open another website', OTHER_WEBSITE, true, false],
    [
      'does not open another website when Electron does not name the frame',
      OTHER_WEBSITE,
      undefined,
      false,
    ],
    ['lets a frame load another website', OTHER_WEBSITE, false, true],
    ['does not open LiveEditor', LOCAL_EDITOR_URL, true, false],
  ])(
    'the sign-in window %s',
    (_behavior, navigationUrl, isMainFrame, allowed) => {
      // Arrange
      const { signIn, windows } = openWindows()

      // Act
      const permitted = isNavigationAllowed(
        { contents: signIn, navigationUrl, isMainFrame },
        windows,
        false,
      )

      // Assert
      expect(permitted).toBe(allowed)
    },
  )

  test.each([
    ['a packaged app opens only the website', false, [true, false]],
    ['development opens only the local server', true, [false, true]],
  ])('while CoreLive still starts, %s', (_behavior, isDev, allowed) => {
    // Arrange
    const contents = { name: 'first window' }

    // Act
    const permitted = [WEBSITE, 'http://localhost:4991/home'].map(
      (navigationUrl) =>
        isNavigationAllowed(
          { contents, navigationUrl, isMainFrame: true },
          undefined,
          isDev,
        ),
    )

    // Assert
    expect(permitted).toEqual(allowed)
  })
})
