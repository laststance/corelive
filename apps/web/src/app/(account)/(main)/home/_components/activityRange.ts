import { useSyncExternalStore } from 'react'

import { openStorage } from '@/lib/openStorage'

import type { ActivityPeriod } from './recentActivity'

/** What Activity shows: the year as a heatmap, or the last days as bars. */
export type ActivityRange = 'year' | ActivityPeriod

const STORAGE_KEY = 'corelive-activity-range'
const listeners = new Set<() => void>()
/** Lasts until the page closes when the browser blocks storage. */
let choiceOfThisPage: ActivityRange | null = null

/** Reads the saved choice; the year is there until somebody chooses something else. */
function readActivityRange(): ActivityRange {
  if (choiceOfThisPage !== null) return choiceOfThisPage
  const saved = openStorage()?.getItem(STORAGE_KEY)
  if (saved === '30') return 30
  return saved === '7' ? 7 : 'year'
}

/** Subscribes {@link useActivityRange} to {@link setActivityRange}. */
function subscribe(onChange: () => void): () => void {
  listeners.add(onChange)
  return (): void => {
    listeners.delete(onChange)
  }
}

/**
 * Chooses what Activity shows, and keeps it in this browser for the next visit.
 * {@link ActivityRangeSwitch} calls it.
 * @example setActivityRange(30)
 */
export function setActivityRange(range: ActivityRange): void {
  choiceOfThisPage = range
  try {
    openStorage()?.setItem(STORAGE_KEY, String(range))
  } catch {
    // Full storage keeps the choice until the page closes.
  }
  for (const listener of listeners) listener()
}

/**
 * Tells what Activity shows.
 * @returns The year on the server, because the saved choice is only known in the browser.
 * @example const range = useActivityRange()
 */
export function useActivityRange(): ActivityRange {
  return useSyncExternalStore(subscribe, readActivityRange, () => 'year')
}
