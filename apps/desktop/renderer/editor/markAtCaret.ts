import { lineMarkAt } from '@corelive/live-editor/line-marks'

/** A second press at the same place sooner than this belongs to a double click. */
const DOUBLE_CLICK_MS = 500

/** Tells whether the next letter would go before or into a mark, or replace a part of one.
 * With the mark hidden, such a caret looks as if it stood at the first word of the line.
 * @example isCaretAtMark() // => true with the caret before "- [x] Ship it"
 */
function isCaretAtMark(): boolean {
  const field = document.activeElement
  if (!(field instanceof HTMLTextAreaElement)) return false
  const { value, selectionStart, selectionEnd } = field
  const isCaret = selectionStart === selectionEnd
  return [selectionStart, selectionEnd].some((place) => {
    const mark = lineMarkAt(value, place)
    if (!mark || place >= mark.end) return false
    // A selection that starts before the mark takes all of it, as it takes the words.
    return isCaret || place > mark.start
  })
}

/**
 * Watches whether the note has to show its marks as characters, because the caret stands before or in one.
 *
 * A hidden mark has no width, so two places of the caret look the same: one before the mark, where a pasted
 * line belongs, and one behind it, where a letter belongs. With the mark in sight nobody has to guess. This
 * only reads the selection. It never moves the caret, and every key does what it does in any text field.
 *
 * Showing and hiding moves the words, so nothing changes while the mouse is down, or before a double click
 * could end: the press would mean other words than those under the pointer. A key ends that wait.
 * {@link SharedEditorSurface} gives it to `useSyncExternalStore`.
 * @returns A store for `useSyncExternalStore`: how to hear of a change, and the answer.
 * @example
 * const [marks] = useState(watchMarkAtCaret)
 * const showsMarks = useSyncExternalStore(marks.subscribe, marks.isAtMark)
 */
export function watchMarkAtCaret(): {
  subscribe: (onChange: () => void) => () => void
  isAtMark: () => boolean
} {
  let isShown = false
  let isPressed = false
  let release: ReturnType<typeof setTimeout> | undefined
  return {
    isAtMark: () => {
      if (!isPressed) isShown = isCaretAtMark()
      return isShown
    },
    subscribe: (onChange) => {
      const endPress = (): void => {
        clearTimeout(release)
        isPressed = false
        onChange()
      }
      const onDown = (): void => {
        clearTimeout(release)
        isPressed = true
      }
      const onUp = (): void => {
        clearTimeout(release)
        release = setTimeout(endPress, DOUBLE_CLICK_MS)
      }
      const events = [
        ['pointerdown', onDown],
        ['pointerup', onUp],
        ['pointercancel', onUp],
        ['keydown', endPress],
        ['selectionchange', onChange],
      ] as const
      for (const [name, listener] of events)
        document.addEventListener(name, listener, true)
      return (): void => {
        clearTimeout(release)
        isPressed = false
        for (const [name, listener] of events)
          document.removeEventListener(name, listener, true)
      }
    },
  }
}
