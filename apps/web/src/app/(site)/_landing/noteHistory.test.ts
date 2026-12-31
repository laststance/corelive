import { expect, test } from 'vitest'

import { change, redo, undo, type NoteHistory } from './noteHistory'

const EMPTY: NoteHistory = {
  past: [],
  present: { note: { text: '', finished: [] }, caret: 0 },
  future: [],
  run: null,
}

/** Types a text letter by letter, one letter every 100 ms from the given time. */
function type(
  history: NoteHistory,
  letters: string,
  from: number,
): NoteHistory {
  return [...letters].reduce((current, letter, index) => {
    const text = current.present.note.text + letter
    return change(
      current,
      { note: { text, finished: [] }, caret: text.length },
      text.length - 1,
      { kind: 'insertText', at: from + index * 100 },
    )
  }, history)
}

test('one step takes back a typed word, and the next one the word before it', () => {
  // Arrange
  const typed = type(type(EMPTY, 'Run', 0), ' fast', 5000)

  // Act / Assert
  expect(typed.present.note.text).toBe('Run fast')
  expect(undo(typed).present.note.text).toBe('Run')
  expect(undo(undo(typed)).present.note.text).toBe('')
})

test('a step that was taken back can be made again, until something new is written', () => {
  // Arrange
  const back = undo(type(EMPTY, 'Run', 0))

  // Act / Assert
  expect(redo(back).present.note.text).toBe('Run')
  expect(redo(type(back, 'Read', 9000)).present.note.text).toBe('Read')
})

test('nothing happens at both ends of the history', () => {
  // Arrange / Act / Assert
  expect(undo(EMPTY)).toBe(EMPTY)
  expect(redo(EMPTY)).toBe(EMPTY)
})

test('each step remembers where the caret was before and after it', () => {
  // Arrange
  const finished = change(
    type(EMPTY, 'Run', 0),
    { note: { text: '- [x] Run', finished: [] }, caret: 9 },
    1,
    null,
  )

  // Act / Assert
  expect(undo(finished).present.caret).toBe(1)
  expect(redo(undo(finished)).present.caret).toBe(9)
})

test('a paste right after a letter is a step of its own', () => {
  // Arrange
  const pasted = change(
    type(EMPTY, 'R', 0),
    { note: { text: 'Read a book', finished: [] }, caret: 11 },
    1,
    { kind: 'insertFromPaste', at: 200 },
  )

  // Act / Assert
  expect(undo(pasted).present.note.text).toBe('R')
})

test('a letter typed elsewhere right after another one is a step of its own', () => {
  // Arrange
  const moved = change(
    type(EMPTY, 'Run', 0),
    { note: { text: '5Run', finished: [] }, caret: 1 },
    0,
    { kind: 'insertText', at: 400 },
  )

  // Act / Assert
  expect(undo(moved).present.note.text).toBe('Run')
})
