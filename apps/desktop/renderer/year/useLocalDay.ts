import { toLocalDayKey } from '@corelive/live-editor/day'
import { useSyncExternalStore } from 'react'

/** Midnight, a woken Mac and a flight to another time zone are seen after this time at the latest. */
const LOOK_AGAIN_MS = 10_000

/** Asks for a new look at the clock while a view shows days.
 * @example const stop = subscribe(() => render())
 */
function subscribe(onChange: () => void): () => void {
  const timer = setInterval(onChange, LOOK_AGAIN_MS)
  document.addEventListener('visibilitychange', onChange)
  return (): void => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onChange)
  }
}

/** The day and the zone as one text, so React sees when either changes.
 * @example readLocalDay() // => '2026-12-31 Asia/Tokyo'
 */
function readLocalDay(): string {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
  return `${toLocalDayKey(new Date(), timeZone)} ${timeZone}`
}

/**
 * Gives the calendar day and the time zone that the Mac has now, and keeps them current.
 *
 * {@link YourYear} counts its days with it. The clock is read only while the view is open.
 * @returns Today as YYYY-MM-DD, and the IANA zone.
 * @example const { today, timezone } = useLocalDay()
 */
export function useLocalDay(): { today: string; timezone: string } {
  const now = useSyncExternalStore(subscribe, readLocalDay)
  const space = now.indexOf(' ')
  return { today: now.slice(0, space), timezone: now.slice(space + 1) }
}
