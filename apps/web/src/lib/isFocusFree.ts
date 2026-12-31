/**
 * Tells whether the page may move the keyboard after a button did its work.
 *
 * A button that goes away with its message leaves the focus on the page itself. Somebody who went on to
 * another control meanwhile keeps their place. The "Retry" buttons of the Dashboard ask it.
 * @param pressedButton - The button that started the work.
 * @returns True while the focus is still on that button, or nowhere.
 * @example if (isFocusFree(button)) headingRef.current?.focus()
 */
export function isFocusFree(pressedButton: HTMLElement): boolean {
  const { activeElement, body } = document
  return (
    activeElement === null ||
    activeElement === pressedButton ||
    activeElement === body
  )
}
