import { expect, test } from 'vitest'

import {
  applyChange,
  findChange,
  followChange,
  joinStep,
  reverseChange,
  runOf,
  type HistoryStep,
  type TextStep,
} from './textHistory'

/** Types a list of texts one after the other and gives the steps of it. */
function write(texts: string[], isComposing = false): TextStep[] {
  const steps: TextStep[] = []
  for (const [index, text] of texts.slice(1).entries()) {
    const change = findChange(texts[index]!, text)!
    const last = steps.at(-1)
    if (last && joinStep(last, change, isComposing)) continue
    steps.push({
      kind: 'text',
      noteId: 'note',
      change,
      run: runOf(change, isComposing),
      version: index,
      lines: new Map(),
    })
  }
  return steps
}

/** Takes all steps back, the newest first, and gives each text on the way. */
function takeBack(text: string, steps: HistoryStep[]): (string | null)[] {
  let now: string | null = text
  return [...steps].reverse().map(({ change }) => {
    now =
      now === null || !change ? null : applyChange(now, reverseChange(change))
    return now
  })
}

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
  expect(takeBack(texts.at(-1)!, write(texts))).toEqual(back)
})

test('the parts of a Japanese word are one step', () => {
  // Act / Assert
  expect(
    takeBack('買う', write(['', 'k', 'か', 'かう', '買う'], true)),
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

// Value: protects=the words of an agent or of a finished line from an old step; fails_when=a step writes into another place after the text moved; no_claim=who changed it.
test.each<
  [what: string, before: string, after: string, back: (string | null)[]]
>([
  ['above', 'One\nTwo', 'New\nOne\nTwo', ['New\nOne', 'New\n']],
  ['below', 'One\nTwo', 'One\nTwo\nNew', ['One\nNew', '\nNew']],
  ['between', 'One\nTwo', 'One new\nTwo', ['One new', ' new']],
  ['inside the newest step', 'One\nTwo', 'One\nTxo', [null, null]],
  ['inside the first step', 'One\nTwo', 'Oxe\nTwo', ['Oxe', null]],
])('a change from outside %s', (_what, before, after, back) => {
  // Arrange
  const steps = write([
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
  followChange(steps, 'note', findChange(before, after)!, false)

  // Assert
  expect(takeBack(after, steps)).toEqual(back)
})

test('steps that were taken back follow too, and those of another note do not', () => {
  // Arrange: "Two" was taken back, so the note has "One".
  const undone: HistoryStep[] = [
    { noteId: 'note', change: { start: 3, removed: '', inserted: '\nTwo' } },
  ]
  const other: HistoryStep[] = [
    { noteId: 'other', change: { start: 3, removed: '', inserted: 'x' } },
  ]
  const change = { start: 0, removed: '', inserted: 'New\n' }

  // Act
  followChange(undone, 'note', change, true)
  followChange(other, 'note', change, false)

  // Assert
  expect(applyChange('New\nOne', undone[0]!.change!)).toBe('New\nOne\nTwo')
  expect(other[0]!.change).toEqual({ start: 3, removed: '', inserted: 'x' })
})
