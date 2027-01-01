import { useRef, type KeyboardEvent, type MouseEvent } from 'react'

/** Lets a held key do nothing more until it comes up. It belongs to the button that it pressed.
 * Chromium presses a button again and again while Return is held, and after a press the focus can go back to the
 * note, where the same Return would replace what is selected.
 * @example holdKey('Enter')
 */
function holdKey(code: string): void {
  const ignore = (event: globalThis.KeyboardEvent): void => {
    if (event.repeat && event.code === code) event.preventDefault()
  }
  const release = (event: Event): void => {
    // Another app gets the end of the key when the window loses the focus.
    if (event instanceof window.KeyboardEvent && event.code !== code) return
    window.removeEventListener('keydown', ignore, true)
    window.removeEventListener('keyup', release, true)
    window.removeEventListener('blur', release)
  }
  window.addEventListener('keydown', ignore, true)
  window.addEventListener('keyup', release, true)
  window.addEventListener('blur', release)
}

/**
 * Lets a press count only while the button says what it said when the press began.
 *
 * An update takes its steps by itself, also between the two ends of a press or during a held key. The buttons of
 * {@link UpdateButton} and {@link UpdateLine} use it, so that nobody restarts CoreLive with a press on Download.
 * @param words - What the button is about now, such as the sentence beside it.
 * @returns
 * - `begin`: handlers for the button, which see the press begin
 * - `isMeant`: for `onClick`; false for the second half of a double-click and for a press that began before a change
 * @example
 * const press = useSteadyPress(update.message)
 * <Button {...press.begin} onClick={(event) => press.isMeant(event) && restart()} />
 */
export function useSteadyPress(words: string) {
  const beganAt = useRef<string | null>(null)
  return {
    begin: {
      onPointerDown: (): void => {
        beganAt.current = words
      },
      onKeyDown: ({ code, repeat }: KeyboardEvent): void => {
        // Tab only passes by.
        if (repeat || !/Enter|Space/.test(code)) return
        beganAt.current = words
        holdKey(code)
      },
    },
    isMeant: ({ detail }: MouseEvent): boolean => {
      // A screen reader presses without a beginning.
      const began = beganAt.current ?? words
      beganAt.current = null
      return detail <= 1 && began === words
    },
  }
}
