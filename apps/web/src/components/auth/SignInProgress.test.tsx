import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { SignInProgress } from './SignInProgress'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

// Value: protects=the browser step of the Mac app's sign-in never turns forever; fails_when=a blocked script leaves "Signing you in…" on screen without a way out; no_claim=what blocked it.
test('a sign-in that hangs says what may stop it and offers a reload', () => {
  // Arrange
  render(<SignInProgress title="Opening Google…" />)
  expect(screen.getByRole('heading', { name: 'Opening Google…' })).toBeVisible()

  // Act
  act(() => vi.advanceTimersByTime(12_000))

  // Assert
  expect(
    screen.getByRole('heading', { name: 'This takes longer than usual' }),
  ).toBeVisible()
  expect(screen.getByRole('button', { name: 'Reload the page' })).toBeVisible()
})
