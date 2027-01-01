import { expect, test } from 'vitest'

import { canHideLineMarks, lineMarkAt, readLineMark } from './lineMarks'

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
