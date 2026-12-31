import { expect, test } from 'vitest'

import { change, findChange, redo, undo, type NoteHistory } from './noteHistory'

const EMPTY: NoteHistory = {
  past: [],
  present: { text: '', finished: [] },
  future: [],
  typedAt: null,
}

/** Types a text letter by letter, one letter every 100 ms from the given time. */
function type(
  history: NoteHistory,
  letters: string,
  from: number,
): NoteHistory {
  return [...letters].reduce(
    (current, letter, index) =>
      change(
        current,
        { text: current.present.text + letter, finished: [] },
        from + index * 100,
      ),
    history,
  )
}

test('one step takes back a typed word, and the next one the word before it', () => {
  // Arrange
  const typed = type(type(EMPTY, 'Run', 0), ' fast', 5000)

  // Act / Assert
  expect(typed.present.text).toBe('Run fast')
  expect(undo(typed).present.text).toBe('Run')
  expect(undo(undo(typed)).present.text).toBe('')
})

test('a step that was taken back can be made again, until something new is written', () => {
  // Arrange
  const back = undo(type(EMPTY, 'Run', 0))

  // Act / Assert
  expect(redo(back).present.text).toBe('Run')
  expect(redo(type(back, 'Read', 9000)).present.text).toBe('Read')
})

test('nothing happens at both ends of the history', () => {
  // Arrange / Act / Assert
  expect(undo(EMPTY)).toBe(EMPTY)
  expect(redo(EMPTY)).toBe(EMPTY)
})

test('the caret goes to the place that changed and not to the end of the note', () => {
  // Arrange / Act / Assert
  expect(findChange('- [x] Run\nRead', 'Run\nRead')).toBe(0)
  expect(findChange('Run\nRead', '- [x] Run\nRead')).toBe(6)
  expect(findChange('Run fast', 'Run')).toBe(3)
})
