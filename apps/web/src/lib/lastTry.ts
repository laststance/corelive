/** A new document forgets everything, so the last try waits here for it. */
const KEY = 'corelive.tried'
/** A press and the document that it brings are not further apart. */
const LOADS_WITHIN_MS = 30_000
/** A page that failed again did so at once. One that failed later had worked before. */
const FAILS_WITHIN_MS = 10_000

/** Keeps that this page is being loaded again, for the document that comes next.
 * @example noteTry(); window.location.reload()
 */
export function noteTry(): void {
  try {
    window.sessionStorage.setItem(
      KEY,
      `${Date.now()} ${window.location.pathname}`,
    )
  } catch {
    // Without storage the next page cannot say that it failed again.
  }
}

/** Tells whether the document before this one was given up by a try of the same page.
 * The error pages ask once, when they open. It imports nothing, because `global-error.tsx` uses it too.
 * @example isAfterTry() // => true right after a press on "Try again"
 */
export function isAfterTry(): boolean {
  try {
    const [at, pathname] = (window.sessionStorage.getItem(KEY) ?? '').split(' ')
    return (
      pathname === window.location.pathname &&
      Date.now() - Number(at) < LOADS_WITHIN_MS &&
      // The age of this document.
      performance.now() < FAILS_WITHIN_MS
    )
  } catch {
    // The server, or blocked storage.
    return false
  }
}

/** Forgets the last try, so that a later visit is a first one.
 * @example forgetTry()
 */
export function forgetTry(): void {
  try {
    window.sessionStorage.removeItem(KEY)
  } catch {
    // Blocked storage has nothing to forget.
  }
}
