import type { DemoNote } from './demoNote'

/** The note at one moment, with the place where the visitor was writing. */
export interface NoteStep {
  note: DemoNote
  caret: number
}

/** The note with everything that ⌘Z and ⇧⌘Z need. */
export interface NoteHistory {
  past: readonly NoteStep[]
  present: NoteStep
  future: readonly NoteStep[]
  /** When the last letter was typed, or null after any other change. */
  typedAt: number | null
}

/** Letters that follow each other within this time are taken back together. */
const TYPING_PAUSE_MS = 800

/** More steps than anyone takes back while trying a page. */
const MAX_STEPS = 100

/**
 * Adds a change to the history.
 *
 * {@link TryNote} calls it for typing and for finished lines. The browser forgets its own history
 * when a page writes into a field, so the page keeps one.
 * @param history - The history before the change.
 * @param next - The note after the change, and the caret in it.
 * @param caretBefore - Where the caret was before the change; it goes back there.
 * @param typedAt - The current time for typed letters, or null for a change that stands alone.
 * @returns The new history, without steps to redo.
 * @example change(history, { note, caret: 6 }, 0, null)
 */
export function change(
  history: NoteHistory,
  next: NoteStep,
  caretBefore: number,
  typedAt: number | null,
): NoteHistory {
  const isSameWord =
    typedAt !== null &&
    history.typedAt !== null &&
    typedAt - history.typedAt < TYPING_PAUSE_MS
  return {
    past: isSameWord
      ? history.past
      : [
          ...history.past,
          { note: history.present.note, caret: caretBefore },
        ].slice(-MAX_STEPS),
    present: next,
    future: [],
    typedAt,
  }
}

/** Takes the last change back. @example undo(history).present */
export function undo(history: NoteHistory): NoteHistory {
  const previous = history.past.at(-1)
  if (!previous) return history
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    typedAt: null,
  }
}

/** Makes the change again that was taken back last. @example redo(undo(history)).present */
export function redo(history: NoteHistory): NoteHistory {
  const next = history.future[0]
  if (!next) return history
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
    typedAt: null,
  }
}
