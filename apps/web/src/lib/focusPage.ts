/**
 * Puts the keyboard at the page when it stands nowhere.
 *
 * A control that goes away takes the focus with it, and the next Tab would start at the top of the page. A failed page
 * that came back calls it, and {@link OfflineNotice} after Cancel. Give React a moment to take the control away first.
 * @example setTimeout(focusPage)
 */
export function focusPage(): void {
  if (document.activeElement !== document.body) return
  document
    .querySelector<HTMLElement>('main[tabindex], #main-content, #content')
    ?.focus({ preventScroll: true })
}
