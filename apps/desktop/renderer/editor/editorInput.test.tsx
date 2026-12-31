// @vitest-environment happy-dom
/**
 * @fileoverview What Command+Enter does in a category for notes and in an ordinary one, and what
 * happens to letters that arrive at the end of a finished line.
 *
 * Value: protects=writing in a notes category is never turned into a finished task; fails_when=the
 * line is kept, or an open IME composition is broken by a line break; no_claim=the browser's own
 * insert and Command+Z, which the test DOM lacks and the VM check covers.
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { useEditorInput } from './editorInput'

const insertText = vi.fn()

beforeEach(() => {
  insertText.mockClear()
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: insertText,
  })
})
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(document, 'execCommand')
})

/** Mounts the writing field with only its input rules, and reports its edits and the lines it wants to keep. */
function openField(isNotesOnly: boolean, value = 'A plain sentence') {
  const keep = vi.fn()
  const change = vi.fn()
  /** The smallest host the input rules need. */
  function Field() {
    const ref = useRef<HTMLTextAreaElement>(null)
    const { textareaProps } = useEditorInput({
      ref,
      value,
      onChange: change,
      onKeep: keep,
      isNotesOnly,
    })
    return <textarea aria-label="Note" {...textareaProps} />
  }
  render(<Field />)
  return {
    keep,
    change,
    field: screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Note' }),
  }
}

test.each([
  ['Command', { metaKey: true }],
  ['Control', { ctrlKey: true }],
])(
  '%s+Enter starts a new line in a category for notes and finishes nothing',
  (_key, modifier) => {
    // Arrange
    const { keep, field } = openField(true)

    // Act
    fireEvent.keyDown(field, { key: 'Enter', ...modifier })

    // Assert
    expect(insertText).toHaveBeenCalledExactlyOnceWith(
      'insertText',
      false,
      '\n',
    )
    expect(keep).not.toHaveBeenCalled()
  },
)

test('the new line comes with the place of the edit, so other rows keep their finished mark', () => {
  // Arrange — the browser fires only an input event for this insert, after the selection was replaced.
  const { change, field } = openField(true)
  field.setSelectionRange(2, 7)
  insertText.mockImplementationOnce(() => {
    fireEvent.change(field, { target: { value: 'A \n sentence' } })
    return true
  })

  // Act
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  // Assert
  expect(change).toHaveBeenCalledExactlyOnceWith('A \n sentence', {
    start: 2,
    end: 7,
  })
})

test('Command+Enter still finishes the line in an ordinary category', () => {
  // Arrange
  const { keep, field } = openField(false)

  // Act
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  // Assert
  expect(keep).toHaveBeenCalledOnce()
  expect(insertText).not.toHaveBeenCalled()
})

test('Command+Enter leaves an open IME composition alone in a category for notes', () => {
  // Arrange
  const { keep, field } = openField(true)

  // Act
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true, isComposing: true })

  // Assert
  expect(insertText).not.toHaveBeenCalled()
  expect(keep).not.toHaveBeenCalled()
})

const FINISHED = '- [x] Water the plants'

// Value: protects=the next thing after a finish; fails_when=its letters become a part of the struck line, where nothing can finish them; no_claim=the browser's own insert, which was tried in Chromium.
test.each([
  ['a letter', (field: HTMLElement) => fireEvent(field, typed('C'))],
  [
    'a pasted text',
    (field: HTMLElement) =>
      fireEvent.paste(field, { clipboardData: { getData: () => 'Eggs' } }),
  ],
  [
    'an input method',
    (field: HTMLElement) => fireEvent.keyDown(field, { keyCode: 229 }),
  ],
])('%s at the end of a finished line starts a new line', (_what, write) => {
  // Arrange
  const { field } = openField(false, FINISHED)
  field.setSelectionRange(FINISHED.length, FINISHED.length)

  // Act
  write(field)

  // Assert
  expect(insertText).toHaveBeenCalledExactlyOnceWith('insertText', false, '\n')
})

/** The event that Chromium sends just before it inserts typed letters. */
function typed(data: string): Event {
  return Object.assign(new Event('textInput', { bubbles: true }), { data })
}

// Value: protects=correcting a word in a finished line, and plain writing; fails_when=a line break comes where nobody asked; no_claim=none beyond protects.
test.each([
  ['inside a finished line', FINISHED, 10, false],
  ['at the end of an open line', 'Water the plants', 16, false],
  ['at the end of a finished line in a category for notes', FINISHED, 22, true],
])('a letter %s stays there', (_where, text, caret, isNotesOnly) => {
  // Arrange
  const { field } = openField(isNotesOnly, text)
  field.setSelectionRange(caret, caret)

  // Act
  fireEvent(field, typed('C'))

  // Assert
  expect(insertText).not.toHaveBeenCalled()
})

// Value: protects=the mark of a finished line from a click; fails_when=the caret lands between its hidden letters; no_claim=where the click is.
test('a click on the check mark puts the caret at the first word', () => {
  // Arrange
  const { field } = openField(false, FINISHED)
  field.setSelectionRange(3, 3)

  // Act
  fireEvent.click(field)

  // Assert
  expect([field.selectionStart, field.selectionEnd]).toEqual([6, 6])
})

// Value: protects=a finished line that nobody changed; fails_when=a picture on the clipboard adds an empty line; no_claim=what the browser does with the picture.
test('a paste without text leaves the note alone', () => {
  // Arrange
  const { field } = openField(false, FINISHED)
  field.setSelectionRange(FINISHED.length, FINISHED.length)

  // Act
  fireEvent.paste(field, { clipboardData: { getData: () => '' } })

  // Assert
  expect(insertText).not.toHaveBeenCalled()
})

// Value: protects=words of a finished line from a space that belongs to the next thing; fails_when=the space is added to either line; no_claim=none beyond protects.
test('a space at the end of a finished line only starts the new line', () => {
  // Arrange
  const { field } = openField(false, FINISHED)
  field.setSelectionRange(FINISHED.length, FINISHED.length)
  const space = Object.assign(
    new Event('textInput', { bubbles: true, cancelable: true }),
    { data: ' ' },
  )

  // Act
  fireEvent(field, space)

  // Assert
  expect(insertText).toHaveBeenCalledExactlyOnceWith('insertText', false, '\n')
  expect(space.defaultPrevented).toBe(true)
})
