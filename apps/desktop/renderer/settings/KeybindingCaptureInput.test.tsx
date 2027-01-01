// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, test, vi } from 'vitest'

import { KeybindingCaptureInput } from './KeybindingCaptureInput'

/**
 * Render the capture box as a controlled field so the displayed glyph reflects
 * captured chords, while still exposing the raw onChange payload for assertions.
 * @param initialValue - Starting accelerator (`''` = unbound).
 * @returns The onChange spy and the box's button element (resolved by aria-label).
 * @example const { onChange, button } = renderCaptureBox()
 */
function renderCaptureBox(initialValue = ''): {
  onChange: ReturnType<typeof vi.fn>
  button: HTMLElement
} {
  const onChange = vi.fn()
  function Harness(): React.ReactElement {
    const [value, setValue] = useState(initialValue)
    return (
      <KeybindingCaptureInput
        value={value}
        ariaLabel="Toggle LiveEditor"
        onChange={async (accelerator) => {
          onChange(accelerator)
          setValue(accelerator)
          return true
        }}
      />
    )
  }
  render(<Harness />)
  return { onChange, button: screen.getByLabelText('Toggle LiveEditor') }
}

describe('KeybindingCaptureInput', () => {
  test('shows the empty invite, then the recording prompt once activated', () => {
    // Arrange
    const { button } = renderCaptureBox()

    // Assert: unbound state invites the click that starts recording.
    expect(button).toHaveTextContent('Click to set')

    // Act
    fireEvent.click(button)

    // Assert: clicking enters recording and prompts for the chord.
    expect(button).toHaveTextContent('Press keys…')
  })

  test('captures ⌘+3 as a CommandOrControl accelerator', () => {
    // Arrange
    const { onChange, button } = renderCaptureBox()

    // Act: enter recording, then press the chord.
    fireEvent.click(button)
    fireEvent.keyDown(button, { code: 'Digit3', metaKey: true })

    // Assert: metaKey maps to CommandOrControl (matches the app's defaults).
    expect(onChange).toHaveBeenCalledWith('CommandOrControl+3')
  })

  test('captures Alt+Space even though Space would otherwise activate the button', () => {
    // Arrange
    const { onChange, button } = renderCaptureBox()

    // Act
    fireEvent.click(button)
    fireEvent.keyDown(button, { code: 'Space', altKey: true })

    // Assert: the recording box owns Space, so Alt+Space binds rather than clicking.
    expect(onChange).toHaveBeenCalledWith('Alt+Space')
  })

  test('keeps recording when an incomplete chord (bare Space, no modifier) is pressed', () => {
    // Arrange
    const { onChange, button } = renderCaptureBox()

    // Act
    fireEvent.click(button)
    fireEvent.keyDown(button, { code: 'Space' })

    // Assert: a modifier-less key is not bindable, so nothing commits and the
    // box says what is missing and waits for a real chord.
    expect(onChange).not.toHaveBeenCalled()
    expect(button).toHaveTextContent('Add ⌘, ⌥ or ⌃')
    fireEvent.keyDown(button, { code: 'Space', altKey: true })
    expect(onChange).toHaveBeenCalledExactlyOnceWith('Alt+Space')
  })

  test('does not capture the activation keypress that precedes recording', () => {
    // Arrange
    const { onChange, button } = renderCaptureBox()

    // Act: a keydown BEFORE recording (the Enter/Space that triggers the click
    // which starts recording) must be left for the native button.
    const enter = createEvent.keyDown(button, { code: 'Enter' })
    fireEvent(button, enter)

    // Assert: nothing captured, and the event is not swallowed.
    expect(onChange).not.toHaveBeenCalled()
    expect(enter.defaultPrevented).toBe(false)
  })

  test('traps Tab while recording but releases it after Escape (keyboard escape hatch)', () => {
    // Arrange
    const { onChange, button } = renderCaptureBox('Alt+Space')
    fireEvent.click(button)

    // Act + Assert: while recording, Tab is swallowed so focus can't silently
    // leave mid-capture and Shift+Tab-style chords stay capturable.
    const tabWhileRecording = createEvent.keyDown(button, { code: 'Tab' })
    fireEvent(button, tabWhileRecording)
    expect(tabWhileRecording.defaultPrevented).toBe(true)

    // Escape ends recording without changing the binding.
    fireEvent.keyDown(button, { code: 'Escape' })
    expect(onChange).not.toHaveBeenCalled()
    expect(button).toHaveTextContent('⌥ space')

    // After Escape, Tab is no longer trapped — the user can leave by keyboard.
    const tabAfterEscape = createEvent.keyDown(button, { code: 'Tab' })
    fireEvent(button, tabAfterEscape)
    expect(tabAfterEscape.defaultPrevented).toBe(false)
  })

  test('clears the binding when Backspace is pressed while recording', () => {
    // Arrange
    const { onChange, button } = renderCaptureBox('Alt+Space')

    // Act
    fireEvent.click(button)
    fireEvent.keyDown(button, { code: 'Backspace' })

    // Assert: Backspace unbinds (emits the empty accelerator).
    expect(onChange).toHaveBeenCalledWith('')
  })

  test('clears the binding when Delete is pressed while recording', () => {
    // Arrange
    const { onChange, button } = renderCaptureBox('Alt+Space')

    // Act
    fireEvent.click(button)
    fireEvent.keyDown(button, { code: 'Delete' })

    // Assert: Delete unbinds (emits the empty accelerator).
    expect(onChange).toHaveBeenCalledWith('')
  })

  test('ignores keydowns while an IME is composing so it never hijacks voice/IME input', () => {
    // Arrange
    const { onChange, button } = renderCaptureBox()
    fireEvent.click(button)

    // Act: a composing keydown must pass through untouched (the JP voice-input
    // user relies on the composition reaching the OS).
    const composing = createEvent.keyDown(button, {
      code: 'Digit3',
      metaKey: true,
      isComposing: true,
    })
    fireEvent(button, composing)

    // Assert: nothing captured and the key is not swallowed.
    expect(onChange).not.toHaveBeenCalled()
    expect(composing.defaultPrevented).toBe(false)
  })

  test('captures a lone Right Option pressed and released by itself', async () => {
    // Arrange
    const { onChange, button } = renderCaptureBox()

    // Act: enter recording, press the right Option key alone, then release it.
    fireEvent.click(button)
    fireEvent.keyDown(button, { code: 'AltRight', altKey: true })
    fireEvent.keyUp(button, { code: 'AltRight' })

    // Assert: the clean press→release commits the native lone-modifier binding,
    // and the box shows its labelled glyph.
    expect(onChange).toHaveBeenCalledWith('lone-modifier:rightOption')
    await waitFor(() => expect(button).toHaveTextContent('Right ⌥'))
  })

  // Value: protects=a second try right after a refusal; fails_when="Choose other keys." stands there and the box does not listen, or Escape goes on to the window and closes it; no_claim=which keys are refused.
  test('goes on listening after refused keys, until other ones are taken', async () => {
    // Arrange
    const onKeyDown = vi.fn()
    const onChange = vi.fn(
      async (accelerator: string) => accelerator !== 'CommandOrControl+C',
    )
    render(
      <div onKeyDown={onKeyDown}>
        <KeybindingCaptureInput
          value="Alt+Space"
          ariaLabel="Toggle LiveEditor"
          onChange={onChange}
        />
      </div>,
    )
    const button = screen.getByLabelText('Toggle LiveEditor')
    fireEvent.click(button)

    // Act
    fireEvent.keyDown(button, { code: 'KeyC', metaKey: true })
    await act(async () => undefined)

    // Assert
    expect(button).toHaveTextContent('Press keys…')

    // Act
    fireEvent.keyDown(button, { code: 'KeyK', metaKey: true })

    // Assert
    await waitFor(() => expect(button).toHaveTextContent('⌥ space'))
    expect(onChange).toHaveBeenLastCalledWith('CommandOrControl+K')

    // Act
    fireEvent.click(button)
    fireEvent.keyDown(button, { code: 'KeyC', metaKey: true })
    await act(async () => undefined)
    fireEvent.keyDown(button, { code: 'Escape' })

    // Assert
    expect(button).toHaveTextContent('⌥ space')
    expect(onKeyDown).not.toHaveBeenCalled()
  })

  test('distinguishes the left modifier from the right when captured alone', () => {
    // Arrange
    const { onChange, button } = renderCaptureBox()

    // Act
    fireEvent.click(button)
    fireEvent.keyDown(button, { code: 'ShiftLeft', shiftKey: true })
    fireEvent.keyUp(button, { code: 'ShiftLeft' })

    // Assert: left Shift binds distinctly from right Shift (the native path's point).
    expect(onChange).toHaveBeenCalledWith('lone-modifier:leftShift')
  })

  test('binds the chord, not a lone modifier, when a key follows the held modifier', () => {
    // Arrange
    const { onChange, button } = renderCaptureBox()

    // Act: hold Option, press a letter (forms Alt+X), then release Option.
    fireEvent.click(button)
    fireEvent.keyDown(button, { code: 'AltRight', altKey: true })
    fireEvent.keyDown(button, { code: 'KeyX', altKey: true })
    fireEvent.keyUp(button, { code: 'AltRight' })

    // Assert: the chord commits and the trailing key-up never emits a lone binding.
    expect(onChange).toHaveBeenCalledWith('Alt+X')
    expect(onChange).not.toHaveBeenCalledWith('lone-modifier:rightOption')
  })

  test('captures nothing when two modifiers are held together then released', () => {
    // Arrange
    const { onChange, button } = renderCaptureBox()

    // Act: Command down (arms a candidate), then Control down (forms a 2-modifier
    // chord-in-progress, disarming it), then release both.
    fireEvent.click(button)
    fireEvent.keyDown(button, { code: 'MetaLeft', metaKey: true })
    fireEvent.keyDown(button, {
      code: 'ControlLeft',
      metaKey: true,
      ctrlKey: true,
    })
    fireEvent.keyUp(button, { code: 'ControlLeft' })
    fireEvent.keyUp(button, { code: 'MetaLeft' })

    // Assert: neither release commits a lone modifier; the box keeps recording.
    expect(onChange).not.toHaveBeenCalled()
    expect(button).toHaveTextContent('Press keys…')
  })

  test('does not start recording when disabled', () => {
    // Arrange
    const onChange = vi.fn()
    render(
      <KeybindingCaptureInput
        value=""
        ariaLabel="Toggle LiveEditor"
        disabled
        onChange={onChange}
      />,
    )
    const button = screen.getByLabelText('Toggle LiveEditor')

    // Act
    fireEvent.click(button)
    fireEvent.keyDown(button, { code: 'Digit3', metaKey: true })

    // Assert: a disabled box captures nothing.
    expect(onChange).not.toHaveBeenCalled()
  })
})
