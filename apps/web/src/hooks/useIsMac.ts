import { useSyncExternalStore } from 'react'

import { isMac } from '@/lib/isMac'

/** The device does not change while the page is open. */
const subscribeToNothing = () => () => undefined

/**
 * Tells whether the page is open on a Mac, where CoreLive can be.
 *
 * The server does not know, so the first paint takes a Mac for granted and the browser corrects it.
 * The Dashboard and Settings offer to open CoreLive with it.
 * @returns true on the server and on a Mac; false on a phone and a PC.
 * @example const isOnMac = useIsMac()
 */
export function useIsMac(): boolean {
  return useSyncExternalStore(subscribeToNothing, isMac, () => true)
}
