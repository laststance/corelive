import {
  isLocalEditorDocument,
  isLocalSettingsDocument,
} from '../offline/localEditorOrigin'

import {
  isTrustedClerkHandshake,
  isTrustedDashboardNavigation,
} from './isTrustedDashboardNavigation'

/** One try of a window to leave its document, as `will-navigate` and `will-redirect` report it. */
type Navigation = {
  /** The web contents of the window. */
  contents: unknown
  navigationUrl: string
  /** `false` for an iframe request, which only redirect events report. */
  isMainFrame: boolean | undefined
}

/** The part of `WindowManager` that tells the bundled windows apart from the sign-in window. */
type AppWindows = {
  getLiveEditorWindow: () => { webContents: unknown } | null
  getSettingsWindow: () => { webContents: unknown } | null
  getDashboardOrigin: () => string
}

/**
 * Decides whether a window may navigate or redirect to a URL.
 *
 * The guards in the `web-contents-created` handler of `main.ts` call it. An external document must never inherit the
 * native preload capabilities of the bundled windows or of the sign-in window.
 *
 * @param navigation - The window, and where it wants to go.
 * @param windows - Missing while CoreLive still starts.
 * @param isDev - Chooses the Dashboard of that time: the local Next.js server or the website.
 * @returns `true` when the navigation may proceed, `false` when it must be blocked.
 * @example
 * isNavigationAllowed({ contents, navigationUrl: 'https://evil.example/', isMainFrame: true }, windowManager, false) // => false
 */
export function isNavigationAllowed(
  { contents, navigationUrl, isMainFrame }: Navigation,
  windows: AppWindows | undefined,
  isDev: boolean,
): boolean {
  // Each bundled window may only stay on its own document: first which window it is, then the exact path.
  if (contents === windows?.getLiveEditorWindow()?.webContents)
    return isLocalEditorDocument(navigationUrl)
  if (contents === windows?.getSettingsWindow()?.webContents)
    return isLocalSettingsDocument(navigationUrl)
  // Redirect events include iframe requests; Clerk's isolated frames do not receive preload APIs.
  if (isMainFrame === false) return true
  const dashboardOrigin =
    windows?.getDashboardOrigin() ??
    (isDev ? 'http://localhost:4991' : 'https://corelive.app')
  return (
    isTrustedDashboardNavigation(navigationUrl, dashboardOrigin) ||
    isTrustedClerkHandshake(navigationUrl, dashboardOrigin)
  )
}
