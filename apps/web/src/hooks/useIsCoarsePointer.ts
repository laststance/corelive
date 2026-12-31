import { useSyncExternalStore } from 'react'

const COARSE_POINTER_QUERY = '(pointer: coarse)'

/** Listens for a change of the main pointer, such as a mouse connected to a tablet.
 * @example const stop = subscribe(onChange)
 */
function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(COARSE_POINTER_QUERY)
  query.addEventListener('change', onChange)
  return (): void => query.removeEventListener('change', onChange)
}

/**
 * Tells whether a finger is the main pointer, for sizes that a class cannot set.
 * The heatmap uses it, because its cells are SVG numbers.
 * @returns True on a touch screen; false on the server and with a mouse.
 * @example const isCoarsePointer = useIsCoarsePointer()
 */
export function useIsCoarsePointer(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(COARSE_POINTER_QUERY).matches,
    () => false,
  )
}
