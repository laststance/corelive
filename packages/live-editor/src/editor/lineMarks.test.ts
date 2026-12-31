import { expect, test } from 'vitest'

import {
  canHideLineMarks,
  keepLineMarks,
  lineMarkAt,
  readLineMark,
  type NoteChange,
} from './lineMarks'

// Value: protects=what counts as a mark of the note; fails_when=a bullet, a sentence or a mark of another app is drawn as a sign; no_claim=what a finished line is, see liveEditorUtils.test.ts.
test.each([
  ['- [x] Ship it', { start: 0, end: 6, isFinished: true }],
  ['- [ ] Ship it', { start: 0, end: 6, isFinished: false }],
  ['  - [x] Nested', { start: 2, end: 8, isFinished: true }],
  ['\t- [x] Tab', { start: 1, end: 7, isFinished: true }],
  ['- [x] ', { start: 0, end: 6, isFinished: true }],
  ['- [x]', null],
  ['- [x]Ship it', null],
  ['- [X] Ship it', null],
  ['* [x] Ship it', null],
  ['Type - [x] here', null],
  ['', null],
])('the mark of the row "%s" is %j', (row, mark) => {
  // Act / Assert
  expect(readLineMark(row)).toEqual(mark)
})

test('the mark of a later row is counted from the start of the note', () => {
  // Act / Assert
  expect(lineMarkAt('One\n- [x] Two\nThree', 12)).toEqual({
    start: 4,
    end: 10,
    isFinished: true,
  })
  expect(lineMarkAt('One\n- [x] Two\nThree', 15)).toBeNull()
})

// Value: protects=letters inside a sentence that look like a mark; fails_when=the font would hide them and nobody sees what was written; no_claim=what the font draws, which a test in Chromium checks.
test.each([
  ['a plain note', true],
  ['One\n- [x] Two\n  - [ ] Three', true],
  ['- [x] 日本語のメモ', true],
  ['- [x] ', true],
  ['Type - [x] here', false],
  ['日本語 - [ ] メモ', false],
  ['- [x] - [x] Twice', false],
  ['-- [x] Two dashes', false],
  ['- [👍] Emoji', false],
  ['-は[x]も', false],
  ['- [x]Glued', true],
  ['- [X] From another app', true],
  ['- [1] A reference', true],
  ['-a[x]b', true],
  ['An array[x] of numbers', true],
  ['- [link](https://corelive.app)', true],
  ['-\t[x]\tTabs', true],
  ['- [x', true],
  ['- [ ] שלום', true],
  ['שלום [ ] - עולם', false],
  ['A box [ ] - in English', true],
])('the marks of "%s" can be hidden: %s', (text, canHide) => {
  // Act / Assert
  expect(canHideLineMarks(text)).toBe(canHide)
})

const NOTE = 'One\n- [x] Water the plants\nLast'
/** Where the rows and the words of {@link NOTE} start. */
const ROW = 4
const WORDS = 10
const ROW_END = 26

// Value: protects=the characters around a mark that nobody can see; fails_when=a change leaves a part of "- [x] " in the note, or takes the mark of a line that stays; no_claim=which range a key means, which the browser says.
test.each<
  [
    what: string,
    change: NoteChange,
    range: [number, number],
    result: [number, number],
  ]
>([
  ['typing in the line above', 'insert', [2, 2], [2, 2]],
  ['typing before the first word', 'insert', [WORDS, WORDS], [WORDS, WORDS]],
  ['Return before the first word', 'lineBreak', [WORDS, WORDS], [ROW, ROW]],
  ['Return inside the line', 'lineBreak', [15, 15], [15, 15]],
  ['new letters for the first word', 'insert', [ROW, 15], [WORDS, 15]],
  ['deleting the first word', 'delete', [7, 15], [WORDS, 15]],
  ['deleting all of the line', 'delete', [ROW, ROW_END], [ROW, ROW_END]],
  ['new letters for all of the line', 'insert', [ROW, ROW_END], [ROW, ROW_END]],
  ['deleting only its words', 'delete', [WORDS, ROW_END], [WORDS, ROW_END]],
  ['cutting the first word', 'cut', [ROW, 15], [ROW, 15]],
  ['cutting the line above', 'cut', [0, 7], [0, ROW]],
  ['deleting the whole line', 'delete', [ROW, 27], [ROW, 27]],
  ['deleting the line above', 'delete', [0, ROW], [0, ROW]],
  ['deleting the line above to the words', 'delete', [0, WORDS], [0, ROW]],
  ['joining it to the line above', 'delete', [3, ROW], [3, WORDS]],
  ['letters for the line above', 'insert', [0, ROW], [0, WORDS]],
  ['a line break for the line above', 'lineBreak', [1, 8], [1, ROW]],
  ['deleting from above into the words', 'delete', [1, 15], [1, 15]],
])('%s changes the right characters', (_what, change, range, result) => {
  // Act / Assert
  expect(keepLineMarks(NOTE, range[0], range[1], change)).toEqual(result)
})

test('the indentation of a line stays when the line above is deleted', () => {
  // Act / Assert
  expect(keepLineMarks('One\n  - [x] Two', 0, 6, 'delete')).toEqual([0, 4])
  expect(keepLineMarks('One\n  - [x] Two', 12, 12, 'lineBreak')).toEqual([4, 4])
})
