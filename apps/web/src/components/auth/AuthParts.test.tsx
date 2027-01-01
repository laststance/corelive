import { render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { AuthStep } from './AuthParts'

vi.mock('@clerk/nextjs', () => ({}))

afterEach(() => vi.restoreAllMocks())

// Value: protects=the keyboard is where somebody has to type; fails_when=the hidden name of the account takes it, because it is empty, or because a password manager has filled the password already; no_claim=the keyboard on a phone.
test.each([
  ['', ''],
  ['hana@example.com', 'filled by a password manager'],
])(
  'a step puts the keyboard into a field that somebody can see: account "%s", password "%s"',
  (account, password) => {
    // Arrange
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
    } as MediaQueryList)

    // Act
    render(
      <AuthStep title="Set a new password" help="new-password">
        <input name="username" defaultValue={account} hidden />
        <input aria-label="New password" defaultValue={password} />
      </AuthStep>,
    )

    // Assert
    expect(screen.getByLabelText('New password')).toHaveFocus()
  },
)
