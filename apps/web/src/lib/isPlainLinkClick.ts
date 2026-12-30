import type { MouseEvent } from 'react'

/**
 * Tells an ordinary click on a link from one that opens it elsewhere.
 *
 * Sidebar links call it so a new tab or window leaves the current page and menu alone.
 * @param event - The link's click event.
 * @returns False for prevented clicks, other buttons and clicks with a modifier key.
 * @example if (!isPlainLinkClick(event)) return
 */
export function isPlainLinkClick(event: MouseEvent): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey
  )
}
