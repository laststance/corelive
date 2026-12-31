import { expect, test } from 'vitest'

import { parseInline, plainText } from './parseInline'

test('names, messages, keys, code and links in a text are told apart', () => {
  // Act
  const pieces = parseInline(
    'Open **Settings ▸ LiveEditor** in __Finder__, press [[⌘S]], type `ls`, wait for “Saved”, or [read more](/help/undo).',
  )

  // Assert
  expect(pieces).toEqual([
    { kind: 'text', text: 'Open ' },
    { kind: 'name', text: 'Settings ▸ LiveEditor' },
    { kind: 'text', text: ' in ' },
    { kind: 'otherName', text: 'Finder' },
    { kind: 'text', text: ', press ' },
    { kind: 'keys', text: '⌘S' },
    { kind: 'text', text: ', type ' },
    { kind: 'code', text: 'ls' },
    { kind: 'text', text: ', wait for ' },
    { kind: 'message', text: 'Saved' },
    { kind: 'text', text: ', or ' },
    { kind: 'link', text: 'read more', href: '/help/undo' },
    { kind: 'text', text: '.' },
  ])
})

test('a mark that is not closed stays in the text', () => {
  // Act
  const pieces = parseInline('2 ** 3 [x] `')

  // Assert
  expect(pieces).toEqual([{ kind: 'text', text: '2 ** 3 [x] `' }])
})

test('search engines get the text without marks', () => {
  // Act
  const text = plainText('Press [[⌘S]] in **Details**. See “Saved”.')

  // Assert
  expect(text).toBe('Press ⌘S in Details. See “Saved”.')
})
