import {
  isTrustedClerkHandshake,
  isTrustedDashboardNavigation,
} from './isTrustedDashboardNavigation'

/** What the guard knows about the window that wants to leave its document. */
type NavigatingWindow = {
  /** Recognizes the one document of a bundled window; `null` for a window that shows the website. */
  isOwnDocument: ((url: string) => boolean) | null
  /** `false` for an iframe request, which only redirect events report. */
  isMainFrame: boolean | undefined
  /** Origin of CoreLive Dashboard in this run. */
  dashboardOrigin: string
}

/**
 * Decides whether a window may navigate or redirect to a URL.
 *
 * The `will-navigate` and `will-redirect` guards of `main.ts` call it. An external document must never inherit the
 * native preload capabilities of the bundled windows or of the sign-in window.
 *
 * @param navigationUrl - The destination.
 * @param window - What the guard knows about the window.
 * @returns `true` when the navigation may proceed, `false` when it must be blocked.
 * @example
 * isNavigationAllowed('https://evil.example/', { isOwnDocument: null, isMainFrame: true, dashboardOrigin: 'https://corelive.app' }) // => false
 */
export function isNavigationAllowed(
  navigationUrl: string,
  { isOwnDocument, isMainFrame, dashboardOrigin }: NavigatingWindow,
): boolean {
  // A bundled window stays on its own document, in every frame.
  if (isOwnDocument) return isOwnDocument(navigationUrl)
  // Clerk's isolated frames do not receive preload APIs.
  if (isMainFrame === false) return true
  return (
    isTrustedDashboardNavigation(navigationUrl, dashboardOrigin) ||
    isTrustedClerkHandshake(navigationUrl, dashboardOrigin)
  )
}
