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
 * @param isWhole - Shows every line, also while the page shows one category. Today asks for it, because it has every
 * category itself.
 * @example openDay('2026-12-31') // => '/home?date=2026-12-31'
 */
export function openDay(date: string, { isWhole = false } = {}): void {
  const { search, pathname, hash } = window.location
  const params = new URLSearchParams(search)
  if (isWhole && params.has('category')) params.set('whole', '1')
  const url = buildDateSyncUrl(params.toString(), pathname, date)
  if (url === pathname + search) return
  if (new URLSearchParams(search).has('date'))
    window.history.replaceState(window.history.state, '', url + hash)
  else window.history.pushState({ [DAY_STEP]: true }, '', url + hash)
}

/**
 * Writes into the address which lines the open day shows: every one, or only those of the category that the page
 * shows. So the choice stays after a reload. It is no step of its own, and Back closes the day.
 *
 * Next.js does not hear it, as with the days that follow in an open one: the state that it marked comes back to it. So
 * {@link ContributionGraph} calls it and keeps the choice itself.
 * @example showWholeDay(true) // => '/home?category=2&date=2026-12-31&whole=1'
 */
export function showWholeDay(isWhole: boolean): void {
  const url = new URL(window.location.href)
  if (isWhole) url.searchParams.set('whole', '1')
  else url.searchParams.delete('whole')
  window.history.replaceState(window.history.state, '', url)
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
