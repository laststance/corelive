/** The page where the sign-in of the Mac app ends. It hands a one-time ticket over to the app. */
const MAC_PATH = '/oauth/callback'

/**
 * Finds the sign-in that the Mac app waits for in the address of the next page.
 * @returns The state of the app, or null when the browser signs in for itself.
 * @example readMacState('/oauth/callback?state=4f2a') // => '4f2a'
 */
export function readMacState(nextPath: string): string | null {
  const [path, query = ''] = nextPath.split('?')
  return path === MAC_PATH ? new URLSearchParams(query).get('state') : null
}

/**
 * Makes the link that ends a sign-in of the Mac app without an account. The app finds its window by the state,
 * and that window says what happened. A state that the app does not know does nothing.
 * @example <a href={stopMacSignIn('4f2a')}>Back to CoreLive</a>
 */
export function stopMacSignIn(state: string): string {
  return `corelive://oauth/callback?${new URLSearchParams({ state, error: 'access_denied' }).toString()}`
}
