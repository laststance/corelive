import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import {
  SIGNIN_LOAD_TIMEOUT_MS,
  SignInCoordinator,
  type LoginWindowObserver,
} from './SignInCoordinator'

/** Builds a coordinator over fake windows that expose the registered observer. */
function createFixture(
  options: { online?: boolean; windowOpen?: boolean } = {},
) {
  let observer: LoginWindowObserver | null = null
  let open = options.windowOpen ?? false
  const windows = {
    hasLoginWindow: () => open,
    showLoginWindow: vi.fn(() => {
      open = true
    }),
    openLoginWindowBehind: vi.fn(() => {
      if (open) return 'already-open' as const
      open = true
      return 'opened' as const
    }),
    closeLoginWindow: vi.fn(() => {
      if (!open) return
      open = false
      observer?.closed()
    }),
    setLoginWindowObserver: vi.fn((next: LoginWindowObserver | null) => {
      observer = next
    }),
  }
  const onChange = vi.fn()
  const log = vi.fn()
  const coordinator = new SignInCoordinator({
    windows,
    isOnline: () => options.online ?? true,
    onChange,
    log,
  })
  return {
    coordinator,
    windows,
    onChange,
    log,
    observer: (): LoginWindowObserver => observer!,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

test('does not open the login window while the Mac is offline', () => {
  // Arrange
  const fixture = createFixture({ online: false })

  // Act
  const result = fixture.coordinator.start()

  // Assert
  expect(result).toEqual({ status: 'offline' })
  expect(fixture.windows.showLoginWindow).not.toHaveBeenCalled()
  expect(fixture.coordinator.state).toBe('idle')
})

test('reports in-progress while the login window is open and idle again when Cancel closes it', () => {
  // Arrange
  const fixture = createFixture()
  fixture.coordinator.start()
  expect(fixture.coordinator.state).toBe('in-progress')

  // Act
  fixture.coordinator.cancel()

  // Assert
  expect(fixture.windows.closeLoginWindow).toHaveBeenCalledOnce()
  expect(fixture.coordinator.state).toBe('idle')
})

// Value: protects=somebody who writes while an agent opens the sign-in; fails_when=its window takes the way of the
// Settings button, which brings it to the front, or a page that does not load stays on the screen; no_claim=the window itself.
test('a sign-in that an agent starts opens behind, and ends like any other when its page does not load', () => {
  // Arrange
  const fixture = createFixture()

  // Act
  const answers = [
    fixture.coordinator.startForAgent(),
    fixture.coordinator.startForAgent(),
  ]
  const progress = fixture.coordinator.state
  fixture.observer().loadFailed()

  // Assert
  expect(answers).toEqual(['opened', 'already-open'])
  expect(progress).toBe('in-progress')
  expect(fixture.windows.showLoginWindow).not.toHaveBeenCalled()
  expect(fixture.coordinator.state).toBe('unreachable')
})

// Value: protects=somebody whose sign-in window still loads; fails_when=an agent that asks for the same window stops its
// 20 seconds, or takes the sign-in of LiveEditor's own button over; no_claim=what that button does on a failure.
test('an agent that asks for an open sign-in window changes nothing about it', () => {
  // Arrange: one window of Settings that hangs, and one that LiveEditor opened itself
  const ofSettings = createFixture()
  ofSettings.coordinator.start()
  const ofLiveEditor = createFixture({ windowOpen: true })

  // Act
  ofSettings.coordinator.startForAgent()
  ofLiveEditor.coordinator.startForAgent()
  vi.advanceTimersByTime(SIGNIN_LOAD_TIMEOUT_MS)

  // Assert
  expect(ofSettings.coordinator.state).toBe('unreachable')
  expect(ofLiveEditor.coordinator.state).toBe('idle')
  expect(ofLiveEditor.observer().loadFailed()).toBe(false)
})

test('a sign-in that an agent starts opens no window while the Mac is offline', () => {
  // Arrange
  const fixture = createFixture({ online: false })

  // Act
  const answer = fixture.coordinator.startForAgent()

  // Assert
  expect(answer).toBe('offline')
  expect(fixture.windows.openLoginWindowBehind).not.toHaveBeenCalled()
})

test('returns to idle when the user closes the login window without signing in', () => {
  // Arrange
  const fixture = createFixture()
  fixture.coordinator.start()
  expect(fixture.coordinator.state).toBe('in-progress')

  // Act
  fixture.observer().closed()

  // Assert
  expect(fixture.coordinator.state).toBe('idle')
})

test('closes the window and reports unreachable when the login page fails to load', () => {
  // Arrange
  const fixture = createFixture()
  fixture.coordinator.start()

  // Act
  const handled = fixture.observer().loadFailed()

  // Assert
  expect(handled).toBe(true)
  expect(fixture.coordinator.state).toBe('unreachable')
  expect(fixture.windows.closeLoginWindow).toHaveBeenCalledOnce()
  expect(fixture.log).toHaveBeenCalledWith('SIGNIN_PAGE_UNREACHABLE')
})

test('reports unreachable when the login page has not finished loading after 20 seconds', () => {
  // Arrange
  const fixture = createFixture()
  fixture.coordinator.start()

  // Act
  vi.advanceTimersByTime(SIGNIN_LOAD_TIMEOUT_MS)

  // Assert
  expect(fixture.coordinator.state).toBe('unreachable')
  expect(fixture.windows.closeLoginWindow).toHaveBeenCalledOnce()
})

test('does not time out once the login page finished loading', () => {
  // Arrange
  const fixture = createFixture()
  fixture.coordinator.start()

  // Act
  fixture.observer().loaded()
  vi.advanceTimersByTime(SIGNIN_LOAD_TIMEOUT_MS * 2)

  // Assert
  expect(fixture.coordinator.state).toBe('in-progress')
})

test('Try again after unreachable opens the login window anew', () => {
  // Arrange
  const fixture = createFixture()
  fixture.coordinator.start()
  fixture.observer().loadFailed()

  // Act
  const result = fixture.coordinator.start()

  // Assert
  expect(result).toEqual({ status: 'opened' })
  expect(fixture.coordinator.state).toBe('in-progress')
  expect(fixture.windows.showLoginWindow).toHaveBeenCalledTimes(2)
})

test('ignores a load failure of a login window the user opened elsewhere', () => {
  // Arrange
  const fixture = createFixture()

  // Act
  const handled = fixture.observer().loadFailed()

  // Assert
  expect(handled).toBe(false)
  expect(fixture.coordinator.state).toBe('idle')
})
