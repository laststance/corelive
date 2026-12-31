import { expect, test } from 'vitest'

import { normalizeSkillName } from './normalizeSkillName'

// Value: protects=one skill for one name; fails_when=letters that look the same but are built from other characters count as two names; no_claim=names that only look alike, such as "O" and "0".
test('a name counts as the same with other letters, spaces around it or a mark of its own', () => {
  // Arrange — a keyboard types one character, a macOS file name holds the letter and its mark.
  const typed = ' \u304C\u308B Git '
  const copied = '\u304B\u3099\u308B git'

  // Act / Assert
  expect(normalizeSkillName(typed)).toBe(normalizeSkillName(copied))
  // A capital J with this mark has no character of its own, the small one has.
  expect(normalizeSkillName('J\u030C')).toBe(normalizeSkillName('\u01F0'))
  expect(normalizeSkillName('Git')).not.toBe(normalizeSkillName('Gif'))
})
