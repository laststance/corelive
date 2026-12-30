import { useRef } from 'react'

/**
 * Returns keyboard focus to the control that opened a dialog once it closes.
 *
 * Radix does this only for a `DialogTrigger`. {@link YearInReviewModal} and
 * {@link CategoryManageDialog} open from buttons elsewhere on the page, so they spread these two
 * handlers on their `DialogContent`. A control that is gone by then is left alone.
 * @returns Handlers for the opening and the closing of the dialog.
 * @example <DialogContent {...useReturnFocus()}>…</DialogContent>
 */
export function useReturnFocus() {
  const openerRef = useRef<Element | null>(null)

  return {
    onOpenAutoFocus: (): void => {
      openerRef.current = document.activeElement
    },
    onCloseAutoFocus: (event: Event): void => {
      event.preventDefault()
      if (openerRef.current instanceof HTMLElement) openerRef.current.focus()
    },
  }
}
