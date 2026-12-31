import { useLayoutEffect, useRef } from 'react'

/**
 * Writes the text into the note when it did not come from the keyboard, such as a finished line.
 *
 * While somebody types, the text belongs to the browser, so Command+Z takes back whole words as in
 * every field of a Mac. A textarea with a `value` or a `defaultValue` cannot do that: React writes
 * it into the element after each letter, and then the browser takes back single letters.
 * It stands between the field and the layers over it, because React runs their effects in this
 * order, and the layers measure the field with its new text.
 *
 * Chromium keeps its undo steps when a script changes the text. A step from before the change would
 * then write old words into the new text, so this lets it undo and redo only what was typed since.
 * @param fieldId - The id of the textarea.
 * @param noteId - The note that is open. Another one starts without steps, also when its text is the same.
 * @example <FieldText fieldId={id} noteId={categoryId} text={state.text} />
 */
export function FieldText({
  fieldId,
  noteId,
  text,
}: {
  fieldId: string
  noteId: string | null
  text: string
}): null {
  /** What the browser can take back and bring again in the text that this wrote last. */
  const history = useRef({ writtenText: '', isTyped: false, undone: 0 })
  useLayoutEffect(() => {
    const field = document.getElementById(fieldId)
    if (!(field instanceof HTMLTextAreaElement) || field.value === text) return
    field.value = text
    history.current = { writtenText: field.value, isTyped: false, undone: 0 }
  })
  useLayoutEffect(() => {
    const field = document.getElementById(fieldId)
    if (field instanceof HTMLTextAreaElement)
      history.current = { writtenText: field.value, isTyped: false, undone: 0 }
  }, [fieldId, noteId])
  useLayoutEffect(() => {
    const field = document.getElementById(fieldId)
    if (!(field instanceof HTMLTextAreaElement)) return
    const guard = (event: InputEvent): void => {
      const { isTyped, undone } = history.current
      const isStale =
        (event.inputType === 'historyUndo' && !isTyped) ||
        (event.inputType === 'historyRedo' && undone === 0)
      if (isStale) event.preventDefault()
    }
    const count = (event: Event): void => {
      const { inputType } = event as InputEvent
      const { writtenText, undone } = history.current
      if (inputType === 'historyUndo')
        history.current = {
          writtenText,
          // Back at the written text, only steps from before it are left.
          isTyped: field.value !== writtenText,
          undone: undone + 1,
        }
      else
        history.current = {
          writtenText,
          isTyped: true,
          undone: inputType === 'historyRedo' ? undone - 1 : 0,
        }
    }
    field.addEventListener('beforeinput', guard)
    field.addEventListener('input', count)
    return (): void => {
      field.removeEventListener('beforeinput', guard)
      field.removeEventListener('input', count)
    }
  }, [fieldId])
  return null
}
