import { useSyncExternalStore } from 'react'

import { openStorage } from '@/lib/openStorage'

const STORAGE_KEY = 'corelive-single-keys'
const listeners = new Set<() => void>()
/** Lasts until the page closes when the browser blocks storage. */
let choiceOfThisPage: boolean | null = null

/** Reads the saved choice; single keys are on until somebody turns them off. */
function readSingleKeys(): boolean {
  return choiceOfThisPage ?? openStorage()?.getItem(STORAGE_KEY) !== 'off'
}

/** Listens for a change on this page and in other tabs.
 * @example const stop = subscribe(onChange)
 */
function subscribe(onChange: () => void): () => void {
  const handleStorage = (event: StorageEvent): void => {
    if (event.key !== STORAGE_KEY) return
    choiceOfThisPage = null
    onChange()
  }
  listeners.add(onChange)
  window.addEventListener('storage', handleStorage)
  return (): void => {
    listeners.delete(onChange)
    window.removeEventListener('storage', handleStorage)
  }
}

/**
 * Turns the keys without a modifier (`/` and `?`) on or off in this browser.
 * People who speak to their computer need the switch: dictated text would press them (WCAG 2.1.4).
 * The Keyboard section of Settings calls it.
 * @example setSingleKeysOn(false)
 */
export function setSingleKeysOn(isOn: boolean): void {
  choiceOfThisPage = isOn
  try {
    openStorage()?.setItem(STORAGE_KEY, isOn ? 'on' : 'off')
  } catch {
    // Full storage keeps the choice until the page closes.
  }
  for (const listener of listeners) listener()
}

/**
 * Tells whether single keys work, for the switch and for {@link useSingleKey}.
 * @returns True on the server, because the saved choice is only known in the browser.
 * @example const areKeysOn = useSingleKeysOn()
 */
export function useSingleKeysOn(): boolean {
  return useSyncExternalStore(subscribe, readSingleKeys, () => true)
}
