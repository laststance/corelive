/**
 * @fileoverview Lines that stay the same ones when another app changes their file.
 *
 * Value: protects=the task of a finished line; fails_when=an equal line elsewhere gets it, so Undo or Clear
 * changes the wrong one; no_claim=equal lines that nothing around them tells apart.
 */
import { createHash } from 'node:crypto'

import { expect, test } from 'vitest'

import { keepRows } from './keepRows'

/** Names the earlier line that each new line is; a new one is "-".
 * @example trace(['A', 'B'], ['B', 'C']) // => ['1', '-']
 */
function trace(before: string[], after: string[]): string[] {
  const kept = keepRows(
    before.map((text, index) => ({ id: String(index), text })),
    after.map((text) => ({ id: '-', text })),
  )
  expect(kept.map(({ text }) => text)).toEqual(after)
  return kept.map(({ id }) => id)
}

test.each([
  {
    change: 'the first part is deleted and the end changes',
    before: ['# Work', 'Run', '# Home', 'Run', 'The end'],
    after: ['# Home', 'Run', 'The very end'],
    lines: ['2', '3', '-'],
  },
  {
    change: 'the first part is deleted and a line comes above the second one',
    before: ['# Work', 'Run', '# Home', 'Run', 'The end'],
    after: ['# Home', 'Extra', 'Run', 'The end'],
    lines: ['2', '-', '3', '4'],
  },
  {
    change: 'another line moves to the top and the end changes',
    before: ['# Work', 'Run', '---', '# Home', 'Run', 'The end'],
    after: ['---', '# Work', 'Run', '# Home', 'Run', 'The very end'],
    lines: ['2', '0', '1', '3', '4', '-'],
  },
  {
    change: 'a line moves to the end',
    before: ['Buy milk', 'Read', 'Run'],
    after: ['Read', 'Run', 'Buy milk'],
    lines: ['1', '2', '0'],
  },
  {
    change: 'every line is new',
    before: ['Buy milk', 'Read'],
    after: ['Run'],
    lines: ['-'],
  },
  { change: 'nothing is left', before: ['Run'], after: [''], lines: ['-'] },
  {
    change: 'two parts change places',
    before: ['# Work', 'Run', '# Home', 'Run', 'The end'],
    after: ['# Home', 'Run', '# Work', 'Run', 'The end'],
    lines: ['2', '3', '0', '1', '4'],
  },
  {
    change: 'three parts turn around',
    before: ['# A', 'Run', '# B', 'Run', '# C', 'Run'],
    after: ['# C', 'Run', '# B', 'Run', '# A', 'Run'],
    lines: ['4', '5', '2', '3', '0', '1'],
  },
  {
    change: 'lines change places around one that is written twice now',
    before: ['A', 'B', 'X', 'C', 'D'],
    after: ['X', 'C', 'A', 'X', 'D', 'B'],
    lines: ['2', '3', '0', '-', '4', '1'],
  },
])('$change: each line stays the same one', ({ before, after, lines }) => {
  // Arrange — the notes come from the table.

  // Act
  const traced = trace(before, after)

  // Assert
  expect(traced).toEqual(lines)
})

/** Lists every note with this many lines: "0", "0 0", "0 1" and so on, where a number is a text.
 * @example everyNote(2) // => [['0', '0'], ['0', '1']]
 */
function everyNote(length: number): string[][] {
  let notes: string[][] = [[]]
  for (let line = 0; line < length; line++)
    notes = notes.flatMap((note) =>
      Array.from({ length: new Set(note).size + 1 }, (_, text) => [
        ...note,
        String(text),
      ]),
    )
  return notes
}

/** Lists every order of some lines.
 * @example everyOrder(['A', 'B']) // => [['A', 'B'], ['B', 'A']]
 */
function everyOrder(lines: string[]): string[][] {
  if (lines.length < 2) return [lines]
  return lines.flatMap((line, index) =>
    everyOrder(lines.filter((_, place) => place !== index)).map((rest) => [
      line,
      ...rest,
    ]),
  )
}

// Value: protects=each line of a file that another app sorted; fails_when=two lines become one, and the next letter deletes one of them; no_claim=which of two equal lines is which.
test('each line of a note with five lines is there once, in whatever order another app puts them', () => {
  // Arrange
  const notes = everyNote(5)
  const orders = notes.flatMap((before) =>
    everyOrder(before).map((after) => ({ before, after })),
  )

  // Act
  const wrong = orders.filter(
    ({ before, after }) => trace(before, after).sort().join() !== '0,1,2,3,4',
  )

  // Assert
  expect(orders).toHaveLength(6240)
  expect(wrong).toEqual([])
})

/** Picks a number below a limit, always the same one for a name. A hash, because the low digits of a simple
 * generator repeat: notes made with one never showed the fault.
 * @example pick('note 7, line 3', 8) // => 0 to 7
 */
const pick = (name: string, limit: number): number =>
  createHash('sha256').update(name).digest().readUInt32BE() % limit

// Value: protects=each line of a longer file that another app moved and changed; fails_when=two lines become one, and the next letter deletes one of them; no_claim=which of two equal lines is which.
test('no line of a made-up note becomes two, when another app moves lines and writes new ones', () => {
  // Arrange
  const changes = Array.from({ length: 2000 }, (_, note) => {
    const before = Array.from(
      { length: 2 + pick(`note ${note}`, 13) },
      (_, line) => String(pick(`note ${note}, line ${line}`, 8)),
    )
    const after = before
      .map((text, line) => ({
        text: pick(`note ${note}, new ${line}`, 8) === 0 ? 'new' : text,
        place: pick(`note ${note}, place ${line}`, 1_000_000),
      }))
      .sort((one, other) => one.place - other.place)
      .map(({ text }) => text)
    return { before, after }
  })

  // Act
  const wrong = changes.filter(({ before, after }) => {
    const lines = trace(before, after).filter((line) => line !== '-')
    return new Set(lines).size !== lines.length
  })

  // Assert
  expect(wrong).toEqual([])
})

test('a very long file is matched by text, without a long wait', () => {
  // Arrange
  const before = Array.from({ length: 16_000 }, (_, index) => `Line ${index}`)
  const after = [...before].reverse()
  const start = performance.now()

  // Act
  const lines = trace(before, after)

  // Assert
  expect(lines[0]).toBe('15999')
  expect(performance.now() - start).toBeLessThan(2000)
})
