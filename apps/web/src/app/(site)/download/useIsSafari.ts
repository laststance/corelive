import { useSyncExternalStore } from 'react'

import { isSafari } from './isSafari'

/** The browser never changes while a page is open. */
const subscribeToNothing = () => (): void => {}

/**
 * Tells a page which of the two files the visitor gets.
 * @returns
 * - true in Safari on a Mac, which gets the ZIP
 * - false in every other browser, on the server and without scripts; the DMG is never wrong
 * @example const isInSafari = useIsSafari()
 */
export function useIsSafari(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => isSafari(navigator.userAgent),
    () => false,
  )
}
