import { expect, test } from 'vitest'

import { NoteHistory, type LineStep, type Step } from './noteHistory'
import {
  applyChange,
  composeChanges,
  findChange,
  findRowsChange,
  reverseChange,
  runOf,
} from './textHistory'

/** Types a list of texts one after the other. */
function write(texts: string[], isComposing = false): NoteHistory {
  const history = new NoteHistory()
  for (const [index, text] of texts.slice(1).entries()) {
    const change = findChange(texts[index]!, text)!
    history.type(change, [], runOf(change, isComposing), {
      order: index + 1,
      joinsAfter: 0,
      isComposing,
    })
  }
  return history
}

/** Takes all steps back, the newest first, and gives each text on the way. */
function takeBack(text: string, steps: readonly Step[]): (string | null)[] {
  let now: string | null = text
  return [...steps].reverse().map(({ change }) => {
    now =
      now === null || !change ? null : applyChange(now, reverseChange(change))
    return now
  })
}

/** The step of a finished line. */
const finish = (inserted: string, removed = ''): LineStep => ({
  kind: 'finish',
  change: { start: 0, removed, inserted },
  order: 1,
  line: { id: 'tea', title: 'Tea', completedAt: 0, noteId: 'note' },
})

// Value: protects=writing that somebody wants back; fails_when=a step takes back less or more than one go of typing; no_claim=the keys.
test.each<[what: string, texts: string[], back: string[]]>([
  ['letters in one go', ['', 'T', 'Te', 'Tea'], ['']],
  ['a line and the next one', ['', 'A', 'A\n', 'A\nB'], ['A', '']],
  ['letters deleted in one go', ['Teas', 'Tea', 'Te', 'T'], ['Teas']],
  ['letters deleted forward', ['Teas', 'eas', 'as'], ['Teas']],
  ['typing after deleting', ['Teh', 'Te', 'T', 'Th', 'The'], ['T', 'Teh']],
  ['letters over chosen words', ['Tea now', 'C now', 'Co now'], ['Tea now']],
  ['letters at two places', ['ab', 'abc', 'xabc'], ['abc', 'ab']],
  ['a pasted text and a letter', ['', 'Tea and', 'Tea and!'], ['Tea and', '']],
])('%s', (_what, texts, back) => {
  // Act / Assert
  expect(takeBack(texts.at(-1)!, write(texts).past)).toEqual(back)
})

test('the parts of a Japanese word are one step', () => {
  // Act / Assert
  expect(
    takeBack('買う', write(['', 'k', 'か', 'かう', '買う'], true).past),
  ).toEqual([''])
})

test('the place of the edit decides which of two equal letters was typed', () => {
  // Act / Assert
  expect(findChange('aa', 'aaa', { start: 0, end: 0 })).toEqual({
    start: 0,
    removed: '',
    inserted: 'a',
  })
})

// Value: protects=the place of every older step; fails_when=of two equal lines the wrong one counts as gone; no_claim=who took it away.
test.each<[what: string, before: string, after: string, change: object]>([
  ['the first of two equal lines', 'aA bA cB', 'bA cB', [0, 'A\n', '']],
  ['the second of two equal lines', 'aA bA cB', 'aA cB', [2, 'A\n', '']],
  ['the last line', 'aA bB', 'aA', [1, '\nB', '']],
  ['the only line', 'aA', 'b', [0, 'A', '']],
  ['a line that got a mark', 'aA bB', 'a-A bB', [0, '', '-']],
  ['a line above', 'aA', 'bB aA', [0, '', 'B\n']],
  ['a line below', 'aA', 'aA bB', [1, '', '\nB']],
])('%s is found by its row', (_what, before, after, expected) => {
  // Arrange: each word is a row, its first letter the id.
  const rows = (text: string): { id: string; text: string }[] =>
    text.split(' ').map((word) => ({ id: word[0]!, text: word.slice(1) }))

  // Act
  const change = findRowsChange(rows(before), rows(after))!

  // Assert
  expect([change.start, change.removed, change.inserted]).toEqual(expected)
})

// Value: protects=two changes that are told as one; fails_when=both together give another text than one after the other; no_claim=changes that are apart, which stay two.
test.each([
  ['Tea', 'Teas', 'Teams'],
  ['Tea', '- [x] Tea', ''],
  ['One\nTea\nTwo', 'One\n- [x] Tea\nTwo', 'One\nTwo'],
  ['- [x] Tea', '- [x] ', 'Tea'],
  ['abc', 'c', 'abc'],
])('%j, %j and %j are one change', (first, second, third) => {
  // Act
  const both = composeChanges(
    findChange(first, second)!,
    findChange(second, third)!,
  )!

  // Assert
  expect(applyChange(first, both)).toBe(third)
})

// Value: protects=the words of an agent or of a finished line from an old step; fails_when=a step writes into another place after the text moved; no_claim=who changed it.
test.each<
  [what: string, before: string, after: string, back: (string | null)[]]
>([
  ['above', 'One\nTwo', 'New\nOne\nTwo', ['New\nOne', 'New\n']],
  ['below', 'One\nTwo', 'One\nTwo\nNew', ['One\nNew', '\nNew']],
  ['between', 'One\nTwo', 'One new\nTwo', ['One new', ' new']],
  ['inside the newest step', 'One\nTwo', 'One\nTxo', []],
  ['inside the first step', 'One\nTwo', 'Oxe\nTwo', ['Oxe']],
])('a change from outside %s', (_what, before, after, back) => {
  // Arrange
  const history = write([
    '',
    'O',
    'On',
    'One',
    'One\n',
    'One\nT',
    'One\nTw',
    before,
  ])

  // Act
  history.follow(findChange(before, after)!)

  // Assert: typing whose place is gone is no step any more.
  expect(takeBack(after, history.past)).toEqual(back)
})

test('steps that were taken back follow a line above them too', () => {
  // Arrange: "Two" and "One" were taken back, so the note is empty.
  const history = write(['', 'One', 'One\nTwo'])
  history.future.push(...history.past.splice(0).reverse())

  // Act
  history.follow({ start: 0, removed: '', inserted: 'New\n' })

  // Assert
  const one = applyChange('New\n', history.future[1]!.change!)!
  expect(one).toBe('New\nOne')
  expect(applyChange(one, history.future[0]!.change!)).toBe('New\nOne\nTwo')
})

// Value: protects=what was deleted before a line cleared itself away; fails_when=the clearing cuts off everything older; no_claim=when main clears it.
test('a finished line that clears away later belongs to its finish', () => {
  // Arrange: a deleted paragraph, and "Tea" finished after it.
  const history = write(['Old\nTea\nMilk', 'Tea\nMilk'])
  history.add(finish('- [x] '))

  // Act
  history.follow({ start: 0, removed: '- [x] Tea\n', inserted: '' })

  // Assert
  expect(takeBack('Milk', history.past)).toEqual([
    'Tea\nMilk',
    'Old\nTea\nMilk',
  ])
})

test('no side keeps more than 500 steps, whatever they are', () => {
  // Arrange
  const history = new NoteHistory()

  // Act
  for (let count = 0; count < 600; count++) history.add(finish('- [x] '))

  // Assert
  expect(history.past).toHaveLength(500)
})
