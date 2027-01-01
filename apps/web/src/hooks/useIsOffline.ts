import { useSyncExternalStore } from 'react'

/** Tells when the connection goes or comes back.
 * @example useSyncExternalStore(subscribe, () => !navigator.onLine, () => false)
 */
function subscribe(onChange: () => void): () => void {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return (): void => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

/**
 * Tells whether the browser knows that it has no connection, and draws again when that changes.
 *
 * Every error page uses it, so that all of them say the same at the same moment. It imports nothing but
 * React, because `global-error.tsx` stands in when other parts of the app could not load.
 * @returns false on the server, and while the browser sees a network.
 * @example const isOffline = useIsOffline()
 */
export function useIsOffline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => !navigator.onLine,
    () => false,
  )
}
