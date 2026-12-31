import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { AppearanceSettings } from './AppearanceSettings'

const account = vi.hoisted(() => ({
  status: 'idle',
  save: vi.fn(),
  retry: null as (() => void) | null,
}))
vi.mock('@/providers/DashboardAppearanceProvider', () => ({
  useDashboardThemeStatus: () => account.status,
  useDashboardThemeRetry: () => account.retry,
}))
vi.mock('@/hooks/useThemeAxis', () => ({
  useNextThemesPersistence: () => ({
    value: 'light',
    resolvedValue: 'light',
    systemValue: 'light',
    setValue: account.save,
    mounted: true,
  }),
}))

beforeEach(() => {
  account.status = 'idle'
  account.retry = null
  account.save.mockClear()
})
afterEach(() => vi.useRealTimers())

test('a choice that was not saved can be sent again beside the palettes', async () => {
  // Arrange
  const retry = vi.fn()
  account.status = 'error'
  account.retry = retry
  render(<AppearanceSettings />)
  expect(screen.getByRole('status')).toHaveTextContent(
    'Not saved, so your old theme is back.',
  )

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

  // Assert
  expect(retry).toHaveBeenCalledTimes(1)
})

test('"Saved." goes away after some seconds', () => {
  // Arrange
  vi.useFakeTimers()
  account.status = 'success'
  render(<AppearanceSettings />)
  expect(screen.getByRole('status')).toHaveTextContent('Saved.')

  // Act
  act(() => vi.advanceTimersByTime(6_000))

  // Assert
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})
