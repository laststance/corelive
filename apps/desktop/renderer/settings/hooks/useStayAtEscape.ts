import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'

/**
 * Keeps Settings open at Escape while a form in sight waits for Save, wherever the keyboard is.
 *
 * {@link ElectronSettingsPage} closes the window at every Escape that nobody has taken. It listens on `window`, so this
 * one on `document` is asked first, and a dialog, the search and the form itself before both.
 * Daily lines and Categories call it.
 *
 * @param isWaiting - The section can be seen, and its form has a change that is not saved.
 * @param explain - Says below the form what to press first. It has to stay the same function.
 * @example useStayAtEscape(isSelected && isChanged, explain)
 */
export function useStayAtEscape(isWaiting: boolean, explain: () => void): void {
  useCycleEffect(() => {
    if (!isWaiting) return
    const stay = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing)
        return
      event.preventDefault()
      explain()
    }
    document.addEventListener('keydown', stay)
    return (): void => document.removeEventListener('keydown', stay)
  }, [isWaiting, explain])
}
