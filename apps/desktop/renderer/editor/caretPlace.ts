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
export type CaretPlace = z.infer<typeof CaretPlaceSchema>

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

/** Reads where the caret stood in this note.
 * @returns The place, or null when another note was open last or its text has changed.
 * @example readCaretPlace(noteId, text.length)?.start
 */
export function readCaretPlace(
  noteId: string,
  textLength: number,
): CaretPlace | null {
  try {
    const place = CaretPlaceSchema.parse(
      JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'),
    )
    return place.noteId === noteId && place.textLength === textLength
      ? place
      : null
  } catch {
    return null
  }
}
