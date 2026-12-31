import { useEffect, useEffectEvent } from 'react'

/**
 * Listens for the next day (`j` or Right) and the previous day (`k` or Left) while
 * `isOpen` is true, dispatching to `onPrev` / `onNext` callbacks. Powers the
 * DayDetailDialog's day-stepping. Esc handling
 * is delegated to the underlying Radix Dialog so this hook does not double-
 * handle dismiss.
 *
 * **Typing guard:** when the keydown target is `<input>`, `<textarea>`, or any
 * `contentEditable` element (e.g., LiveEditor's editor), the shortcut is
 * suppressed. Without this, pressing `j` would BOTH insert a literal character
 * AND step the dialog — confusing and destructive.
 *
 * **Stability:** `useEffectEvent` (React 19) wraps the callbacks so the
 * `keydown` listener always sees the latest `onPrev` / `onNext` without
 * forcing the effect to re-attach on every render. That keeps `[isOpen]` as
 * the only dep — fewer listener cycles, fewer race windows.
 *
 * **Lifecycle:** mount this hook from the component that owns the dialog
 * (`DayDetailDialog`) so the `keydown` listener attaches when the dialog
 * opens and detaches when it closes. A global listener over the whole app
 * would be wider than the shortcut's intent and could collide with other
 * focused widgets.
 *
 * @param options.isOpen - When true, the listener is attached; when false, it is removed.
 * @param options.onPrev - Called on `k` and Left; expected to step the dialog one day back.
 * @param options.onNext - Called on `j` and Right; expected to step the dialog one day forward.
 * @example
 * useKeyboardNav({
 *   isOpen: selectedDate !== null,
 *   onPrev: () => onNavigate?.(-1),
 *   onNext: () => onNavigate?.(1),
 * })
 */
export function useKeyboardNav({
  isOpen,
  onPrev,
  onNext,
  hasLetters = true,
}: {
  isOpen: boolean
  onPrev: () => void
  onNext: () => void
  /** False leaves only the arrow keys, for people who turned single letters off. */
  hasLetters?: boolean
}): void {
  const handlePrev = useEffectEvent(onPrev)
  const handleNext = useEffectEvent(onNext)

  useEffect(() => {
    if (!isOpen) return undefined

    function handleKey(event: KeyboardEvent): void {
      // IME composition guard — Japanese/Chinese/Korean input methods fire
      // a keydown with `isComposing=true` (legacy `keyCode === 229`) before
      // the composition resolves. Without this, pressing `j` to seed じ (ji)
      // in romaji input would both feed the composition buffer AND step the
      // dialog. The repo CLAUDE.md tags this as a JP-user-facing usability
      // path, so this guard runs before the INPUT/TEXTAREA check.
      if (event.isComposing || event.keyCode === 229) return

      // Skip navigation while the user is typing — otherwise `j` / `k`
      // would both insert a literal character and step the dialog.
      const target = event.target as HTMLElement | null
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable
      ) {
        return
      }

      // A shortcut of the browser, such as Command+Left for Back, is not ours.
      if (event.metaKey || event.ctrlKey || event.altKey) return

      if (!hasLetters && (event.key === 'j' || event.key === 'k')) return

      if (event.key === 'j' || event.key === 'ArrowRight') {
        event.preventDefault()
        handleNext()
      } else if (event.key === 'k' || event.key === 'ArrowLeft') {
        event.preventDefault()
        handlePrev()
      }
    }

    window.addEventListener('keydown', handleKey)
    return (): void => window.removeEventListener('keydown', handleKey)
  }, [isOpen, hasLetters])
}
