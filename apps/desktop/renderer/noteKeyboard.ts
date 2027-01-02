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

/** An open dialog, menu or form over LiveEditor. It owns the keyboard until it closes; one that fades out is closed. */
export const POPUP =
  '[role=dialog]:not([data-state=closed]), [data-slot=popover-content]:not([data-state=closed])'
/** Where letters are written. */
const FIELD = 'input, textarea, select, [contenteditable]'

/** Gives a menu the way back, without knowing what stands behind it. Null outside LiveEditor. */
export const GoBackContext = createContext<(() => void) | null>(null)

const isIn = (target: EventTarget | null, selector: string): boolean =>
  target instanceof Element && target.closest(selector) !== null

/** Whether somebody pressed a key after the last press of the pointer. */
const lastInput = { isKey: true }

/** Whether the note has the focus only until the page goes on, see {@link waitInNote}. */
const isWaiting = { current: false }

/**
 * Lets the page stand still for main, with the focus in the note already.
 *
 * macOS takes the keys also while the page stands still, and an input method begins its word in the field that has the
 * focus then. When the focus goes to the note only afterwards, Chromium never says that this word has ended (#484).
 *
 * @param goBack - Gives the note the focus.
 * @param wait - Stands still until main has answered.
 * @param isOpen - Whether the note that was asked for is open then. Without it, the focus goes back in the same moment,
 * so that the keys that came meanwhile go where the writer meant them.
 * @returns What `wait` returns.
 * @example const outcome = waitInNote(goBack, () => store.categoryCommand(command), () => isOpen(command.categoryId))
 */
export function waitInNote<T>(
  goBack: () => void,
  wait: () => T,
  isOpen: () => boolean,
): T {
  const before = document.activeElement
  isWaiting.current = true
  try {
    goBack()
    return wait()
  } finally {
    isWaiting.current = false
    if (!isOpen() && before instanceof HTMLElement)
      before.focus({ preventScroll: true })
  }
}

/** Gives the focus to where the keyboard starts: the heading of a view, or the first control of ⋯.
 *
 * Its ring is for somebody who uses the keyboard. Chromium would also draw it after a click, because the focus was in
 * a field before.
 * @example focusStart(heading.current)
 */
export function focusStart(start: HTMLElement | null): void {
  start?.focus({ preventScroll: true, focusVisible: lastInput.isKey })
}

/**
 * The one place that decides who has the keyboard in LiveEditor: it belongs to the note, or to the view over it.
 *
 * - When a menu, a dialog or a view closes, or a button goes away, its owner calls `goBack`.
 * - A letter that is typed while a button has the focus goes into the note, and never replaces what is selected there.
 * - A press of the pointer leaves the focus in the note. So only the Tab key leads to a button, where Space and
 *   Return press it. While a word is not confirmed, such as a Japanese one, the press ends it by taking the focus.
 * - Escape leaves a view, also when the focus is on a button above it.
 * - A word of an input method ends when macOS has finished it, also when Chromium does not say so.
 *
 * {@link NativeEditor} uses it. Main only gives the window the keyboard, and never decides about a part of it.
 * @param note - The field of the note. It keeps its caret while it is hidden.
 * @param view.title - The id of the heading of the view over the note, or null while the note stands there.
 * @param view.onLeave - Closes that view.
 * @returns Puts the focus back to the caret of the note, or to the view over it.
 * @example const goBack = useNoteKeyboard(textarea, { title: null, onLeave: showNote })
 */
export function useNoteKeyboard(
  note: RefObject<HTMLTextAreaElement | null>,
  { title, onLeave }: { title: string | null; onLeave: () => void },
): () => void {
  const standing = useRef(title)
  useLayoutEffect(() => {
    standing.current = title
  }, [title])
  // The heading is read from the ref, because a view can have closed in this very moment.
  const [goBack] = useState(() => (): void => {
    if (standing.current) focusStart(document.getElementById(standing.current))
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
    if (!isMeant) return
    const field = note.current
    field?.setSelectionRange(field.selectionEnd, field.selectionEnd)
    // The field has the focus before the browser writes the letter.
    goBack()
  })
  const isWordOpen = useRef(false)
  const onInsert = useEffectEvent((event: InputEvent): void => {
    const field = note.current
    // While a word is open, every key belongs to it, also an arrow, Escape or a chosen candidate. A key that writes
    // beside it shows that macOS has finished the word. Chromium forgets to say that when the word began while the page
    // stood still, and CoreLive would save nothing more (#484). A paste can come while the word is open.
    const isTyped = /^insert(?:Text|LineBreak)$/.test(event.inputType)
    if (!field || !isWordOpen.current || event.isComposing || !isTyped) return
    if (event.target !== field) return
    // Losing the focus ends the word in Chromium, and the caret stays where it is.
    field.blur()
    field.focus({ preventScroll: true })
  })
  const onPress = useEffectEvent((event: MouseEvent): void => {
    if (isWordOpen.current) return
    if (title || isIn(event.target, `${POPUP}, ${FIELD}, label`)) return
    event.preventDefault()
  })
  useEffect(() => {
    const onInput = ({ type }: Event): void => {
      lastInput.isKey = type === 'keydown'
    }
    const onWord = ({ type }: Event): void => {
      isWordOpen.current = type === 'compositionstart'
    }
    window.addEventListener('compositionstart', onWord)
    window.addEventListener('compositionend', onWord)
    window.addEventListener('keydown', onInput, true)
    window.addEventListener('pointerdown', onInput, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onPress)
    window.addEventListener('beforeinput', onInsert, true)
    return (): void => {
      window.removeEventListener('compositionstart', onWord)
      window.removeEventListener('compositionend', onWord)
      window.removeEventListener('keydown', onInput, true)
      window.removeEventListener('pointerdown', onInput, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onPress)
      window.removeEventListener('beforeinput', onInsert, true)
    }
  }, [])
  return goBack
}

/**
 * Gives the keyboard back at the moment a menu closes, and not when it has faded out.
 *
 * The menus of the header use it, and the one of a finished line. Keys that follow Escape at once would go into the menu
 * that is on its way out, and Return would choose there.
 * @param goBackTo - Gives the focus to something else than the note, or the view over it.
 * @returns What the content of the menu needs so that it does not move the focus a second time.
 * @example const closing = useMenuFocus(isOpen); return <PopoverContent {...closing} />
 */
export function useMenuFocus(
  isOpen: boolean,
  goBackTo?: () => void,
): {
  onCloseAutoFocus?: (event: Event) => void
  onFocusOutside?: (event: Event) => void
} {
  const goBackToNote = useContext(GoBackContext)
  const goBack = goBackTo ?? goBackToNote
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
    ? {
        onCloseAutoFocus: (event): void => event.preventDefault(),
        // The form of a new category has to be there still when main refuses its name.
        onFocusOutside: (event): void => {
          if (isWaiting.current) event.preventDefault()
        },
      }
    : {}
}
