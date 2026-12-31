import { useRef, type RefObject } from 'react'

/**
 * Returns keyboard focus to the control that opened a dialog once it closes.
 *
 * Radix does this only for a `DialogTrigger`. {@link YearInReviewModal},
 * {@link CategoryManageDialog} and {@link PageHelp} open from buttons elsewhere on the page, so they spread these two
 * handlers on their `DialogContent`.
 * @param fallbackRef - Takes the focus after a dialog that opened by itself, or when the control is gone.
 * @returns Handlers for the opening and the closing of the dialog.
 * @example <DialogContent {...useReturnFocus()}>…</DialogContent>
 */
export function useReturnFocus(fallbackRef?: RefObject<HTMLElement | null>) {
  const openerRef = useRef<Element | null>(null)

  return {
    onOpenAutoFocus: (): void => {
      openerRef.current = document.activeElement
    },
    onCloseAutoFocus: (event: Event): void => {
      event.preventDefault()
      const opener = openerRef.current
      if (
        opener instanceof HTMLElement &&
        opener !== document.body &&
        opener.isConnected
      )
        opener.focus()
      else fallbackRef?.current?.focus()
    },
  }
}
