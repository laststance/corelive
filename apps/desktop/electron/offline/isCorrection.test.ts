import { expect, test } from 'vitest'

import { isCorrection } from './isCorrection'

// Value: protects=the finished words; fails_when=Undo opens another line in their place, or adds them beside a line that was only corrected; no_claim=two far corrections in one line, which count as another line.
test.each<[finished: string, now: string, isCorrected: boolean]>([
  // The same words, a corrected letter, and words that came in
  ['Email the landlort', 'Email the landlort', true],
  ['Email the landlort', 'Email the landlord', true],
  ['Email teh landlord', 'Email the landlord', true],
  ['emial Ada', 'Email Ada', true],
  ['Tea', 'TeaCoffee', true],
  ['Call Ada', 'Call Ada about the invoice', true],
  ['Call Ada', 'Do not call, write to Ada: Call Ada', true],
  // Half of the letters, and one fewer
  ['Milk', 'Mint', true],
  ['Milks', 'Mint', false],
  // A letter at the start does not count again at the end
  ['abab', 'ab', true],
  ['ababa', 'aba', true],
  ['aaaaa', 'aa', false],
  // Spaces are no letters
  ['a b c d', 'a x y z', false],
  ['Water the plants', 'Waterthe  plants', true],
  // One letter that takes two places in a text
  ['🍎🍊', '🍎🍋', true],
  ['🍎', '🍏', false],
  // Japanese
  ['請求書を送る', '請求書を送った', true],
  ['お茶', '牛乳', false],
  // Other words, or none
  ['Tea', 'Coffee', false],
  ['Tea', 'Toast', false],
  ['Tea', '', false],
])(
  '%j that now reads %j is the same line: %s',
  (finished, now, isCorrected) => {
    // Act
    const answer = isCorrection(finished, now)

    // Assert
    expect(answer).toBe(isCorrected)
  },
)
