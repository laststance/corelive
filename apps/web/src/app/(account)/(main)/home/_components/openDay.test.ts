import { afterEach, expect, test, vi } from 'vitest'

import { closeDay, openDay } from './openDay'

afterEach(() => {
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

// Value: protects=the Back button closes a day and does not leave the page; fails_when=opening replaces the step before it, or every next day adds one; no_claim=how Next.js follows the address, which QA checks.
test('a day is one step of the browser history, however many days follow in it', () => {
  // Arrange
  window.history.replaceState(null, '', '/home?category=2#journal')
  const steps = window.history.length

  // Act
  openDay('2026-12-30')
  openDay('2026-12-29')

  // Assert
  expect(window.location.search).toBe('?category=2&date=2026-12-29')
  expect(window.location.hash).toBe('#journal')
  expect(window.history.length).toBe(steps + 1)
})

test('closing a day goes back to the step before it', () => {
  // Arrange
  window.history.replaceState(null, '', '/home')
  const back = vi.spyOn(window.history, 'back').mockReturnValue()
  openDay('2026-12-30')

  // Act
  closeDay()

  // Assert
  expect(back).toHaveBeenCalledTimes(1)
})

test('closing a day from a direct link stays on the page', () => {
  // Arrange
  window.history.replaceState(null, '', '/home?date=2026-12-30')
  const back = vi.spyOn(window.history, 'back').mockReturnValue()

  // Act
  closeDay()

  // Assert
  expect(back).not.toHaveBeenCalled()
  expect(window.location.search).toBe('')
})

test('a whole day is no part of the address when the page shows all categories', () => {
  // Arrange
  window.history.replaceState(null, '', '/home')

  // Act
  openDay('2026-12-30', { isWhole: true })

  // Assert
  expect(window.location.search).toBe('?date=2026-12-30')
})
