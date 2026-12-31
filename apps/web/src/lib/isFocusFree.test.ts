import { afterEach, expect, test } from 'vitest'

import { isFocusFree } from './isFocusFree'

afterEach(() => document.body.replaceChildren())

// Value: protects=the keyboard after a retry that worked; fails_when=a button that went away counts as "somebody moved on", or a person is pulled away from another control; no_claim=where the page puts the focus.
test('the focus is free after the pressed button went away, and not on another control', () => {
  // Arrange
  const pressed = document.createElement('button')
  const other = document.createElement('button')
  document.body.append(pressed, other)

  // Act / Assert
  pressed.focus()
  expect(isFocusFree(pressed)).toBe(true)
  pressed.remove()
  expect(isFocusFree(pressed)).toBe(true)
  other.focus()
  expect(isFocusFree(pressed)).toBe(false)
})
