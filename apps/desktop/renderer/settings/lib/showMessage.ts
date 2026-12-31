/**
 * Brings a message into view once, when it appears.
 *
 * React calls a ref again when it gets a new function, so this one stands outside of the
 * switch rows that use it: a later render must not pull back someone who scrolled on.
 * @param message - The element, or null when it goes away.
 * @example <p ref={showMessage}>Could not change this setting.</p>
 */
export function showMessage(message: HTMLElement | null): void {
  message?.scrollIntoView({ block: 'nearest' })
}
