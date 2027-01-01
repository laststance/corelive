// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import type { AccountStatus } from '@corelive/desktop-contract/offline-account'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { ElectronSettingsPage } from '../ElectronSettingsPage'
import { renderWithSettings } from '../settingsTestkit'

import { AccountSection } from './AccountSection'

const NOW = Date.UTC(2026, 10, 3, 12, 0, 0)

/** Mounts the section with a heading ref, like ElectronSettingsPage does. */
function Harness({ onOpen = () => undefined }: { onOpen?: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  return <AccountSection headingRef={headingRef} onOpenSyncDetails={onOpen} />
}

const ATTACHED: Partial<AccountStatus> = {
  state: 'attached',
  boundEmail: 'raphtalia@example.com',
  lastSyncedAt: NOW - 5 * 60_000,
}

/** The primary actions of the Account section (buttons flagged data-primary). */
function primaryButtons(): string[] {
  return screen
    .getAllByRole('button')
    .filter((button) => button.dataset.primary === 'true')
    .map((button) => button.textContent ?? '')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
})
afterEach(() => {
  vi.useRealTimers()
})

test('state A offers CoreLive Dashboard sign-in as its only primary action', async () => {
  // Arrange / Act
  await renderWithSettings(<Harness />)

  // Assert
  expect(
    screen.getByText(
      'CoreLive works without an account. Sign in to see your finished lines on CoreLive Dashboard too. Your notes stay on this Mac.',
    ),
  ).toBeVisible()
  expect(primaryButtons()).toEqual(['Sign in'])
})

test('state B shows the email, an up-to-date line and Open CoreLive Dashboard as the only primary action', async () => {
  // Arrange / Act
  await renderWithSettings(<Harness />, { account: ATTACHED })

  // Assert
  expect(screen.getByText('raphtalia@example.com')).toBeVisible()
  expect(screen.getByText('Up to date · checked 5 minutes ago')).toBeVisible()
  expect(primaryButtons()).toEqual(['Open CoreLive Dashboard'])
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible()
  expect(screen.queryByText(/changes? needs? a look/)).toBeNull()
})

test('state B never claims everything is on CoreLive Dashboard while keeps wait, and links changes that need a look', async () => {
  // Arrange / Act
  await renderWithSettings(<Harness />, {
    account: { ...ATTACHED, waitingCount: 3, needsALookCount: 2 },
  })

  // Assert
  expect(
    screen.getByText(
      '3 finished lines waiting to send · checked 5 minutes ago',
    ),
  ).toBeVisible()
  expect(screen.queryByText(/Up to date/)).toBeNull()
  expect(
    screen.getByRole('button', { name: '2 changes need a look' }),
  ).toBeVisible()
})

test('state B falls back to "your account" when no verified email is known', async () => {
  // Arrange / Act
  await renderWithSettings(<Harness />, {
    account: { ...ATTACHED, boundEmail: null },
  })

  // Assert
  expect(screen.getByText('your account')).toBeVisible()
})

test('state C says this Mac syncs with the bound account and offers Sign in as its only primary action', async () => {
  // Arrange / Act
  await renderWithSettings(<Harness />, {
    account: { state: 'signed-out', boundEmail: 'raphtalia@example.com' },
  })

  // Assert
  expect(
    screen.getByText(/You are signed out of/).closest('p'),
  ).toHaveTextContent(
    'You are signed out of raphtalia@example.com. Sign in to sync again. Your writing stays on this Mac.',
  )
  expect(primaryButtons()).toEqual(['Sign in'])
})

test('state D names both accounts and offers Sign out as its only primary action', async () => {
  // Arrange / Act
  await renderWithSettings(<Harness />, {
    account: {
      state: 'other-account',
      boundEmail: 'raphtalia@example.com',
      signedInEmail: 'other@example.com',
    },
  })

  // Assert
  expect(
    screen.getByText(/This Mac syncs with/).closest('p'),
  ).toHaveTextContent(
    "This Mac syncs with raphtalia@example.com. You're signed in as other@example.com.",
  )
  expect(primaryButtons()).toEqual(['Sign out'])
})

// Value: protects=the one true sentence about a deleted account and the way on; fails_when=the address, the safety of the writing or Sign in is missing, or a button for the old account is left; no_claim=when main reports the state.
test.each([
  [
    'raphtalia@example.com',
    'The account raphtalia@example.com was deleted. Your notes and finished lines are still on this Mac. Sign in with any account to use CoreLive Dashboard again.',
  ],
  [
    null,
    'Your account was deleted. Your notes and finished lines are still on this Mac. Sign in with any account to use CoreLive Dashboard again.',
  ],
])(
  'a deleted account (%s) says what is safe and offers Sign in as its only primary action',
  async (boundEmail, sentence) => {
    // Arrange / Act
    await renderWithSettings(<Harness />, {
      account: { state: 'account-deleted', boundEmail, waitingCount: 2 },
    })

    // Assert
    const words = screen.getByText(/was deleted/).closest('p')
    expect(words).toBeVisible()
    expect(words).toHaveTextContent(sentence)
    expect(primaryButtons()).toEqual(['Sign in'])
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
    expect(screen.queryByText(/waiting to send/)).toBeNull()
  },
)

// Value: protects=the same question as the first time; fails_when=the sentence about the deleted account hides it; no_claim=what Connect does.
test('after a deleted account, another one gets the question of the first time', async () => {
  // Arrange / Act
  await renderWithSettings(<Harness />, {
    account: {
      state: 'account-deleted',
      boundEmail: 'raphtalia@example.com',
      pendingConnect: { displayEmail: 'new@example.com', promptId: 'prompt' },
    },
  })

  // Assert
  expect(
    screen.getByText(/Connect this Mac to/).closest('p'),
  ).toHaveTextContent(
    'Connect this Mac to new@example.com? Your finished lines and categories will appear on CoreLive Dashboard. Your notes stay on this Mac.',
  )
  expect(primaryButtons()).toEqual(['Connect this Mac'])
  expect(screen.queryByText(/was deleted/)).toBeNull()
})

test('a long email is shortened in the middle with the full address in the title and accessible name', async () => {
  // Arrange
  const email = 'someone.with.a.very.long.name@example-company.com'

  // Act
  await renderWithSettings(<Harness />, {
    account: { ...ATTACHED, boundEmail: email },
  })

  // Assert
  expect(screen.getByTitle(email)).toBeVisible()
  expect(screen.getByText('someone.with.a.v…ple-company.com')).toBeVisible()
  expect(screen.getByText(email)).toHaveClass('sr-only')
})

test('Not now declines the pending connect and keeps state A', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />, {
    account: {
      pendingConnect: {
        displayEmail: 'raphtalia@example.com',
        promptId: '00000000-0000-4000-8000-000000000001',
      },
    },
  })
  expect(
    screen.getByText(/Connect this Mac to/).closest('p'),
  ).toHaveTextContent(
    'Connect this Mac to raphtalia@example.com? Your finished lines and categories will appear on CoreLive Dashboard. Your notes stay on this Mac.',
  )
  expect(primaryButtons()).toEqual(['Connect this Mac'])
  fake.api.account.notNow.mockImplementation(async () => {
    fake.setAccount({ pendingConnect: null })
    return { status: 'signed-out' }
  })

  // Act
  await user.click(screen.getByRole('button', { name: 'Not now' }))

  // Assert
  await waitFor(() =>
    expect(fake.api.account.notNow).toHaveBeenCalledExactlyOnceWith(
      '00000000-0000-4000-8000-000000000001',
    ),
  )
  expect(fake.api.account.connect).not.toHaveBeenCalled()
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible()
})

test('Connect this Mac sends the connect request, then shows progress and the one-time completion with Open CoreLive Dashboard', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />, {
    account: {
      pendingConnect: {
        displayEmail: 'raphtalia@example.com',
        promptId: '00000000-0000-4000-8000-000000000001',
      },
    },
  })
  fake.api.account.connect.mockImplementation(async () => {
    fake.setAccount({
      ...ATTACHED,
      pendingConnect: null,
      firstUpload: { state: 'uploading', count: 12 },
    })
    return true
  })

  // Act
  await user.click(screen.getByRole('button', { name: 'Connect this Mac' }))

  // Assert: progress
  expect(fake.api.account.connect).toHaveBeenCalledExactlyOnceWith(
    '00000000-0000-4000-8000-000000000001',
  )
  expect(
    await screen.findByText('Sending 12 finished lines to CoreLive Dashboard…'),
  ).toBeVisible()

  // Act: the first upload finishes
  fake.setAccount({ firstUpload: { state: 'done', count: 12 } })

  // Assert: completion once, then main is told it was shown
  expect(
    await screen.findByText('12 finished lines are on CoreLive Dashboard'),
  ).toBeVisible()
  expect(primaryButtons()).toEqual(['Open CoreLive Dashboard'])
  await waitFor(() =>
    expect(fake.api.account.acknowledgeFirstUpload).toHaveBeenCalled(),
  )
  const reloadsBefore = fake.api.snapshot.mock.calls.length
  fake.setAccount({ firstUpload: null })
  // Wait for the reload that carries `firstUpload: null`, so the next assertion cannot match stale DOM.
  await waitFor(() =>
    expect(fake.api.snapshot.mock.calls.length).toBeGreaterThan(reloadsBefore),
  )
  await act(async () => undefined)
  expect(
    screen.getByText('12 finished lines are on CoreLive Dashboard'),
  ).toBeVisible()
})

test('the first-upload notice lasts through section changes and disappears on the next Settings visit', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: { ...ATTACHED, firstUpload: { state: 'done', count: 7 } },
  })
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })
  fake.api.account.acknowledgeFirstUpload.mockImplementation(async () => {
    fake.setAccount({ firstUpload: null })
  })
  expect(menu).toHaveValue('General')
  expect(fake.api.account.acknowledgeFirstUpload).not.toHaveBeenCalled()

  // Act
  await user.selectOptions(menu, 'Account')

  // Assert
  expect(
    screen.getByText('7 finished lines are on CoreLive Dashboard'),
  ).toBeVisible()
  expect(fake.api.account.acknowledgeFirstUpload).toHaveBeenCalledOnce()

  // Act
  await user.selectOptions(menu, 'General')
  await user.selectOptions(menu, 'Account')

  // Assert
  expect(
    screen.getByText('7 finished lines are on CoreLive Dashboard'),
  ).toBeVisible()

  // Act
  act(() => fake.hideWindow())
  await user.selectOptions(menu, 'Account')

  // Assert
  expect(
    screen.queryByText('7 finished lines are on CoreLive Dashboard'),
  ).toBeNull()
  expect(screen.getByText('Up to date · checked 5 minutes ago')).toBeVisible()
  expect(fake.api.account.acknowledgeFirstUpload).toHaveBeenCalledOnce()
})

test('an acknowledged upload stays dismissed when Settings reopens before the cleared snapshot arrives', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: { ...ATTACHED, firstUpload: { state: 'done', count: 7 } },
  })
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })

  // Act
  await user.selectOptions(menu, 'Account')

  // Assert
  expect(
    screen.getByText('7 finished lines are on CoreLive Dashboard'),
  ).toBeVisible()
  expect(fake.api.account.acknowledgeFirstUpload).toHaveBeenCalledOnce()

  // Act
  act(() => fake.hideWindow())
  await user.selectOptions(menu, 'Account')

  // Assert
  expect(
    screen.queryByText('7 finished lines are on CoreLive Dashboard'),
  ).toBeNull()
  expect(fake.api.account.acknowledgeFirstUpload).toHaveBeenCalledOnce()
})

test('Account retries a failed upload acknowledgement on its next visit without duplicating pending requests', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: { ...ATTACHED, firstUpload: { state: 'done', count: 7 } },
  })
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })
  let failFirstAttempt!: () => void
  const acknowledge = fake.api.account.acknowledgeFirstUpload
  acknowledge.mockImplementationOnce(
    async () =>
      new Promise<never>((_, reject) => {
        failFirstAttempt = (): void => reject(new Error('IPC unavailable'))
      }),
  )

  // Act
  await user.selectOptions(menu, 'Account')
  await user.selectOptions(menu, 'General')
  await user.selectOptions(menu, 'Account')

  // Assert
  expect(acknowledge).toHaveBeenCalledOnce()

  // Act
  await act(async () => failFirstAttempt())

  // Assert
  expect(
    screen.getByText('7 finished lines are on CoreLive Dashboard'),
  ).toBeVisible()
  expect(acknowledge).toHaveBeenCalledOnce()

  // Act
  act(() => fake.hideWindow())
  await user.selectOptions(menu, 'Account')

  // Assert
  expect(
    screen.getByText('7 finished lines are on CoreLive Dashboard'),
  ).toBeVisible()
  expect(acknowledge).toHaveBeenCalledTimes(2)

  // Act
  act(() => fake.hideWindow())
  await user.selectOptions(menu, 'Account')

  // Assert
  expect(
    screen.queryByText('7 finished lines are on CoreLive Dashboard'),
  ).toBeNull()
  expect(acknowledge).toHaveBeenCalledTimes(2)
})

test('Open CoreLive Dashboard asks main to open it without supplying an address', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />, { account: ATTACHED })

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Open CoreLive Dashboard' }),
  )

  // Assert
  expect(fake.api.account.openDashboard).toHaveBeenCalledExactlyOnceWith()
})

test('Sign out asks for inline confirmation and Cancel keeps the account', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />, { account: ATTACHED })

  // Act
  await user.click(screen.getByRole('button', { name: 'Sign out' }))

  // Assert
  expect(
    screen.getByText('Sign out? Your writing stays on this Mac.'),
  ).toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: 'Cancel' }))

  // Assert
  expect(fake.api.account.signOut).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Sign out' })).toHaveFocus()
})

test('Escape closes the sign-out confirm and returns focus to Sign out', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await renderWithSettings(<Harness />, { account: ATTACHED })
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus(),
  )

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(
    screen.queryByText('Sign out? Your writing stays on this Mac.'),
  ).toBeNull()
  expect(screen.getByRole('button', { name: 'Sign out' })).toHaveFocus()
})

test('signing out shows a disabled "Signing out…" while it runs, then state C with the one-time notice and focus on Sign in', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />, { account: ATTACHED })
  let finish: () => void = () => undefined
  fake.api.account.signOut.mockImplementation(
    async () =>
      new Promise((resolve) => {
        finish = (): void => {
          fake.setAccount({ state: 'signed-out' })
          resolve({ status: 'signed-out' })
        }
      }),
  )
  await user.click(screen.getByRole('button', { name: 'Sign out' }))

  // Act
  await user.click(
    within(screen.getByRole('group', { name: 'Confirm sign out' })).getByRole(
      'button',
      { name: 'Sign out' },
    ),
  )

  // Assert: running
  expect(screen.getByRole('button', { name: 'Signing out…' })).toBeDisabled()

  // Act
  finish()

  // Assert: done
  expect(
    await screen.findByText('Signed out. Your writing is still here.'),
  ).toBeVisible()
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveFocus(),
  )
  expect(
    screen.getByText(/You are signed out of/).closest('p'),
  ).toHaveTextContent('You are signed out of raphtalia@example.com.')
})

test('returning to Account focuses Sign in when sign-out completed in another section', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: ATTACHED,
  })
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })
  await user.selectOptions(menu, 'Account')
  let finishSignOut!: () => void
  fake.api.account.signOut.mockImplementation(
    async () =>
      new Promise((resolve) => {
        finishSignOut = (): void => resolve({ status: 'signed-out' })
      }),
  )
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  await user.click(
    within(screen.getByRole('group', { name: 'Confirm sign out' })).getByRole(
      'button',
      { name: 'Sign out' },
    ),
  )

  // Act
  await user.selectOptions(menu, 'General')
  await act(async () => {
    fake.setAccount({ state: 'signed-out' })
    finishSignOut()
  })

  // Assert
  expect(menu).toHaveFocus()

  // Act
  await user.selectOptions(menu, 'Account')

  // Assert
  expect(screen.getByRole('button', { name: 'Sign in' })).toHaveFocus()
})

test('returning to Account focuses its heading when the sign-in window closed in another section', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    account: { signIn: 'in-progress' },
  })
  const menu = screen.getByRole('combobox', {
    name: 'Current settings section',
  })
  await user.selectOptions(menu, 'Account')
  await user.selectOptions(menu, 'General')

  // Act
  await act(async () => fake.setAccount({ signIn: 'idle' }))

  // Assert
  expect(menu).toHaveFocus()

  // Act
  await user.selectOptions(menu, 'Account')

  // Assert
  expect(screen.getByRole('heading', { name: 'Account' })).toHaveFocus()
})

test('a residual sign-in cookie shows the cleanup note instead of plain success, and Clear again completes it', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />, { account: ATTACHED })
  fake.api.account.signOut.mockImplementation(async () => {
    fake.setAccount({ state: 'signed-out' })
    return {
      status: 'signed-out-residual',
      code: 'SIGNOUT_RESIDUAL_COOKIE',
      cookieNames: ['__client'],
      domains: ['clerk.corelive.app'],
    }
  })
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  await user.click(
    within(screen.getByRole('group', { name: 'Confirm sign out' })).getByRole(
      'button',
      { name: 'Sign out' },
    ),
  )

  // Assert: residual copy, never the plain success line
  expect(
    await screen.findByText(
      'Signed out. Some sign-in data could not be cleared from this Mac.',
    ),
  ).toBeVisible()
  expect(
    screen.queryByText('Signed out. Your writing is still here.'),
  ).toBeNull()

  // Act
  await user.click(screen.getByRole('button', { name: 'Clear again' }))

  // Assert
  expect(fake.api.account.clearAgain).toHaveBeenCalledOnce()
  expect(
    await screen.findByText('Signed out. Your writing is still here.'),
  ).toBeVisible()
})

test('a failed disk flush keeps the account signed in and says the writing was not saved', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />, { account: ATTACHED })
  fake.api.account.signOut.mockResolvedValue({
    status: 'flush-failed',
    code: 'SIGNOUT_FLUSH_FAILED',
  })
  await user.click(screen.getByRole('button', { name: 'Sign out' }))

  // Act
  await user.click(
    within(screen.getByRole('group', { name: 'Confirm sign out' })).getByRole(
      'button',
      { name: 'Sign out' },
    ),
  )

  // Assert
  expect(
    await screen.findByText(
      'You are still signed in, because LiveEditor could not save your writing. Try again, or copy it in LiveEditor first.',
    ),
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Open CoreLive Dashboard' }),
  ).toBeVisible()
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible()
})

test('sign-in while offline shows the offline note and never claims the login window opened', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />)
  fake.api.account.signIn.mockResolvedValue({ status: 'offline' })

  // Act
  await user.click(screen.getByRole('button', { name: 'Sign in' }))

  // Assert
  expect(
    await screen.findByText(
      'Sign-in needs an internet connection. Your writing is saved on this Mac.',
    ),
  ).toBeVisible()
  expect(
    screen.queryByText('Finishing sign-in in the other window…'),
  ).toBeNull()
})

// Regression: /ship pre-landing review 2026-11-03 — a rejected account IPC call left the section stuck busy.
test('a sign-in request that fails in main re-enables Sign in instead of staying busy', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />)
  fake.api.account.signIn.mockRejectedValue(new Error('main unavailable'))

  // Act
  await user.click(screen.getByRole('button', { name: 'Sign in' }))

  // Assert
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled(),
  )
})

// Regression: /ship fix-check 2026-11-03 — a sign-in that re-attached the Mac after a residual
// sign-out left the cleanup note and Clear again above the attached account.
test('a sign-in that re-attaches the Mac after a residual sign-out removes the cleanup note and Clear again', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />, { account: ATTACHED })
  fake.api.account.signOut.mockImplementation(async () => {
    fake.setAccount({ state: 'signed-out' })
    return {
      status: 'signed-out-residual',
      code: 'SIGNOUT_RESIDUAL_COOKIE',
      cookieNames: ['__client'],
      domains: ['clerk.corelive.app'],
    }
  })
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  await user.click(
    within(screen.getByRole('group', { name: 'Confirm sign out' })).getByRole(
      'button',
      { name: 'Sign out' },
    ),
  )
  await screen.findByRole('button', { name: 'Clear again' })

  // Act
  fake.setAccount(ATTACHED)

  // Assert
  await waitFor(() =>
    expect(screen.getByText('raphtalia@example.com')).toBeVisible(),
  )
  expect(
    screen.queryByText(
      'Signed out. Some sign-in data could not be cleared from this Mac.',
    ),
  ).toBeNull()
  expect(screen.queryByRole('button', { name: 'Clear again' })).toBeNull()
})

// Regression: /ship exception review (Claude adversarial) 2026-11-03 — hiding the cleanup note while
// attached kept it pending, so it came back when the session later ended.
test('a cleanup note retired by a re-attach does not come back when the session later ends', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />, { account: ATTACHED })
  fake.api.account.signOut.mockImplementation(async () => {
    fake.setAccount({ state: 'signed-out' })
    return {
      status: 'signed-out-residual',
      code: 'SIGNOUT_RESIDUAL_COOKIE',
      cookieNames: ['__client'],
      domains: ['clerk.corelive.app'],
    }
  })
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  await user.click(
    within(screen.getByRole('group', { name: 'Confirm sign out' })).getByRole(
      'button',
      { name: 'Sign out' },
    ),
  )
  await screen.findByRole('button', { name: 'Clear again' })
  fake.setAccount(ATTACHED)
  await waitFor(() =>
    expect(screen.getByText('raphtalia@example.com')).toBeVisible(),
  )

  // Act
  fake.setAccount({ state: 'signed-out' })

  // Assert
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible(),
  )
  expect(screen.queryByRole('button', { name: 'Clear again' })).toBeNull()
  expect(
    screen.queryByText(
      'Signed out. Some sign-in data could not be cleared from this Mac.',
    ),
  ).toBeNull()
})

// Regression: /ship fix-check 2026-11-03 — Clear again that found the Mac re-attached reported
// "Signed out" above the attached account.
test('Clear again that finds the Mac signed in again never says it signed out', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />, { account: ATTACHED })
  fake.api.account.signOut.mockImplementation(async () => {
    fake.setAccount({ state: 'signed-out' })
    return {
      status: 'signed-out-residual',
      code: 'SIGNOUT_RESIDUAL_COOKIE',
      cookieNames: ['__client'],
      domains: ['clerk.corelive.app'],
    }
  })
  fake.api.account.clearAgain.mockImplementation(async () => {
    fake.setAccount(ATTACHED)
    return { status: 'signed-out' }
  })
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  await user.click(
    within(screen.getByRole('group', { name: 'Confirm sign out' })).getByRole(
      'button',
      { name: 'Sign out' },
    ),
  )

  // Act
  await user.click(await screen.findByRole('button', { name: 'Clear again' }))

  // Assert
  await waitFor(() =>
    expect(screen.getByText('raphtalia@example.com')).toBeVisible(),
  )
  expect(
    screen.queryByText('Signed out. Your writing is still here.'),
  ).toBeNull()
})

// Regression: /ship pre-landing review 2026-11-03 (pass 2) — a failed Clear again dropped its own retry.
test('a Clear again request that fails in main keeps the cleanup note and the Clear again retry', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />, { account: ATTACHED })
  fake.api.account.signOut.mockImplementation(async () => {
    fake.setAccount({ state: 'signed-out' })
    return {
      status: 'signed-out-residual',
      code: 'SIGNOUT_RESIDUAL_COOKIE',
      cookieNames: ['__client'],
      domains: ['clerk.corelive.app'],
    }
  })
  fake.api.account.clearAgain.mockRejectedValue(new Error('main unavailable'))
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  await user.click(
    within(screen.getByRole('group', { name: 'Confirm sign out' })).getByRole(
      'button',
      { name: 'Sign out' },
    ),
  )
  const clearAgain = await screen.findByRole('button', { name: 'Clear again' })

  // Act
  await user.click(clearAgain)

  // Assert
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Clear again' })).toBeEnabled(),
  )
})

test('while the login window is open Account shows Finishing sign-in with Cancel, and Cancel asks main to close it', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(<Harness />, {
    account: { signIn: 'in-progress' },
  })
  expect(
    screen.getByText('Finishing sign-in in the other window…'),
  ).toBeVisible()
  fake.api.account.cancelSignIn.mockImplementation(async () => {
    fake.setAccount({ signIn: 'idle' })
  })

  // Act
  await user.click(screen.getByRole('button', { name: 'Cancel' }))

  // Assert: previous state returns, focus lands on the Account heading
  expect(fake.api.account.cancelSignIn).toHaveBeenCalledOnce()
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible()
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Account' })).toHaveFocus(),
  )
})

// Value: protects=somebody who searches in Settings while a sign-in of an AI agent ends; fails_when=the heading takes the
// caret, and the next letters go nowhere; no_claim=the search itself.
test('a sign-in that ends leaves the caret to somebody who types in a field of Settings', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const { fake } = await renderWithSettings(
    <>
      <input aria-label="Search" />
      <Harness />
    </>,
    { account: { signIn: 'in-progress' } },
  )
  const search = screen.getByRole('textbox', { name: 'Search' })
  await user.type(search, 'dock')

  // Act
  act(() => fake.setAccount({ signIn: 'idle' }))
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible()
  await user.keyboard(' icon')

  // Assert
  expect(search).toHaveValue('dock icon')
})

test('closing the login window without signing in returns Account to its previous state', async () => {
  // Arrange
  const { fake } = await renderWithSettings(<Harness />, {
    account: {
      state: 'signed-out',
      boundEmail: 'raphtalia@example.com',
      signIn: 'in-progress',
    },
  })

  // Act
  fake.setAccount({ signIn: 'idle' })

  // Assert
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible()
  expect(
    screen.queryByText('Finishing sign-in in the other window…'),
  ).toBeNull()
})

test('an unreachable sign-in page says so and offers Try again as the only primary action', async () => {
  // Arrange / Act
  await renderWithSettings(<Harness />, { account: { signIn: 'unreachable' } })

  // Assert
  expect(
    screen.getByText(
      'Could not reach the sign-in page. Your writing is saved on this Mac.',
    ),
  ).toBeVisible()
  expect(primaryButtons()).toEqual(['Try again'])
})

test('Sync details link opens the page callback even when nothing needs a look', async () => {
  // Arrange
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const onOpen = vi.fn()
  await renderWithSettings(<Harness onOpen={onOpen} />, {
    account: { state: 'attached' },
  })

  // Act
  await user.click(screen.getByRole('button', { name: 'Sync details' }))

  // Assert
  expect(onOpen).toHaveBeenCalledOnce()
})

// Value: protects=somebody without an account from a page about sync; fails_when=the link stands there before the first sign-in, or is gone after a sign-out; no_claim=what the page shows.
test.each([
  ['never-attached', false],
  ['signed-out', true],
  ['account-deleted', true],
] as const)(
  'with the account "%s", Sync details is there: %s',
  async (state, isThere) => {
    // Arrange / Act
    await renderWithSettings(<Harness onOpen={vi.fn()} />, {
      account: { state },
    })

    // Assert
    expect(
      screen.queryAllByRole('button', { name: 'Sync details' }),
    ).toHaveLength(isThere ? 1 : 0)
  },
)
