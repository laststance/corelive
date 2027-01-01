import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react'

/** An open dialog, menu or form over LiveEditor. It owns the keyboard until it closes. */
export const POPUP = '[role=dialog], [data-slot=popover-content]'
/** Where letters are written. */
const FIELD = 'input, textarea, select, [contenteditable]'

/** Gives a menu the way back, without knowing what stands behind it. Null outside LiveEditor. */
export const GoBackContext = createContext<(() => void) | null>(null)

const isIn = (target: EventTarget | null, selector: string): boolean =>
  target instanceof Element && target.closest(selector) !== null

/** Whether somebody pressed a key after the last press of the pointer. */
const lastInput = { isKey: true }

/** Gives the focus to the heading of a view, where the keyboard starts.
 *
 * Its ring is for somebody who uses the keyboard. Chromium would also draw it after a click, because the focus was in
 * a field before.
 * @example focusHeading(heading.current)
 */
export function focusHeading(heading: HTMLElement | null): void {
  heading?.focus({ preventScroll: true, focusVisible: lastInput.isKey })
}

/**
 * The one place that decides who has the keyboard in LiveEditor: it belongs to the note, or to the view over it.
 *
 * - When a menu, a dialog or a view closes, or a button goes away, its owner calls `goBack`.
 * - A letter that is typed while a button has the focus goes into the note.
 * - A press of the pointer leaves the focus in the note. So only the Tab key leads to a button, where Space and
 *   Return press it.
 * - Escape leaves a view, also when the focus is on a button above it.
 *
 * {@link NativeEditor} uses it. Main only gives the window the keyboard, and never decides about a part of it.
 * @param note - The field of the note. It keeps its caret while it is hidden.
 * @param view.title - The id of the heading of the view over the note, or null while the note stands there.
 * @param view.onLeave - Closes that view.
 * @param isLeavingNote - Another note is being opened. The next letters would go into the one before.
 * @returns Puts the focus back to the caret of the note, or to the view over it.
 * @example const goBack = useNoteKeyboard(textarea, { title: null, onLeave: showNote }, isLeavingNote)
 */
export function useNoteKeyboard(
  note: RefObject<HTMLTextAreaElement | null>,
  { title, onLeave }: { title: string | null; onLeave: () => void },
  isLeavingNote: RefObject<boolean>,
): () => void {
  const standing = useRef(title)
  useLayoutEffect(() => {
    standing.current = title
  }, [title])
  // The heading is read from the ref, because a view can have closed in this very moment.
  const [goBack] = useState(() => (): void => {
    if (isLeavingNote.current) return
    if (standing.current)
      focusHeading(document.getElementById(standing.current))
    else note.current?.focus({ preventScroll: true })
  })

  const onKey = useEffectEvent((event: KeyboardEvent): void => {
    const { key, target } = event
    if (event.defaultPrevented || event.metaKey || event.ctrlKey) return
    if (isIn(target, POPUP)) return
    if (title) {
      if (key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      onLeave()
      return
    }
    if (isIn(target, FIELD)) return
    // Without any focus, each key that writes is meant for the note.
    const isMeant =
      target === document.body
        ? /^(.|Enter|Backspace)$/u.test(key)
        : /^\S$/u.test(key)
    // The field has the focus before the browser writes the letter.
    if (isMeant) goBack()
  })
  const onPress = useEffectEvent((event: MouseEvent): void => {
    if (title || isIn(event.target, `${POPUP}, ${FIELD}, label`)) return
    event.preventDefault()
  })
  useEffect(() => {
    const onInput = ({ type }: Event): void => {
      lastInput.isKey = type === 'keydown'
    }
    window.addEventListener('keydown', onInput, true)
    window.addEventListener('pointerdown', onInput, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onPress)
    return (): void => {
      window.removeEventListener('keydown', onInput, true)
      window.removeEventListener('pointerdown', onInput, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onPress)
    }
  }, [])
  return goBack
}

/**
 * Gives the keyboard back at the moment a menu closes, and not when it has faded out.
 *
 * The menus of the header use it. Letters that follow Escape at once would go into the menu that is on its way out.
 * @returns What the content of the menu needs so that it does not move the focus a second time.
 * @example const closing = useMenuFocus(isOpen); return <PopoverContent {...closing} />
 */
export function useMenuFocus(isOpen: boolean): {
  onCloseAutoFocus?: (event: Event) => void
} {
  const goBack = useContext(GoBackContext)
  const wasOpen = useRef(isOpen)
  useLayoutEffect(() => {
    const isClosing = wasOpen.current && !isOpen
    wasOpen.current = isOpen
    // Whoever opens another menu over this one goes on there.
    const isOtherOpen = document.querySelector(
      '[data-slot=popover-content][data-state=open]',
    )
    if (isClosing && !isOtherOpen) goBack?.()
  }, [isOpen, goBack])
  return goBack
    ? { onCloseAutoFocus: (event): void => event.preventDefault() }
    : {}
}
