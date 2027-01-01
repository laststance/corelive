import { useEffect, useRef, useState } from 'react'

import { formatClockTime } from '@/lib/formatClockTime'
import { whenSiteAnswers } from '@/lib/siteAnswers'

import { useIsOffline } from './useIsOffline'

/** After this time a person wonders whether anything happens. */
const TRY_IS_SLOW_AFTER_MS = 10_000

/** What is known about a failure.
 * - `part`: a part of the page did not arrive. Only the website can tell whether the connection is the reason
 * - `server`: the server answered with the failure
 * - `site`: as little known as `unknown`, but no page is left
 */
export type FailureCause = 'part' | 'server' | 'unknown' | 'site'

/** What the last press of "Try again" has found out. */
interface LastTry {
  at: number
  /**
   * - `again`: the page failed once more
   * - `slow`: the website answers, and the page is not there yet
   * - `silent`: the website does not answer
   * - `offline`: there was no connection
   */
  result: 'again' | 'slow' | 'silent' | 'offline'
}

/** What a failed page knows right now. */
export interface Recovery {
  /**
   * - `failed`: nothing is under way
   * - `offline`: the browser sees no network, and the page opens by itself when that is over
   * - `returning`: the connection is back, and the page is on its way
   */
  state: 'failed' | 'offline' | 'returning'
  isTrying: boolean
  lastTry: LastTry | null
  tryAgain: () => void
  /** Opens the page again as soon as the website answers, for whoever has given up a link that waited. */
  openWhenThere: () => void
}

/**
 * Follows a failed page until it opens: the connection, each try, and what came of it.
 *
 * All error pages use it, so that they say and do the same at the same moment. Whatever a page waits for, it opens
 * by itself when the website answers, and never after somebody has gone on to another page. It imports nothing but
 * React and two files that import nothing else, because `global-error.tsx` stands in when other parts could not load.
 * @param open - Opens the page again. It can throw, and it can bring the same failure back.
 * @param asksFirst - Whether `open` loads a new document. A server that does not answer would then put the error
 * page of the browser in the place of ours, so the website is asked for a sign of life first.
 * @param asksAtOnce - Whether the page asks the website as soon as it stands there, because a part of it did not
 * arrive. Then it knows before any press whether the connection is the reason.
 * @param hasFailedAgain - Whether this failure is the result of the last press. It is asked once.
 * @param reopen - What to do when the connection is back.
 * @example
 * const recovery = useRecovery({ open: retry, asksFirst: false, hasFailedAgain: () => false, reopen: reload })
 */
export function useRecovery({
  open,
  asksFirst,
  asksAtOnce = false,
  hasFailedAgain,
  reopen,
}: {
  open: () => void
  asksFirst: boolean
  asksAtOnce?: boolean
  hasFailedAgain: () => boolean
  reopen: () => void
}): Recovery {
  const isOffline = useIsOffline()
  const [isReturning, setIsReturning] = useState(false)
  const [isTrying, setIsTrying] = useState(false)
  const [lastTry, setLastTry] = useState<LastTry | null>(() =>
    hasFailedAgain() ? { at: Date.now(), result: 'again' } : null,
  )
  const reopenRef = useRef(reopen)
  useEffect(() => {
    reopenRef.current = reopen
  })
  const slowTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const endTry = (result: LastTry['result']): void => {
    clearTimeout(slowTimer.current)
    setIsTrying(false)
    setIsReturning(false)
    setLastTry({ at: Date.now(), result })
  }

  /** Ends the questions to the website that are under way. Every new wait, and the end of the page, does it first. */
  const stopRef = useRef((): void => undefined)
  useEffect(() => {
    const comeBack = (): void => {
      stopRef.current()
      setIsReturning(true)
      stopRef.current = whenSiteAnswers(
        () => reopenRef.current(),
        () => endTry('silent'),
      )
    }
    const goAway = (): void => {
      stopRef.current()
      clearTimeout(slowTimer.current)
      setIsReturning(false)
      setIsTrying(false)
    }
    window.addEventListener('online', comeBack)
    window.addEventListener('offline', goAway)
    // Without a network the answer is known, and its return asks.
    if (asksAtOnce && navigator.onLine) {
      let wasSilent = false
      stopRef.current = whenSiteAnswers(
        () => {
          if (wasSilent) reopenRef.current()
        },
        () => {
          wasSilent = true
          endTry('silent')
        },
        1,
      )
    }
    return (): void => {
      stopRef.current()
      clearTimeout(slowTimer.current)
      window.removeEventListener('online', comeBack)
      window.removeEventListener('offline', goAway)
    }
  }, [asksAtOnce])

  return {
    state: isOffline ? 'offline' : isReturning ? 'returning' : 'failed',
    isTrying,
    lastTry,
    openWhenThere: (): void => {
      // The return of the network asks by itself.
      if (isOffline) return
      stopRef.current()
      stopRef.current = whenSiteAnswers(
        () => reopenRef.current(),
        () => endTry('silent'),
        1,
      )
    },
    tryAgain: (): void => {
      if (isTrying) return
      setIsTrying(true)
      setIsReturning(false)
      // A page that failed again has replaced this one by then, so this one is only slow.
      slowTimer.current = setTimeout(() => endTry('slow'), TRY_IS_SLOW_AFTER_MS)
      const tryToOpen = (): void => {
        try {
          open()
        } catch {
          endTry('again')
        }
      }
      // The browser can be wrong about the connection, so the website decides.
      const isOpeningNow = !isOffline && !asksFirst
      stopRef.current()
      if (isOpeningNow) tryToOpen()
      let wasSilent = false
      stopRef.current = whenSiteAnswers(
        () => {
          // A page that was asked for while nothing answered does not come by itself.
          if (!isOpeningNow) tryToOpen()
          else if (wasSilent) reopenRef.current()
        },
        () => {
          wasSilent = true
          endTry(isOffline ? 'offline' : 'silent')
        },
        1,
      )
    },
  }
}

/** Says what happened, in one short sentence. What comes next stands below the button, see {@link describeNext}: a
 * sentence that grows would move the button away from under the pointer.
 * @param cause - What is known about the failure itself. Only an answer of the server proves the connection. `site`
 * is as little known as `unknown`, but no page is left.
 * @example describeFailure(recovery, 'server') // => 'CoreLive had a problem. It is not your connection.'
 */
export function describeFailure(
  { state, lastTry }: Pick<Recovery, 'state' | 'lastTry'>,
  cause: FailureCause,
): string {
  if (state === 'returning') return 'The connection is back.'
  if (state === 'offline') return 'You are offline.'
  if (lastTry?.result === 'silent')
    return 'This website does not answer right now.'
  if (cause === 'part')
    return 'A part of this page did not arrive. “Try again” loads the page anew.'
  if (cause === 'server')
    return 'CoreLive had a problem. It is not your connection.'
  return cause === 'site'
    ? 'CoreLive had a problem with the whole site.'
    : 'CoreLive had a problem on this page.'
}

/** Says what came of the last try, and what happens by itself, or nothing when neither is known.
 * @param advice - What to do after a second failure; on the page of the whole site it is another thing.
 * @param isLinkWaiting - Whether a pressed link waits for the connection. It opens then, and this page does not,
 * unless somebody gives the link up.
 * @example describeNext(recovery, 'The other pages may still work.') // => 'Last try at 10:42:07. It failed again. The other pages may still work.'
 */
export function describeNext(
  {
    state,
    isTrying,
    lastTry,
  }: Pick<Recovery, 'state' | 'isTrying' | 'lastTry'>,
  advice: string,
  isLinkWaiting = false,
): string | null {
  if (isTrying) return null
  const promise = (text: string): string => (isLinkWaiting ? '' : text)
  if (state === 'returning')
    return isLinkWaiting ? '' : 'The page opens in a moment.'
  // With seconds, because two tries can follow each other fast.
  const time = formatClockTime(new Date(lastTry?.at ?? 0), true)
  if (state === 'offline')
    return `${lastTry?.result === 'offline' ? `Still no connection at ${time}. ` : ''}${promise('This page opens by itself when the connection is back.')}`
  if (lastTry === null || lastTry.result === 'offline') return null
  if (lastTry.result === 'silent')
    return `Last try at ${time}. ${promise('This page opens by itself when the website answers.')}`
  return lastTry.result === 'slow'
    ? `Last try at ${time}. It takes longer than usual.`
    : `Last try at ${time}. It failed again. ${advice}`
}
