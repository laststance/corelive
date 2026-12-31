import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { ThemeProvider } from '@/providers/ThemeProvider'

import { AccountSettings } from './AccountSettings'
import { AppearanceSettings } from './AppearanceSettings'
import { KeyboardSettings } from './KeyboardSettings'

const clerk = vi.hoisted(() => ({
  signOut: vi.fn(async () => undefined),
  openUserProfile: vi.fn(),
}))
vi.mock('@clerk/nextjs', () => ({
  useClerk: () => clerk,
  useUser: () => ({
    user: {
      firstName: 'Hana',
      emailAddresses: [{ emailAddress: 'hana@example.com' }],
    },
  }),
  useAuth: () => ({ userId: null }),
}))

afterEach(() => {
  window.localStorage.clear()
  vi.clearAllMocks()
})

test('the web Settings page has a Theme section without the settings of the Mac app', async () => {
  // Arrange / Act
  render(
    <ThemeProvider>
      <AppearanceSettings />
    </ThemeProvider>,
  )

  // Assert
  const section = screen.getByRole('region', { name: 'Theme' })
  expect(section).toBeVisible()
  expect(await within(section).findByText('Palette')).toBeVisible()
  expect(screen.queryByText('Show Today Ember')).not.toBeInTheDocument()
  expect(screen.queryByText('Hide App Icon')).not.toBeInTheDocument()
})

// Value: protects=a palette tried out by accident is one press away from the old theme; fails_when=Undo is missing or lands on another theme; no_claim=the copy in the account.
test('Undo brings back the theme from before the last choice', async () => {
  // Arrange
  window.localStorage.setItem('corelive-theme', 'system')
  const user = userEvent.setup()
  render(
    <ThemeProvider>
      <AppearanceSettings />
    </ThemeProvider>,
  )
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()

  // Act
  await user.click(await screen.findByRole('radio', { name: /Harbor/ }))

  // Assert
  await waitFor(() =>
    expect(window.localStorage.getItem('corelive-theme')).toMatch(/^harbor-/),
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  await waitFor(() =>
    expect(window.localStorage.getItem('corelive-theme')).toBe('system'),
  )
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
})

test('Account names who is signed in, opens the account, and logs out', async () => {
  // Arrange
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AccountSettings />
    </QueryClientProvider>,
  )

  // Assert
  expect(screen.getByText('Hana')).toBeVisible()
  expect(screen.getByText('hana@example.com')).toBeVisible()

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Manage account' }))
  await userEvent.click(screen.getByRole('button', { name: 'Log out' }))

  // Assert
  expect(clerk.openUserProfile).toHaveBeenCalledTimes(1)
  expect(clerk.signOut).toHaveBeenCalledTimes(1)
})

test('Keyboard remembers that the single-letter keys are off', async () => {
  // Arrange
  render(<KeyboardSettings />)
  const singleKeys = screen.getByRole('switch', { name: 'Single-letter keys' })
  expect(singleKeys).toBeChecked()

  // Act
  await userEvent.click(singleKeys)

  // Assert
  expect(singleKeys).not.toBeChecked()
  expect(window.localStorage.getItem('corelive-single-keys')).toBe('off')
  await act(async () => userEvent.click(singleKeys))
  expect(singleKeys).toBeChecked()
})
