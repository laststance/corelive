import type { DemoNote } from './demoNote'

/** The note at one moment, with the place where the visitor was writing. */
interface NoteStep {
  note: DemoNote
  caret: number
}

/** The note with everything that ⌘Z and ⇧⌘Z need. */
export interface NoteHistory {
  past: readonly NoteStep[]
  present: NoteStep
  future: readonly NoteStep[]
  /** The writing that can still go on in the same step, or null after any other change. */
  run: TypingRun | null
}

/** Letters, deleted letters, or the letters of a Japanese word, one after the other. */
interface TypingRun {
  /** The `inputType` of the browser. */
  kind: string
  at: number
}

/** Kinds of input that come letter by letter. A paste or a cut is always a step of its own. */
const TYPING_KINDS = [
  'insertText',
  'insertCompositionText',
  'deleteContentBackward',
  'deleteContentForward',
]

/** Letters of one kind that follow each other within this time are taken back together. */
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
 * @param input - The `inputType` of the browser and the time, or null for a finished line.
 * @returns The new history, without steps to redo.
 * @example change(history, { note, caret: 6 }, 0, null)
 */
export function change(
  history: NoteHistory,
  next: NoteStep,
  caretBefore: number,
  input: TypingRun | null,
): NoteHistory {
  const { run, present } = history
  const goesOn =
    run !== null &&
    input?.kind === run.kind &&
    input.at - run.at < TYPING_PAUSE_MS &&
    caretBefore === present.caret
  return {
    past: goesOn
      ? history.past
      : [...history.past, { note: present.note, caret: caretBefore }].slice(
          -MAX_STEPS,
        ),
    present: next,
    future: [],
    run: input && TYPING_KINDS.includes(input.kind) ? input : null,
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
    run: null,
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
    run: null,
  }
}
