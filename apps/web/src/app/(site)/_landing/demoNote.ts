import { parseAllCheckboxes } from '@corelive/live-editor/checkbox-lines'
import { getKeepLineIntent } from '@corelive/live-editor/keep-line'

/** One row of the list beside the note. */
interface FinishedLine {
  title: string
  /** When it was finished on this page, or null for the examples. */
  finishedAt: number | null
}

/** What the visitor sees: the text of the note, and the finished lines in the order of the text. */
export interface DemoNote {
  text: string
  finished: readonly FinishedLine[]
}

/** The note that waits for a visitor. Its fourth finished line makes today one level warmer. */
export const EXAMPLE_NOTE: DemoNote = {
  text: '- [x] Water the plants\n- [x] Reply to the landlord\n- [x] Fix the login test\nBook the dentist',
  finished: [
    { title: 'Water the plants', finishedAt: null },
    { title: 'Reply to the landlord', finishedAt: null },
    { title: 'Fix the login test', finishedAt: null },
  ],
}

/** The most characters the note takes; the page is for trying and stores nothing. */
export const DEMO_NOTE_MAX_LENGTH = 500

/**
 * Makes the list follow a changed text.
 *
 * {@link TryNote} calls it for every edit. Rows before and after the edited place keep their times.
 * Between them, a line keeps its time while its title is the same, or when only titles changed.
 * Every other finished line is new and gets `now`.
 * @param note - The note before the edit.
 * @param text - The whole text after the edit.
 * @param now - The current time in milliseconds.
 * @returns The new note.
 * @example followText(EXAMPLE_NOTE, '', Date.now()).finished // => []
 */
export function followText(
  note: DemoNote,
  text: string,
  now: number,
): DemoNote {
  const titles = parseAllCheckboxes(text)
    .filter((line) => line.checked)
    .map((line) => line.title)
  const shorter = Math.min(titles.length, note.finished.length)
  let start = 0
  while (start < shorter && titles[start] === note.finished[start]?.title)
    start++
  let end = 0
  while (
    end < shorter - start &&
    titles.at(-1 - end) === note.finished.at(-1 - end)?.title
  )
    end++

  const edited = titles.slice(start, titles.length - end)
  const old = note.finished.slice(start, note.finished.length - end)
  const isOnlyRenamed = edited.length === old.length
  const unused = [...old]
  const matched = edited.map((title) => {
    const index = unused.findIndex((line) => line.title === title)
    return index < 0 ? undefined : unused.splice(index, 1)[0]
  })
  return {
    text,
    finished: [
      ...note.finished.slice(0, start),
      ...edited.map((title, index) => {
        const line = matched[index] ?? (isOnlyRenamed ? unused.shift() : null)
        return { title, finishedAt: line ? line.finishedAt : now }
      }),
      ...note.finished.slice(note.finished.length - end),
    ],
  }
}

/**
 * Finishes the line with the caret by the rule of the Mac app.
 * @param note - The note now.
 * @param caret - Offset of the caret in the text.
 * @param now - The current time in milliseconds.
 * @returns The new note and the caret at the end of the finished line, or null when the line is
 * empty or finished already.
 * @example finishLine(EXAMPLE_NOTE, EXAMPLE_NOTE.text.length, Date.now())
 */
export function finishLine(
  note: DemoNote,
  caret: number,
  now: number,
): { note: DemoNote; caret: number } | null {
  const intent = getKeepLineIntent(note.text, caret)
  if (!intent || intent.kind === 'checked') return null
  const textUntilLine = intent.completedText
    .split('\n')
    .slice(0, intent.lineIndex + 1)
    .join('\n')
  // The place in the list is known here, so an equal line elsewhere keeps its own time.
  const place = parseAllCheckboxes(textUntilLine).filter(
    (line) => line.checked,
  ).length
  return {
    note: {
      text: intent.completedText,
      finished: [
        ...note.finished.slice(0, place - 1),
        { title: intent.title, finishedAt: now },
        ...note.finished.slice(place - 1),
      ],
    },
    caret: textUntilLine.length,
  }
}

/**
 * Finds the first line that can be finished, for a press without a caret in the note.
 * @param text - The whole text.
 * @returns Offset of the end of that line, or null when every line is finished or empty.
 * @example findOpenLine('- [x] Run\nRead') // => 14
 */
export function findOpenLine(text: string): number | null {
  let end = -1
  for (const line of text.split('\n')) {
    end += line.length + 1
    const intent = getKeepLineIntent(text, end)
    if (intent && intent.kind !== 'checked') return end
  }
  return null
}
