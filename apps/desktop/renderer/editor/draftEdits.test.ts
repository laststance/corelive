/**
 * @fileoverview Which finished lines keep their records after an edit, on made-up notes.
 *
 * Value: protects=the record of each finished line, also among lines with the same words; fails_when=an edit beside a line
 * takes its record away, or another line gets it; no_claim=what a browser says about an edit, which finished-lines.test.ts
 * has with real keys, and a drag, which changes two places at once.
 */
import { createHash } from 'node:crypto'

import type { DraftRow } from '@corelive/desktop-contract/offline-workspace'
import { expect, test } from 'vitest'

import { editDraftRows } from './draftEdits'
import type { TextRange } from './rowIdentity'

/** A letter that is this one wherever it goes, so that the test knows which line is which. */
type Letter = Readonly<{ letter: string; id: string }>

/** Picks a number below a limit, always the same one for a name.
 * @example pick('note 7, caret', 8) // => 0 to 7
 */
const pick = (name: string, limit: number): number =>
  createHash('sha256').update(name).digest().readUInt32BE() % limit

const write = (text: string, name: string): Letter[] =>
  [...text].map((letter, place) => ({ letter, id: `${name}.${place}` }))

const textOf = (letters: Letter[]): string =>
  letters.map(({ letter }) => letter).join('')

/** Names each line by its letters.
 * @example linesOf(write('a\nb', 'note')) // => ['note.0', 'note.2']
 */
function linesOf(letters: Letter[]): string[] {
  const lines: string[][] = [[]]
  for (const { letter, id } of letters)
    if (letter === '\n') lines.push([])
    else lines.at(-1)!.push(id)
  return lines.map((ids) => ids.join())
}

/** Chooses what one key takes away or writes over: a selection, whole rows, or what is beside the caret.
 * @returns The part that changes, what comes there, and what the field had selected.
 */
function makeEdit(
  text: string,
  name: string,
): { part: TextRange; comes: string; range: TextRange } {
  const caret = pick(`${name} caret`, text.length + 1)
  const other = pick(`${name} other`, text.length + 1)
  const rowStart = text.lastIndexOf('\n', caret - 1) + 1
  const rowEnd = `${text}\n`.indexOf('\n', caret)
  const comes = ['', 'x', '\n', 'Tea\n', '\nTea'][pick(`${name} comes`, 5)]!
  const selected = {
    start: Math.min(caret, other),
    end: Math.max(caret, other),
  }
  const wholeRow = {
    start: caret === 0 ? 0 : rowStart,
    end: Math.min(rowEnd + 1, text.length),
  }
  const beside = [
    { start: Math.max(0, caret - 1), end: caret }, // Backspace
    { start: caret === 0 ? 0 : rowStart, end: caret }, // Command+Backspace
    { start: caret, end: Math.min(caret + 1, text.length) }, // Delete
  ][pick(`${name} key`, 3)]!
  return [
    { part: selected, comes, range: selected },
    { part: wholeRow, comes, range: wholeRow },
    { part: beside, comes: '', range: { start: caret, end: caret } },
  ][pick(`${name} kind`, 3)]!
}

test('each finished line that an edit and its Undo do not touch keeps its own record, and no other line gets one', () => {
  // Arrange
  const wrong: unknown[] = []
  let count = 0
  for (let note = 0; note < 3000; note++) {
    const words = Array.from(
      { length: 2 + pick(`${note} rows`, 5) },
      (_, row) => ['Tea', 'Tea', 'a', 'aa', ''][pick(`${note} row ${row}`, 5)]!,
    )
    const before = write(words.join('\n'), 'written')
    const records = new Map(
      linesOf(before)
        .filter(Boolean)
        .map((line) => [line, `record of ${line}`]),
    )
    const { part, comes, range } = makeEdit(textOf(before), `${note}`)
    // An edit that leaves the same text never reaches the rows.
    if (textOf(before).slice(part.start, part.end) === comes) continue
    const edited = [
      ...before.slice(0, part.start),
      ...write(comes, 'typed'),
      ...before.slice(part.end),
    ]
    const caret = part.start + comes.length
    // What Undo brings back is written anew: the line that went away lost its record.
    const undone = [
      ...before.slice(0, part.start),
      ...write(textOf(before.slice(part.start, part.end)), 'back'),
      ...before.slice(part.end),
    ]
    const check = (letters: Letter[], rows: DraftRow[]): void => {
      count++
      const lines = linesOf(letters)
      const expected = lines.map((line) => records.get(line))
      // A line that was split or joined stays without its record, also when Undo puts it together again.
      for (const line of records.keys())
        if (!lines.includes(line)) records.delete(line)
      // Undo cannot tell a text of the same length from a drag. Then a line may lose its record, but gets no other one.
      const mayLose = letters === undone && part.end === caret
      const isRight = rows.every(
        ({ completionId }, line) =>
          completionId === expected[line] ||
          (mayLose && completionId === undefined),
      )
      if (!isRight || rows.length !== expected.length)
        wrong.push({ note, before: textOf(before), now: textOf(letters) })
    }

    // Act
    const rows = linesOf(before).map((line, row) => ({
      id: `row ${row}`,
      text: words[row]!,
      completionId: records.get(line),
    }))
    const first = editDraftRows(
      rows,
      textOf(edited),
      { range, after: { start: caret, end: caret } },
      1,
    )
    const second = editDraftRows(
      first.rows,
      textOf(undone),
      {
        range: { start: 0, end: edited.length, isHistory: true },
        // The browser selects what it brought back.
        after: part,
      },
      2,
    )

    // Assert
    check(edited, first.rows)
    check(undone, second.rows)
  }
  expect(count).toBeGreaterThan(5000)
  expect(wrong).toEqual([])
})
