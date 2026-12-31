import { useLayoutEffect } from 'react'

/**
 * Writes the text into the note when it did not come from the keyboard, such as a finished line.
 *
 * While somebody types, the text belongs to the browser, so React writes nothing into the field after each letter.
 * It stands between the field and the layers over it, because React runs their effects in this order, and the
 * layers measure the field with its new text. {@link useEditorInput} keeps the browser's own steps back, because
 * Chromium would write words from before such a change into the new text.
 * @param fieldId - The id of the textarea.
 * @example <FieldText fieldId={id} text={state.text} />
 */
export function FieldText({
  fieldId,
  text,
}: {
  fieldId: string
  text: string
}): null {
  useLayoutEffect(() => {
    const field = document.getElementById(fieldId)
    if (field instanceof HTMLTextAreaElement && field.value !== text)
      field.value = text
  })
  return null
}
