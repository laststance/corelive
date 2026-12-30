// @vitest-environment happy-dom
/**
 * @fileoverview What Command+Enter does in a category for notes and in an ordinary one.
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

/** Mounts the writing field with only its input rules, and reports the lines it wants to keep. */
function openField(isNotesOnly: boolean) {
  const keep = vi.fn()
  /** The smallest host the input rules need. */
  function Field() {
    const ref = useRef<HTMLTextAreaElement>(null)
    const { textareaProps } = useEditorInput({
      ref,
      value: 'A plain sentence',
      onChange: () => undefined,
      onKeep: keep,
      isNotesOnly,
    })
    return <textarea aria-label="Note" {...textareaProps} />
  }
  render(<Field />)
  return { keep, field: screen.getByRole('textbox', { name: 'Note' }) }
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
