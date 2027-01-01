import { expect, test } from 'vitest'

import { checkSignUpField, keepsRule } from './checkSignUpField'

// Value: protects=a mistake is named before anything is sent, and a good answer never; fails_when=a name that the server takes is refused here, or a short one passes; no_claim=names that somebody else has.
test.each([
  ['username', 'hana_k', null],
  ['username', 'ab', 'Use 4 or more letters, digits, - or _.'],
  [
    'identifier',
    'hana@',
    'The part after @ is missing. Example: name@example.com',
  ],
  [
    'identifier',
    'hana@example',
    'Not an email address. Example: name@example.com',
  ],
  [
    'identifier',
    'hana@example..com',
    'Not an email address. Example: name@example.com',
  ],
  ['identifier', 'hana@mail.example.com', null],
  [
    'identifier',
    'hana@@example.com',
    'Not an email address. Example: name@example.com',
  ],
  ['identifier', 'ab', null],
  ['username', '12345', 'Add a letter to the username.'],
  ['username', '123_', null],
  ['username', 'hana k!', 'Use only letters, digits, - and _ in the username.'],
  ['username', 'h'.repeat(65), 'Use 4 to 64 characters.'],
  ['emailAddress', 'hana@example.com', null],
  [
    'emailAddress',
    'hana@example',
    'Not an email address. Example: name@example.com',
  ],
  ['password', 'long enough', null],
  ['password', 'short', 'Use at least 8 characters.'],
  ['password', '', null],
  ['firstName', '!', null],
])('%s with "%s" gets the right hint', (name, value, hint) => {
  // Act
  const result = checkSignUpField(name, value)

  // Assert
  expect(result).toBe(hint)
})

// Value: protects=the check mark is true; fails_when=a name of spaces gets one, although spaces around a name are never sent; no_claim=a password, where a space is a character.
test('a username of spaces keeps no rule', () => {
  // Act / Assert
  expect(keepsRule('username', '    ')).toBe(false)
  expect(keepsRule('username', 'hana_k')).toBe(true)
  expect(keepsRule('password', '        ')).toBe(true)
})
