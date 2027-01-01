import { afterEach, expect, test, vi } from 'vitest'

import { formatClockTime } from './formatClockTime'

afterEach(() => {
  vi.restoreAllMocks()
})

/** Stands in for a browser whose clock has 12 or 24 hours. */
const useClockWith = (hour12: boolean): void => {
  const real = new Intl.DateTimeFormat('en-US').resolvedOptions()
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
    ...real,
    hour12,
  })
}

// Value: protects=a time reads like every other clock of the person; fails_when=a browser with 24 hours gets "6:47 PM", or midnight becomes 24:00; no_claim=which browsers write which clock.
test('a browser with 24 hours gets 24 hours, and midnight is 00', () => {
  // Arrange
  useClockWith(false)

  // Act / Assert
  expect(formatClockTime(new Date(2026, 4, 10, 18, 47, 5))).toBe('18:47')
  expect(formatClockTime(new Date(2026, 4, 10, 0, 5, 9))).toBe('00:05')
  expect(formatClockTime(new Date(2026, 4, 10, 18, 47, 5), true)).toBe(
    '18:47:05',
  )
})

test('a browser with 12 hours gets AM and PM, and seconds only when they are asked for', () => {
  // Arrange
  useClockWith(true)

  // Act / Assert
  expect(formatClockTime(new Date(2026, 4, 10, 18, 47, 5))).toBe('6:47 PM')
  expect(formatClockTime(new Date(2026, 4, 10, 0, 5, 9), true)).toBe(
    '12:05:09 AM',
  )
})
