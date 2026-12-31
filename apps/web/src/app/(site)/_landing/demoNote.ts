import {
  parseAllCheckboxes,
  parseCheckboxLine,
} from '@corelive/live-editor/checkbox-lines'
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

/** Reads the title of each line, or null where a line is open or empty. */
function readTitles(text: string): (string | null)[] {
  return text.split('\n').map((line, index) => {
    const row = parseCheckboxLine(line, index)
    return row?.checked ? row.title : null
  })
}

/**
 * Counts the whole lines at the start of a text that an edit left alone.
 * @param text - The text before or after the edit.
 * @param length - How many characters at the start are unchanged.
 * @example countWholeLines('Run\nRead', 3) // => 1
 */
function countWholeLines(text: string, length: number): number {
  const breaks = text.slice(0, length).split('\n').length - 1
  const endsWithLine = length === text.length || text[length] === '\n'
  return endsWithLine ? breaks + 1 : breaks
}

/** Turns a text around, so that its end can be counted like its start. */
function reverse(text: string): string {
  return text.split('').reverse().join('')
}

/**
 * Makes the list follow a changed text.
 *
 * {@link TryNote} calls it for every edit. Lines above and below the edited place keep their times.
 * In the edited place a line keeps its time when its title is still there, or when it is the same
 * line with a corrected title. Every other finished line is new and gets `now`.
 * @param note - The note before the edit.
 * @param text - The whole text after the edit.
 * @param caret - Offset of the caret after the edit. The text behind it is unchanged, which tells
 * two equal lines apart.
 * @param now - The current time in milliseconds.
 * @returns The new note.
 * @example followText(EXAMPLE_NOTE, '', 0, Date.now()).finished // => []
 */
export function followText(
  note: DemoNote,
  text: string,
  caret: number,
  now: number,
): DemoNote {
  const shorter = Math.min(text.length, note.text.length)
  let below = 0
  while (
    below < Math.min(shorter, text.length - caret) &&
    text.at(-1 - below) === note.text.at(-1 - below)
  )
    below++
  let above = 0
  while (above < shorter - below && text[above] === note.text[above]) above++
  const rows = note.finished[Symbol.iterator]()
  const oldLines = readTitles(note.text).map((title) =>
    title === null ? null : (rows.next().value ?? null),
  )
  const newLines = readTitles(text)
  const linesAbove = Math.min(
    countWholeLines(text, above),
    countWholeLines(note.text, above),
  )
  const linesBelow = Math.min(
    countWholeLines(reverse(text), below),
    countWholeLines(reverse(note.text), below),
    oldLines.length - linesAbove,
    newLines.length - linesAbove,
  )
  const editedOld = oldLines.slice(linesAbove, oldLines.length - linesBelow)
  const editedNew = newLines.slice(linesAbove, newLines.length - linesBelow)

  // Equal titles first: a line that only moved keeps its time.
  const unused = [...editedOld]
  const kept = editedNew.map((title) => {
    const index =
      title === null ? -1 : unused.findIndex((line) => line?.title === title)
    if (index < 0) return null
    const [line] = unused.splice(index, 1, null)
    return line ?? null
  })
  /** Finds the old row of a line at the edge of the edited place, when its title was corrected. */
  const findCorrected = (title: string, index: number): FinishedLine | null => {
    const isOneLine = editedOld.length === 1 && editedNew.length === 1
    const first = index === 0 ? unused[0] : null
    if (first && (isOneLine || first.title[0] === title[0])) return first
    const last = index === editedNew.length - 1 ? unused.at(-1) : null
    return last && last.title.at(-1) === title.at(-1) ? last : null
  }
  const edited = editedNew.map((title, index) => {
    if (title === null) return null
    const line = kept[index] ?? findCorrected(title, index)
    return { title, finishedAt: line ? line.finishedAt : now }
  })
  return {
    text,
    finished: [
      ...oldLines.slice(0, linesAbove),
      ...edited,
      ...oldLines.slice(oldLines.length - linesBelow),
    ].filter((line) => line !== null),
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
