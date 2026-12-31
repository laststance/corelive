// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest'

import { formatAcceleratorForDisplay } from './formatAcceleratorForDisplay'
import { keyboardEventToAccelerator } from './settings/utils/keyboardEventToAccelerator'
import { keyboardEventToLoneModifierBinding } from './settings/utils/keyboardEventToLoneModifierBinding'

describe('formatAcceleratorForDisplay', () => {
  test('renders Cmd + digit as a tight ⌘ glyph group on macOS', () => {
    // Arrange + Act
    const display = formatAcceleratorForDisplay('CommandOrControl+3', 'darwin')

    // Assert
    expect(display).toBe('⌘3')
  })

  test('renders Option + Space with the ⌥ glyph on macOS', () => {
    // Arrange + Act
    const display = formatAcceleratorForDisplay('Alt+Space', 'darwin')

    // Assert
    expect(display).toBe('⌥ space')
  })

  test('orders modifiers Shift-before-Command per Apple HIG', () => {
    // Arrange + Act: capture util emits Command first; display must reorder.
    const display = formatAcceleratorForDisplay(
      'CommandOrControl+Shift+N',
      'darwin',
    )

    // Assert
    expect(display).toBe('⇧⌘N')
  })

  test('renders Control as the ⌃ caret glyph on macOS', () => {
    // Arrange + Act
    const display = formatAcceleratorForDisplay('Control+Shift+A', 'darwin')

    // Assert
    expect(display).toBe('⌃⇧A')
  })

  test('renders an arrow key as its glyph on macOS', () => {
    // Arrange + Act
    const display = formatAcceleratorForDisplay('CommandOrControl+Up', 'darwin')

    // Assert
    expect(display).toBe('⌘↑')
  })

  test('renders ASCII labels joined with plus off macOS', () => {
    // Arrange + Act
    const display = formatAcceleratorForDisplay('CommandOrControl+3', 'other')

    // Assert
    expect(display).toBe('Ctrl+3')
  })

  test('returns an empty string for an unbound accelerator', () => {
    // Arrange + Act
    const display = formatAcceleratorForDisplay('', 'darwin')

    // Assert
    expect(display).toBe('')
  })

  test('renders a native lone-modifier binding as its labelled glyph on macOS', () => {
    // Arrange + Act
    const display = formatAcceleratorForDisplay(
      'lone-modifier:rightOption',
      'darwin',
    )

    // Assert
    expect(display).toBe('Right ⌥')
  })

  test('renders a native lone-modifier binding the same off macOS (no token to split)', () => {
    // Arrange + Act
    const display = formatAcceleratorForDisplay(
      'lone-modifier:leftCommand',
      'other',
    )

    // Assert
    expect(display).toBe('Left ⌘')
  })

  test('renders the bare id, never the raw sentinel, for an unknown lone-modifier', () => {
    // Arrange + Act: a corrupt/unknown id must not leak the 'lone-modifier:'
    // prefix into the UI — it falls back to the bare id.
    const display = formatAcceleratorForDisplay('lone-modifier:bogus', 'darwin')

    // Assert
    expect(display).toBe('bogus')
  })

  test('round-trips a captured lone modifier from keydown to display label', () => {
    // Arrange: the lone-modifier handoff — whatever the capture util emits on a
    // clean single-modifier press must render cleanly here.
    const event = new KeyboardEvent('keydown', {
      code: 'AltRight',
      altKey: true,
    })

    // Act
    const binding = keyboardEventToLoneModifierBinding(event)
    const display = binding
      ? formatAcceleratorForDisplay(binding, 'darwin')
      : ''

    // Assert
    expect(binding).toBe('lone-modifier:rightOption')
    expect(display).toBe('Right ⌥')
  })

  test('round-trips a captured chord from keydown to display glyphs', () => {
    // Arrange: the exact handoff the capture box relies on — whatever
    // keyboardEventToAccelerator emits must render cleanly here.
    const event = new KeyboardEvent('keydown', {
      code: 'KeyN',
      metaKey: true,
      shiftKey: true,
    })

    // Act
    const accelerator = keyboardEventToAccelerator(event)
    const display = accelerator
      ? formatAcceleratorForDisplay(accelerator, 'darwin')
      : ''

    // Assert
    expect(accelerator).toBe('CommandOrControl+Shift+N')
    expect(display).toBe('⇧⌘N')
  })
})
