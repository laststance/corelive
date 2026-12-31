import type { WebContents } from 'electron'
import { expect, test, vi } from 'vitest'

import { requestStep } from '../requestStep'

/** A page at an address, with what main can ask it. */
const pageAt = (url: string) => ({
  getURL: () => url,
  send: vi.fn(),
  undo: vi.fn(),
  redo: vi.fn(),
  isDestroyed: () => false,
})

// Value: protects=Edit ▸ Undo in every window; fails_when=LiveEditor is asked for a step of Chromium, or a field of another window gets a message that it does not know; no_claim=what LiveEditor does with it, see NativeEditor.first-line.test.tsx.
test('LiveEditor is asked itself, and every other window undoes in its field', () => {
  // Arrange
  const editor = pageAt('corelive-editor://app/index.html')
  const settings = pageAt('corelive-editor://app/settings.html')

  // Act
  requestStep(editor as unknown as WebContents, 'undo')
  requestStep(settings as unknown as WebContents, 'redo')

  // Assert
  expect(editor.send).toHaveBeenCalledExactlyOnceWith(
    'offline-editor-step',
    'undo',
  )
  expect(editor.undo).not.toHaveBeenCalled()
  expect(settings.redo).toHaveBeenCalledOnce()
  expect(settings.send).not.toHaveBeenCalled()
})
