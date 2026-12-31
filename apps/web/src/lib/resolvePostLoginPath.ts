/** Where a person arrives when the address names no page of this site. */
const POST_LOGIN_DASHBOARD_PATH = '/home'

/** In-app path shape: one leading slash and no second one (`//host` is a URL, not a path). */
const SINGLE_SLASH_ROOTED_PATH = /^\/(?!\/)/

/**
 * Resolves the post-login navigation target from the proxy-provided redirect_url
 * query param, falling back to the Dashboard. Only same-origin absolute URLs or relative
 * paths are accepted so open redirects cannot leave the app. {@link AuthPage} calls it.
 *
 * @param search - `window.location.search` (or equivalent query string)
 * @param origin - Current page origin used for same-origin checks
 * @returns Safe in-app relative path (pathname + search + hash)
 * @example
 * resolvePostLoginPath('?redirect_url=https://example.com/settings', 'https://example.com')
 * // => '/settings'
 * resolvePostLoginPath('', 'https://example.com') // => '/home'
 * resolvePostLoginPath('?redirect_url=/..//evil.example', 'https://corelive.app') // => '/home'
 */
export function resolvePostLoginPath(search: string, origin: string): string {
  const redirectUrlParam = new URLSearchParams(search).get('redirect_url')
  if (!redirectUrlParam) {
    return POST_LOGIN_DASHBOARD_PATH
  }

  try {
    const redirectUrl = new URL(redirectUrlParam, origin)
    if (redirectUrl.origin !== origin) {
      return POST_LOGIN_DASHBOARD_PATH
    }

    // A same-origin URL can still resolve to a protocol-relative PATH:
    // `/..//evil.example` parses with our origin but leaves `//evil.example`,
    // which `window.location.replace` then reads as a scheme-relative URL and
    // follows off-site. Only a single-slash-rooted path may leave this function.
    if (!SINGLE_SLASH_ROOTED_PATH.test(redirectUrl.pathname)) {
      return POST_LOGIN_DASHBOARD_PATH
    }

    return `${redirectUrl.pathname}${redirectUrl.search}${redirectUrl.hash}`
  } catch {
    return POST_LOGIN_DASHBOARD_PATH
  }
}
