import { expect, test } from 'vitest'

import { checkSignUpField } from './checkSignUpField'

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
    'This address is not complete. Example: name@example.com',
  ],
  [
    'identifier',
    'hana@example..com',
    'This address is not complete. Example: name@example.com',
  ],
  ['identifier', 'hana@mail.example.com', null],
  [
    'identifier',
    'hana@@example.com',
    'This address is not complete. Example: name@example.com',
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
    'This address is not complete. Example: name@example.com',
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
