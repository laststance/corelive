import { expect, test } from 'vitest'

import { checkSignUpField } from './checkSignUpField'
import { suggestUsername } from './suggestUsername'

// Value: protects=the suggested name can be sent as it is; fails_when=a suggestion breaks a rule of the field, or a name without a meaning is offered; no_claim=whether the name is free.
test.each([
  ['hana@example.com', 'first', 'hana'],
  ['hana.k+news@example.com', 'first', 'hana_k'],
  ['hana', 'first', 'hana'],
  ['bo@example.com', 'first', 'bo_example'],
  ['bo@exam', 'first', ''],
  ['12345@example.com', 'first', ''],
  ['', 'first', ''],
  ['hana_k', 'other', 'hana_k2'],
  ['hana_k2', 'other', 'hana_k3'],
  ['hana1987', 'other', 'hana19872'],
  ['ab', 'other', ''],
  // Nothing of the longest names may fall off so that the same one comes back.
  [`${'a'.repeat(61)}2`, 'other', `${'a'.repeat(61)}3`],
  ['a'.repeat(64), 'other', `${'a'.repeat(63)}2`],
] as const)('"%s" gives the %s name "%s"', (from, which, name) => {
  // Act
  const suggestion = suggestUsername(from, which)

  // Assert
  expect(suggestion).toBe(name)
  expect(checkSignUpField('username', suggestion)).toBeNull()
})
