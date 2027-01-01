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
function openField(
  isNotesOnly: boolean,
  value = 'A plain sentence',
  isAfterFinish = true,
) {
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
      isAfterFinish: () => isAfterFinish,
      isCorrecting: () => !isAfterFinish,
      hasCheckMarks: !isNotesOnly,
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
  [
    'a letter',
    (field: HTMLElement): void => {
      fireEvent.keyDown(field, { key: 'C' })
      fireEvent(field, typed('C'))
    },
  ],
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

// Value: protects=dictated words; fails_when=the line break and the words are two steps, and the caret ends inside the last word; no_claim=the caret itself, see line-marks.test.ts.
test('a text without a key begins the new line in one step', () => {
  // Arrange
  const { field } = openField(false, FINISHED)
  field.setSelectionRange(FINISHED.length, FINISHED.length)

  // Act
  fireEvent(field, typed(' Call Ada'))

  // Assert
  expect(insertText).toHaveBeenCalledExactlyOnceWith(
    'insertText',
    false,
    '\n Call Ada',
  )
})

/** The event that Chromium sends just before it inserts typed letters. */
function typed(data: string): Event {
  return Object.assign(new Event('textInput', { bubbles: true }), { data })
}

// Value: protects=dictated words and the letters after them; fails_when=the line break goes in alone, and Chromium leaves the caret inside the last word; no_claim=what the browser and a dictation app send, which was tried in the real app.
test('a dictated text at the end of a finished line goes in whole, with its new line, and the caret stands behind it', () => {
  // Arrange: Chromium puts the caret where the text alone would end
  vi.useFakeTimers()
  const { field } = openField(false, FINISHED)
  field.setSelectionRange(FINISHED.length, FINISHED.length)
  const dictated = Object.assign(
    new Event('textInput', { bubbles: true, cancelable: true }),
    { data: 'Dictated words' },
  )

  // Act
  fireEvent(field, dictated)
  field.value = `${FINISHED}\nDictated words`
  field.setSelectionRange(field.value.length - 1, field.value.length - 1)
  vi.runAllTimers()

  // Assert
  expect(insertText).toHaveBeenCalledExactlyOnceWith(
    'insertText',
    false,
    '\nDictated words',
  )
  expect(dictated.defaultPrevented).toBe(true)
  expect(field.selectionStart).toBe(`${FINISHED}\nDictated words`.length)
  vi.useRealTimers()
})

// Value: protects=the order of two texts that dictation sends one right after the other; fails_when=the second one arrives before the caret stands behind the first, and lands inside its last word; no_claim=how fast a dictation app sends, and the browser's own insert, which was tried in the real app.
test('a second dictated text that comes at once finds the caret behind the first one', () => {
  // Arrange: Chromium puts the caret where the first text alone would end
  const { field } = openField(false, FINISHED)
  field.setSelectionRange(FINISHED.length, FINISHED.length)
  fireEvent(field, typed('Dictated words'))
  const text = `${FINISHED}\nDictated words`
  field.value = text
  field.setSelectionRange(text.length - 1, text.length - 1)

  // Act
  fireEvent(field, typed(' and more'))

  // Assert
  expect(field.selectionStart).toBe(text.length)
})

test('a dictated text anywhere else goes in as the browser does it', () => {
  // Arrange
  const { field } = openField(false, 'Water the plants')
  field.setSelectionRange(5, 5)
  const dictated = Object.assign(
    new Event('textInput', { bubbles: true, cancelable: true }),
    { data: ' all of' },
  )

  // Act
  fireEvent(field, dictated)

  // Assert
  expect(insertText).not.toHaveBeenCalled()
  expect(dictated.defaultPrevented).toBe(false)
})

// Value: protects=a word that dictation writes without a key, and the record of the finished line; fails_when=the word becomes a part of the struck line; no_claim=where the browser puts the letters, which was tried in the real app.
test('an input method that starts without a key gets its new line before the first letter', () => {
  // Arrange
  const { field } = openField(false, FINISHED)
  field.setSelectionRange(FINISHED.length, FINISHED.length)

  // Act
  fireEvent.compositionStart(field)

  // Assert
  expect(insertText).toHaveBeenCalledExactlyOnceWith('insertText', false, '\n')
})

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

// Value: protects=correcting the last word of a finished line; fails_when=the second letter of the new word goes to a new line; no_claim=what counts as a change, which the store decides.
test('a letter at the end of a finished line stays there after another change', () => {
  // Arrange
  const { field } = openField(false, FINISHED, false)
  field.setSelectionRange(FINISHED.length, FINISHED.length)

  // Act
  fireEvent(field, typed('s'))

  // Assert
  expect(insertText).not.toHaveBeenCalled()
})

// Value: protects=lines that nobody asked to finish; fails_when=Command+Enter on an empty row goes on to the lines further up, or a held key does; no_claim=the button, which shows a far line first.
test('Command+Enter on an empty row means the line right above it and no other', () => {
  // Arrange
  const text = 'Pay the rent\n- [x] Call home\n'
  const { field, keep } = openField(false, text)
  field.setSelectionRange(text.length, text.length)

  // Act
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true, repeat: true })

  // Assert: the caret itself, where there is no line, and only once.
  expect(keep).toHaveBeenCalledExactlyOnceWith(field, text.length)
})

// Value: protects=opening a checkbox by hand where no mark covers it; fails_when=the caret jumps to the words; no_claim=none beyond protects.
test('a click between the brackets stays there where no check mark is shown', () => {
  // Arrange
  const { field } = openField(true, FINISHED)
  field.setSelectionRange(3, 3)

  // Act
  fireEvent.click(field)

  // Assert
  expect([field.selectionStart, field.selectionEnd]).toEqual([3, 3])
})

// Value: protects=the place of a pasted text; fails_when=a text that brings its own line break gets a second one, so cutting and pasting back adds an empty line; no_claim=the browser's own paste.
test.each([
  ['Next', 1],
  ['\nNext', 0],
  ['\r\nNext', 0],
])('%j pasted behind a finished line gets %i line break', (text, breaks) => {
  // Arrange
  const { field } = openField(false, '- [x] Tea')
  field.setSelectionRange(9, 9)

  // Act
  fireEvent.paste(field, { clipboardData: { getData: () => text } })

  // Assert
  expect(insertText).toHaveBeenCalledTimes(breaks)
})

// Value: protects=the last place of a full note; fails_when=a line break takes it, and the letter is refused; no_claim=the limit itself, which the browser keeps.
test('in a note with one place left, a letter behind the last finished line goes into that line', () => {
  // Arrange
  const { field } = openField(false, '- [x] A')
  field.maxLength = 8
  field.setSelectionRange(7, 7)

  // Act
  fireEvent(field, typed('Z'))

  // Assert
  expect(insertText).not.toHaveBeenCalled()
  expect(field.selectionStart).toBe(7)
})

// Value: protects=every character of a text that no key wrote; fails_when=dictation or a text expansion loses the space it begins with; no_claim=the program that writes it.
test('a text without a key keeps the space it begins with, on its new line', () => {
  // Arrange
  const { field } = openField(false, '- [x] Tea')
  field.setSelectionRange(9, 9)

  // Act
  fireEvent(
    field,
    Object.assign(new Event('textInput', { bubbles: true, cancelable: true }), {
      data: '\u3000indented words',
    }),
  )

  // Assert
  expect(insertText).toHaveBeenCalledExactlyOnceWith(
    'insertText',
    false,
    '\n\u3000indented words',
  )
})
