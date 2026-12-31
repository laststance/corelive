import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { AuthPage } from './AuthPage'

const received = vi.hoisted(() => ({ signUp: {} }))
vi.mock('@clerk/nextjs', () => ({
  // Clerk's form has these names and this class on its link to the other form.
  SignIn: () => (
    <form>
      <input aria-label="Email address or username" name="identifier" />
      <button type="button" className="cl-footerActionLink">
        Create account
      </button>
    </form>
  ),
  SignUp: (props: Record<string, unknown>) => {
    received.signUp = props
    return <p>Sign-up form</p>
  },
  ClerkFailed: () => null,
  useUser: () => ({ user: null, isLoaded: true }),
}))
vi.mock('@/components/auth/ElectronLoginForm', () => ({
  ElectronLoginForm: () => null,
  useIsElectron: () => false,
}))

beforeEach(() => {
  received.signUp = {}
})
afterEach(() => vi.restoreAllMocks())

/** Types a name on the sign-in page and leaves it.
 * @example leaveSignIn('hana@example.com', { byLink: true }) */
function leaveSignIn(name: string, { byLink }: { byLink: boolean }): void {
  const page = render(<AuthPage flow="sign-in" />)
  fireEvent.input(
    screen.getByRole('textbox', { name: 'Email address or username' }),
    { target: { value: name } },
  )
  if (byLink)
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
  page.unmount()
}

// Value: protects=an address typed once is not typed twice; fails_when=sign-up starts empty after its link; no_claim=what Clerk does with the value.
test.each([
  ['hana@example.com', { emailAddress: 'hana@example.com' }],
  ['hana_k', { username: 'hana_k' }],
])('"%s" goes along to the sign-up form', (name, initialValues) => {
  // Arrange
  leaveSignIn(name, { byLink: true })

  // Act
  render(<AuthPage flow="sign-up" />)

  // Assert
  expect(received.signUp).toMatchObject({ initialValues })
})

// Value: protects=the next person at a shared computer never sees the address of the last one; fails_when=a name outlives the change from one form to the other; no_claim=what the browser itself fills in.
test('a name is gone after the sign-up form took it, and never kept without the link', () => {
  // Arrange
  leaveSignIn('hana@example.com', { byLink: true })
  render(<AuthPage flow="sign-up" />).unmount()
  received.signUp = {}

  // Act
  const second = render(<AuthPage flow="sign-up" />)

  // Assert
  expect(received.signUp).not.toHaveProperty('initialValues')

  // Act
  second.unmount()
  leaveSignIn('mika@example.com', { byLink: false })
  render(<AuthPage flow="sign-up" />)

  // Assert
  expect(received.signUp).not.toHaveProperty('initialValues')
})

test('a name that is deleted after the link was opened elsewhere is not handed over', () => {
  // Arrange: the link opened another tab, so this form stays.
  const page = render(<AuthPage flow="sign-in" />)
  const field = screen.getByRole('textbox', {
    name: 'Email address or username',
  })
  fireEvent.input(field, { target: { value: 'hana@example.com' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }))

  // Act
  fireEvent.input(field, { target: { value: '' } })
  page.unmount()
  render(<AuthPage flow="sign-up" />)

  // Assert
  expect(received.signUp).not.toHaveProperty('initialValues')
})
