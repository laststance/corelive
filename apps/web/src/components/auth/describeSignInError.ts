/** What {@link ElectronOAuthButtons} reports when the Mac app gives no reason of its own. */
export const BROWSER_DID_NOT_OPEN = 'the browser did not open'
/** What {@link ElectronOAuthButtons} reports when the Mac app still waits after Cancel. */
export const NOT_CANCELLED = 'not cancelled'

/** Whether somebody has ended the sign-in in the browser; `stopMacSignIn` makes the link that says so.
 * @example isStoppedByChoice('access_denied') // => true
 */
export const isStoppedByChoice = (reason: string): boolean =>
  /access_denied/i.test(reason)

/**
 * Turns an error of the sign-in into a sentence that says what to do.
 *
 * Clerk, the Mac app and the browser hand over messages for programmers, such as "Invalid OAuth callback:
 * missing state parameter". {@link ElectronOAuthButtons} shows the result; the raw text is in the log.
 * @param reason - The raw message.
 * @returns One or two sentences below the title "Sign-in did not work"; a reason that nobody expected stays
 * readable.
 * @example
 * describeSignInError('OAuth session expired. Please try again.')
 * // => 'This sign-in took too long. Press the button to start again.'
 */
export function describeSignInError(reason: string): string {
  if (reason === NOT_CANCELLED)
    return 'The sign-in is still open in your browser. To stop it, close that browser tab.'
  // The Mac app often says the same in other words. Then its reason is only in the log.
  if (
    reason === BROWSER_DID_NOT_OPEN ||
    /(?:failed to|could not) (?:be )?open/i.test(reason)
  )
    return 'Your browser did not open. Open it yourself, then press the button again.'
  if (/browser/i.test(reason))
    return `Your browser did not open. Open it yourself, then press the button again. Reason: ${reason}`
  if (isStoppedByChoice(reason))
    return 'You stopped it in the browser. Press the button to start again.'
  if (/network|fetch|econn|enotfound|offline/i.test(reason))
    return 'There was no connection. Check it, then press the button again.'
  if (/expired|timed out/i.test(reason))
    return 'This sign-in took too long. Press the button to start again.'
  if (/factor|verification is required|clerk status/i.test(reason))
    return 'Your account asks for one more step. Sign in at corelive.app in your browser first, then press the button again.'
  if (/oauth|state|token|callback/i.test(reason))
    return 'The answer from your browser was not complete. Press the button to start again.'
  return reason === 'Unknown'
    ? 'Press the button to try again.'
    : `Something happened that we did not expect (${reason}). Press the button to try again.`
}
