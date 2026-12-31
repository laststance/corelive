/**
 * @fileoverview Lines that stay the same ones when another app changes their file.
 *
 * Value: protects=the task of a finished line; fails_when=an equal line elsewhere gets it, so Undo or Clear
 * changes the wrong one; no_claim=equal lines that nothing around them tells apart.
 */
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
])('$change: each line stays the same one', ({ before, after, lines }) => {
  // Arrange — the notes come from the table.

  // Act
  const traced = trace(before, after)

  // Assert
  expect(traced).toEqual(lines)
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
