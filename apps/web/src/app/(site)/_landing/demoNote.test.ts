import { expect, test } from 'vitest'

import {
  EXAMPLE_NOTE,
  findOpenLine,
  finishLine,
  followText,
  type DemoNote,
} from './demoNote'

const NOON = new Date(2026, 11, 31, 12, 0).getTime()
const LATER = new Date(2026, 11, 31, 12, 30).getTime()

/** A note whose only finished line was finished at noon. */
const RUN_AT_NOON: DemoNote = {
  text: '- [x] Run',
  finished: [{ title: 'Run', finishedAt: NOON }],
}

test('the open line of the example is finished, and gets its row and its time', () => {
  // Arrange
  const caret = findOpenLine(EXAMPLE_NOTE.text)

  // Act
  const result = finishLine(EXAMPLE_NOTE, caret ?? -1, NOON)

  // Assert
  expect(result?.note).toEqual({
    text: '- [x] Water the plants\n- [x] Reply to the landlord\n- [x] Fix the login test\n- [x] Book the dentist',
    finished: [
      { title: 'Water the plants', finishedAt: null },
      { title: 'Reply to the landlord', finishedAt: null },
      { title: 'Fix the login test', finishedAt: null },
      { title: 'Book the dentist', finishedAt: NOON },
    ],
  })
  expect(result?.caret).toBe(98)
})

test.each([
  ['a plain line', 'Run', '- [x] Run'],
  ['an open checkbox', '- [ ] Run', '- [x] Run'],
  ['an indented checkbox', '  - [ ] Run', '  - [x] Run'],
])('%s is finished as in the Mac app', (_name, line, finished) => {
  // Arrange / Act / Assert
  expect(
    finishLine({ text: line, finished: [] }, line.length, NOON)?.note.text,
  ).toBe(finished)
})

test.each([
  ['a finished line', '- [x] Run'],
  ['an empty line', ''],
  ['an empty checkbox', '- [ ] '],
])('%s is never counted when the keys are pressed on it', (_name, line) => {
  // Arrange / Act / Assert
  expect(finishLine({ text: line, finished: [] }, line.length, NOON)).toBeNull()
  expect(findOpenLine(line)).toBeNull()
})

test('a deleted line and a line set back to open leave the list', () => {
  // Arrange / Act / Assert
  expect(followText(RUN_AT_NOON, '', 0, LATER).finished).toEqual([])
  expect(followText(RUN_AT_NOON, '- [ ] Run', 4, LATER).finished).toEqual([])
})

test('a corrected title keeps the time at which the line was finished', () => {
  // Arrange / Act / Assert
  expect(followText(RUN_AT_NOON, '- [x] Run 5 km', 14, LATER).finished).toEqual(
    [{ title: 'Run 5 km', finishedAt: NOON }],
  )
})

test('the same thing done twice is two rows with their own times', () => {
  // Arrange / Act / Assert
  expect(
    followText(RUN_AT_NOON, '- [x] Run\n- [x] Run', 19, LATER).finished,
  ).toEqual([
    { title: 'Run', finishedAt: NOON },
    { title: 'Run', finishedAt: LATER },
  ])
})

test('a line that moves inside the note keeps its time', () => {
  // Arrange
  const note: DemoNote = {
    text: '- [x] Run\n- [x] Read',
    finished: [
      { title: 'Run', finishedAt: NOON },
      { title: 'Read', finishedAt: LATER },
    ],
  }

  // Act / Assert
  expect(followText(note, '- [x] Read\n- [x] Run', 20, LATER).finished).toEqual(
    [
      { title: 'Read', finishedAt: LATER },
      { title: 'Run', finishedAt: NOON },
    ],
  )
})

test('a line finished above an equal one gets its own time', () => {
  // Arrange
  const note: DemoNote = {
    text: 'Run\n- [x] Run',
    finished: [{ title: 'Run', finishedAt: NOON }],
  }

  // Act / Assert
  expect(finishLine(note, 3, LATER)?.note.finished).toEqual([
    { title: 'Run', finishedAt: LATER },
    { title: 'Run', finishedAt: NOON },
  ])
})

test('renaming one of two equal lines keeps both times in place', () => {
  // Arrange
  const note: DemoNote = {
    text: '- [x] Run\n- [x] Run',
    finished: [
      { title: 'Run', finishedAt: NOON },
      { title: 'Run', finishedAt: LATER },
    ],
  }

  // Act / Assert
  expect(
    followText(note, '- [x] Run 5 km\n- [x] Run', 14, LATER).finished,
  ).toEqual([
    { title: 'Run 5 km', finishedAt: NOON },
    { title: 'Run', finishedAt: LATER },
  ])
})

test('a finished line pasted over the whole example is new, and not from earlier', () => {
  // Arrange / Act / Assert
  expect(followText(EXAMPLE_NOTE, '- [x] Call Ada', 14, NOON).finished).toEqual(
    [{ title: 'Call Ada', finishedAt: NOON }],
  )
})

test('a title changed into that of another line keeps its own time', () => {
  // Arrange
  const note: DemoNote = {
    text: '- [x] Run\n- [x] Read',
    finished: [
      { title: 'Run', finishedAt: NOON },
      { title: 'Read', finishedAt: LATER },
    ],
  }

  // Act / Assert
  expect(
    followText(note, '- [x] Read\n- [x] Read', 10, LATER).finished,
  ).toEqual([
    { title: 'Read', finishedAt: NOON },
    { title: 'Read', finishedAt: LATER },
  ])
})

test('of two equal lines the one that stays keeps its time, whichever was deleted', () => {
  // Arrange
  const note: DemoNote = {
    text: '- [x] Run\n- [x] Run',
    finished: [
      { title: 'Run', finishedAt: NOON },
      { title: 'Run', finishedAt: LATER },
    ],
  }

  // Act / Assert: the caret stands where the deleted line was
  expect(followText(note, '- [x] Run', 0, LATER).finished).toEqual([
    { title: 'Run', finishedAt: LATER },
  ])
  expect(followText(note, '- [x] Run', 9, LATER).finished).toEqual([
    { title: 'Run', finishedAt: NOON },
  ])
})

test('a paste that extends a finished line and adds another resets only the new one', () => {
  // Arrange
  const text =
    '- [x] Water the plants\n- [x] Reply to the landlord\n- [x] Fix the login test today\n- [x] Extra\nBook the dentist'

  // Act
  const { finished } = followText(
    EXAMPLE_NOTE,
    text,
    text.indexOf('\nBook'),
    NOON,
  )

  // Assert
  expect(finished).toEqual([
    { title: 'Water the plants', finishedAt: null },
    { title: 'Reply to the landlord', finishedAt: null },
    { title: 'Fix the login test today', finishedAt: null },
    { title: 'Extra', finishedAt: NOON },
  ])
})
