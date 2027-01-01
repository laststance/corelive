import type { KeyboardEvent } from 'react'

/** Lets a held Return or Space press a button once, and do nothing more until it comes up.
 *
 * Chromium presses a button again and again while Return is held. After a press the focus can also go back to the
 * note, where the same Return would replace what is selected. The buttons of an update use it as `onKeyDown`.
 * @example <Button onKeyDown={pressOnce} onClick={download} />
 */
export function pressOnce(event: KeyboardEvent): void {
  const { code } = event
  if (!/Enter|Space/.test(code)) return
  // It went down somewhere else, perhaps in another app.
  if (event.repeat) {
    event.preventDefault()
    return
  }
  const guard = (next: globalThis.KeyboardEvent): void => {
    if (next.code !== code) return
    if (next.type === 'keydown' && next.repeat) {
      next.preventDefault()
      next.stopPropagation()
      return
    }
    // The key came up, or it goes down anew after another app has seen it come up.
    window.removeEventListener('keydown', guard, true)
    window.removeEventListener('keyup', guard, true)
  }
  window.addEventListener('keydown', guard, true)
  window.addEventListener('keyup', guard, true)
}
