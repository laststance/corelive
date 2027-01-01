import { z } from 'zod'

const STORAGE_KEY = 'corelive-caret'
const CaretPlaceSchema = z.object({
  noteId: z.string(),
  /** How long the text was. A text of another length has changed, and the place means nothing in it. */
  textLength: z.number().int().nonnegative(),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
})

/** Where the caret stood in the note that was open last. It holds numbers only and no writing. */
type CaretPlace = z.infer<typeof CaretPlaceSchema>

/**
 * Remembers the caret over a restart, for example after the move to the Applications folder.
 *
 * {@link DurableEditorStore} calls it when main asks to save before the window hides or CoreLive quits.
 * @example keepCaretPlace({ noteId, textLength: 12, start: 4, end: 4 })
 */
export function keepCaretPlace(place: CaretPlace): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(place))
  } catch {
    // Without it the note opens at its usual place.
  }
}

/** Drops the place, because the writer goes on in the note.
 * @example forgetCaretPlace()
 */
export function forgetCaretPlace(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing was kept either.
  }
}

/** Reads where the caret stood in this note. It is good for one start only.
 * @returns The place, or null when another note was open last or its text has changed.
 * @example takeCaretPlace(noteId, text.length)?.start
 */
export function takeCaretPlace(
  noteId: string,
  textLength: number,
): CaretPlace | null {
  try {
    const kept = localStorage.getItem(STORAGE_KEY)
    forgetCaretPlace()
    const place = CaretPlaceSchema.parse(JSON.parse(kept ?? 'null'))
    return place.noteId === noteId && place.textLength === textLength
      ? place
      : null
  } catch {
    return null
  }
}
