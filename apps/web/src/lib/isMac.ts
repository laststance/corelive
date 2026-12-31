/**
 * Tells whether the browser runs on a Mac, where CoreLive can open.
 * {@link WriteLineButton} asks it, because a link to the app does nothing anywhere else.
 * @returns
 * - true on a Mac
 * - false on a phone, a tablet or a PC; an iPad calls itself a Macintosh, but has a touch screen
 * @example isMac() // => true
 */
export function isMac(): boolean {
  return (
    navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints <= 1
  )
}
