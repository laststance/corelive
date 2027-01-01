import { useSyncExternalStore } from 'react'

/**
 * Follows a media query, for behavior that a class cannot change.
 * EXP+ uses it, because a narrow window has no room for a list beside a category.
 * @param query - A media query with its parentheses.
 * @returns Whether it matches now; false on the server.
 * @example const isNarrow = useMediaQuery('(max-width: 1023px)')
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return (): void => list.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}
