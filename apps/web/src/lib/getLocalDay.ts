import { toLocalDayKey } from '@/lib/toLocalDayKey'

/** Local calendar day of a finished line.
 * @example getLocalDay(new Date('2026-12-31T15:00:00Z')) // => '2027-01-01' in Tokyo
 */
export function getLocalDay(completedAt: Date): string {
  return toLocalDayKey(
    completedAt,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  )
}
