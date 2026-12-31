/**
 * Takes the focus when a new part replaces the button that was pressed.
 *
 * Without it the focus falls to the page, where Escape and Tab do nothing useful. The category
 * menu, the category form and Sync details use it as a ref. It is one fixed function, because
 * React calls a ref function that is new on each render again.
 * @param control - The element to focus, or null when it goes away.
 * @example <Button ref={focusOnMount}>Back</Button>
 */
export function focusOnMount(control: HTMLElement | null): void {
  control?.focus()
}
