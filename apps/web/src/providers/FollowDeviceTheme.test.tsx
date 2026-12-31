import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { FollowDeviceTheme } from './FollowDeviceTheme'

const stored = vi.hoisted(() => ({ theme: 'harbor-system' }))
vi.mock('next-themes', () => ({ useTheme: () => ({ theme: stored.theme }) }))

const page = document.documentElement
/** The setting of the device, and who wants to hear when it changes. */
let device: { matches: boolean; listeners: Set<() => void> }

beforeEach(() => {
  device = { matches: false, listeners: new Set() }
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return device.matches
    },
    addEventListener: (_: string, listener: () => void) =>
      device.listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      device.listeners.delete(listener),
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
  delete page.dataset.theme
})

/** Changes the device between light and dark. */
function setDevice(isDark: boolean): void {
  device.matches = isDark
  for (const listener of device.listeners) listener()
}

// Value: protects=a palette that follows the device has its colors at every moment; fails_when=the page keeps the name of a theme without styles, or the old colors after the device changed; no_claim=the first paint, which QA checks in a browser.
test('a palette on System has the colors of the device, also after it changes', async () => {
  // Arrange
  stored.theme = 'harbor-system'
  render(<FollowDeviceTheme />)

  // Act: next-themes writes the stored name as it is.
  await act(async () => page.setAttribute('data-theme', 'harbor-system'))
  const byDay = page.dataset.theme
  act(() => setDevice(true))

  // Assert
  expect(byDay).toBe('harbor-light')
  expect(page.dataset.theme).toBe('harbor-dark')
})

test('a palette that somebody set to Light stays light when the device goes dark', async () => {
  // Arrange: on a light device both look the same.
  stored.theme = 'rose-tea-system'
  const { rerender } = render(<FollowDeviceTheme />)
  await act(async () => page.setAttribute('data-theme', 'rose-tea-system'))

  // Act
  stored.theme = 'rose-tea-light'
  rerender(<FollowDeviceTheme />)
  await act(async () => page.setAttribute('data-theme', 'rose-tea-light'))
  act(() => setDevice(true))

  // Assert
  expect(page.dataset.theme).toBe('rose-tea-light')
})
