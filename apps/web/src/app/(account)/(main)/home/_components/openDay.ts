import { buildDateSyncUrl } from '@/lib/buildDateSyncUrl'

/** Marks the step of the browser history that opened a day, so closing it can go back. */
const DAY_STEP = 'coreliveOpenedDay'

/** Tells whether the current step of the history opened a day from this page.
 * @example isDayStep() // => false after a direct link to a day
 */
function isDayStep(): boolean {
  const state: unknown = window.history.state
  return typeof state === 'object' && state !== null && DAY_STEP in state
}

/**
 * Opens the dialog of a day by writing it into the address; {@link ContributionGraph} reads it there.
 *
 * The first day is a new step, so Back closes the dialog and does not leave the page. The days that
 * follow in the open dialog replace it. Today, the chart, the list of days and the journal headings
 * call it. The rest of the address stays.
 * @param date - A YYYY-MM-DD day.
 * @example openDay('2026-12-31') // => '/home?date=2026-12-31'
 */
export function openDay(date: string): void {
  const { search, pathname, hash } = window.location
  const url = buildDateSyncUrl(search, pathname, date)
  if (url === pathname + search) return
  if (new URLSearchParams(search).has('date'))
    window.history.replaceState(window.history.state, '', url + hash)
  else window.history.pushState({ [DAY_STEP]: true }, '', url + hash)
}

/**
 * Takes the day out of the address when its dialog closes. {@link ContributionGraph} calls it.
 * A day from a direct link has no step before it on this page, so its address changes in place.
 * @example closeDay() // => '/home'
 */
export function closeDay(): void {
  const { search, pathname, hash } = window.location
  const url = buildDateSyncUrl(search, pathname, null)
  if (url === pathname + search) return
  if (isDayStep()) window.history.back()
  else window.history.replaceState(null, '', url + hash)
}
