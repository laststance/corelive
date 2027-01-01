import { toLocalDayKey } from '@/lib/toLocalDayKey'
import type { DayDetailTask } from '@/server/schemas/completed'

/**
 * Groups journal entries under the local calendar day they were completed on, newest day first.
 * The Journal and an open category of EXP+ call it for the pages loaded so far.
 * @param entries - Loaded entries, newest first.
 * @returns Pairs of a YYYY-MM-DD day and its entries.
 * @example groupEntriesByDay(entries) // => [['2026-12-30', [entry]], ['2026-12-29', [entry, entry]]]
 */
export function groupEntriesByDay(
  entries: DayDetailTask[],
): [day: string, entries: DayDetailTask[]][] {
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const entriesByDay = new Map<string, DayDetailTask[]>()
  for (const entry of entries) {
    const day = toLocalDayKey(entry.completedAt, browserZone)
    entriesByDay.set(day, [...(entriesByDay.get(day) ?? []), entry])
  }
  return [...entriesByDay].sort(([left], [right]) => right.localeCompare(left))
}
