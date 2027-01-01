import { useRef, type RefObject } from 'react'

import { useUpdateEffect } from '@/hooks/use-update-effect'
import { isFocusFree } from '@/lib/isFocusFree'

/**
 * Gives the keyboard a place after a retry, because the button goes away with its message.
 *
 * {@link ExpView} and {@link CategoryLines} use it. A retry that fails leaves the focus on its button, and a page
 * that recovers by itself later moves nobody.
 * @param targetRef - What takes the place of the message.
 * @param message - What the page says now; the focus moves only when it changes.
 * @returns Asks again for a button that was pressed; `ask` says whether it worked.
 * @example const askAgain = useRetryFocus(listRef, hasFailed); void askAgain(button, refetch)
 */
export function useRetryFocus(
  targetRef: RefObject<HTMLElement | null>,
  message: string | boolean,
): (button: HTMLButtonElement, ask: () => Promise<boolean>) => Promise<void> {
  const pressed = useRef<HTMLButtonElement | null>(null)
  useUpdateEffect(() => {
    const button = pressed.current
    // Nothing has taken the place of the message yet while the next answer is on its way.
    if (!button || button.isConnected || !targetRef.current) return
    pressed.current = null
    if (isFocusFree(button)) targetRef.current.focus()
  }, [message])

  return async (button, ask): Promise<void> => {
    pressed.current = button
    const hasWorked = await ask()
    // The button is still there, and a recovery that comes later is not its work.
    if (!hasWorked) pressed.current = null
  }
}
