/** How the Mac writes hours, which main reads from its settings when the window opens. */
const HOUR_CYCLE = globalThis.window?.liveEditorAPI?.hourCycle ?? 'h23'

/**
 * Writes the time of a finished line as "14:05" or "2:05 PM", as the Mac does, in the zone that it has now.
 *
 * The lists of {@link YourYear} and {@link NativeDetails} show the day in a heading and only the
 * time in a row. Making a formatter is slow, so a list makes one for all its rows.
 * @param timezone - An IANA zone, from `useLocalDay`.
 * @example lineClock('Asia/Tokyo').format(Date.UTC(2026, 11, 31, 5, 5)) // => '14:05'
 */
export function lineClock(timezone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    // A clock with AM and PM has no zero before a single number.
    hour: HOUR_CYCLE === 'h12' ? 'numeric' : '2-digit',
    minute: '2-digit',
    hourCycle: HOUR_CYCLE,
  })
}
