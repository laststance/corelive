/** Whether this browser writes 3:50 PM or 15:50. Midnight is 00 and never 24. */
const usesTwelveHours = (): boolean =>
  new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions()
    .hour12 === true

/**
 * Formats the time of a finished line, with 12 or 24 hours like the rest of the person's browser.
 *
 * Single source for every surface that lists a finished line: today, the journal and the day dialog.
 * The words stay English, like the page.
 *
 * @param when - Timestamp the line was finished.
 * @returns `"18:47"`, or `"6:47 PM"` where people write that.
 * @example
 * formatClockTime(new Date('2026-05-10T18:47:00')) // => "18:47"
 */
export const formatClockTime = (when: Date): string =>
  when.toLocaleTimeString(
    'en-US',
    usesTwelveHours()
      ? { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }
      : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  )
