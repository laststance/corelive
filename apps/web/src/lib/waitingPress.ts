import { whenSiteAnswers } from './siteAnswers'

/** The link that somebody pressed without a connection, until it opens. */
let waiting: string | null = null
const listeners = new Set<() => void>()
/** Ends what the last press was waiting for. */
let stopWaiting = (): void => undefined

/**
 * Keeps the name of a link that waits for the connection.
 *
 * Next.js itself keeps the press and opens the page later (`experimental.useOffline`), but it shows nothing. So
 * {@link OfflineNotice} writes here what was pressed and says it, and a failed page that would load itself again
 * leaves the way free for the pressed one. Only one press waits: whoever goes elsewhere has changed their mind, and
 * may be writing there by the time the connection is back.
 * @param name - The words of the link, or null when it has opened or nothing waits any more.
 * @example setWaitingPress('“EXP+”')
 */
export function setWaitingPress(name: string | null): void {
  stopWaiting()
  stopWaiting = (): void => undefined
  if (waiting === name) return
  waiting = name
  listeners.forEach((listener) => listener())
}

/** Reads the name of the link that waits, or null.
 * @example readWaitingPress() // => '“EXP+”'
 */
export const readWaitingPress = (): string | null => waiting

/** Tells when a link begins or ends to wait.
 * @example useSyncExternalStore(subscribeToWaitingPress, readWaitingPress, () => null)
 */
export function subscribeToWaitingPress(onChange: () => void): () => void {
  listeners.add(onChange)
  return (): void => void listeners.delete(onChange)
}

const givenUpListeners = new Set<() => void>()

/** Tells when somebody has given a waiting link up. A link that has opened is no longer waiting either, and says nothing
 * here. A failed page opens itself after it.
 * @example useEffect(() => subscribeToGivenUpPress(() => openAgain()), [])
 */
export function subscribeToGivenUpPress(onGivenUp: () => void): () => void {
  givenUpListeners.add(onGivenUp)
  return (): void => void givenUpListeners.delete(onGivenUp)
}

/** Gives up the link that waits, because somebody has chosen something else since.
 * Next.js holds a page for it, and lets go as soon as the address is written anew, also when it is the same one.
 * @example giveUpWaitingPress() // "Try again" on a failed page
 */
export function giveUpWaitingPress(): void {
  if (waiting === null) return
  setWaitingPress(null)
  window.history.replaceState(null, '', window.location.href)
  givenUpListeners.forEach((listener) => listener())
}

/** Opens a page in a new document as soon as the website answers, and says meanwhile that it waits.
 * The search of the help uses it, which needs a new document so that a row can take the focus.
 * @example openWhenThere('“How do I undo a line?”', '/help/undo')
 */
export function openWhenThere(name: string, href: string): void {
  setWaitingPress(name)
  stopWaiting = whenSiteAnswers(() => window.location.assign(href))
}
