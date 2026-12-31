import { useRef, type PointerEvent } from 'react'

/**
 * Brings somebody who looked into a menu back to where they were writing.
 *
 * A menu gives the focus back to its button, where the next letters would be lost. Whoever opened it
 * with the pointer while writing means to write on; whoever came with the Tab key stays at the button.
 * {@link SharedCategoryPicker} and {@link WindowOptions} use it for their popovers.
 * @returns Two handlers: one for the button, one for `onCloseAutoFocus` of the popover.
 * @example
 * const { onPointerDown, onCloseAutoFocus } = useReturnToNote()
 */
export function useReturnToNote() {
  const note = useRef<HTMLTextAreaElement | null>(null)
  return {
    onPointerDown: ({ currentTarget }: PointerEvent<HTMLElement>): void => {
      // The press that closes the menu comes from inside it.
      if (currentTarget.getAttribute('aria-expanded') === 'true') return
      const { activeElement } = document
      note.current =
        activeElement instanceof HTMLTextAreaElement ? activeElement : null
    },
    onCloseAutoFocus: (event: Event): void => {
      const field = note.current
      // The next menu can be opened with a key, which means its button.
      note.current = null
      if (!field?.isConnected) return
      event.preventDefault()
      const { activeElement } = document
      const isLeft =
        activeElement !== document.body &&
        !(event.target instanceof Node && event.target.contains(activeElement))
      // The menu fades out first. Whoever has pressed something else meanwhile stays there.
      if (isLeft) return
      field.focus({ preventScroll: true })
    },
  }
}
