import { ipcRenderer } from 'electron'
import { expect, test, vi } from 'vitest'

import { subscribeWithEarlyEvent } from './subscribeToMain'

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return { ipcRenderer: new EventEmitter() }
})

// Value: protects=View ▸ Your Year while the page starts; fails_when=an event from before the first listener is lost,
// or comes a second time; no_claim=when Electron delivers an event, which the hidden app checks.
test('an event that comes before the page listens reaches its first listener once, and later ones come as usual', () => {
  // Arrange
  const subscribe = subscribeWithEarlyEvent('offline-editor-open-year')
  const first = vi.fn()
  const second = vi.fn()
  ipcRenderer.emit('offline-editor-open-year', {}, false)

  // Act
  const stop = subscribe(first)
  subscribe(second)
  ipcRenderer.emit('offline-editor-open-year', {}, true)
  stop()
  ipcRenderer.emit('offline-editor-open-year', {}, true)

  // Assert
  expect(first.mock.calls).toEqual([[false], [true]])
  expect(second.mock.calls).toEqual([[true], [true]])
})
