import { useRef, type KeyboardEvent, type MouseEvent } from 'react'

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
      onKeyDown: (event: KeyboardEvent): void => {
        // Chromium presses a button again and again while Return is held.
        if (event.repeat) event.preventDefault()
        else beganAt.current = words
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
