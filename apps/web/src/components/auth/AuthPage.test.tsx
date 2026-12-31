import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { FormTrouble } from '@/hooks/useFormCare'

import { AuthPage } from './AuthPage'

const clerk = vi.hoisted(() => ({ isLoaded: true }))
const received = vi.hoisted(() => ({
  signUp: {},
  names: { username: '', emailAddress: '' },
  /** Reports to the page what the watched form does. */
  report: (_: FormTrouble | null, __?: Element): void => undefined,
}))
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
    return (
      <form>
        <input name="username" defaultValue={received.names.username} />
        <input name="emailAddress" defaultValue={received.names.emailAddress} />
        <button type="button" className="cl-footerActionLink">
          Sign in
        </button>
      </form>
    )
  },
  ClerkFailed: () => null,
  useUser: () => ({ user: null, isLoaded: clerk.isLoaded }),
}))
vi.mock('@/components/auth/ElectronLoginForm', () => ({
  ElectronLoginForm: () => null,
  useIsElectron: () => false,
}))

vi.mock('@/hooks/useFormCare', () => ({
  useFormCare: (report: (trouble: FormTrouble | null) => void) => {
    received.report = report
    return { current: null }
  },
}))

beforeEach(() => {
  received.signUp = {}
  received.names = { username: '', emailAddress: '' }
  clerk.isLoaded = true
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

// Value: protects=the form stays when the message about a lost connection goes away; fails_when=the promise that new browsers return from scrolling ends as an effect's clean-up, and the whole page fails; no_claim=when the message comes (useFormCare.test.tsx).
test('the message about a lost connection comes and goes, and the form stays', () => {
  // Arrange
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(
    // New versions of Chrome answer with a promise.
    async () => Promise.resolve(),
  )
  render(<AuthPage flow="sign-in" />)

  // Act
  act(() => received.report('google'))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'There was no answer. Check your connection, then press “Continue with Google” again.',
  )

  // Act
  act(() => received.report(null))

  // Assert
  expect(screen.queryByRole('alert')).toBeNull()
  expect(
    screen.getByRole('textbox', { name: 'Email address or username' }),
  ).toBeVisible()
})

test('the message stands at the place that the pressed button gives it', () => {
  // Arrange
  render(<AuthPage flow="sign-in" />)
  const place = document.createElement('div')
  screen.getByRole('button', { name: 'Create account' }).after(place)

  // Act
  act(() => received.report('form', place))

  // Assert
  expect(place).toHaveTextContent(
    'There was no answer. Check your connection, then press Continue again.',
  )
})

test('the names are still there after a look at the other form', () => {
  // Arrange
  received.names = { username: 'hana_k', emailAddress: 'hana@example.com' }
  const signUp = render(<AuthPage flow="sign-up" />)
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  signUp.unmount()
  render(<AuthPage flow="sign-in" />).unmount()

  // Act
  render(<AuthPage flow="sign-up" />)

  // Assert
  expect(received.signUp).toMatchObject({
    initialValues: { username: 'hana_k', emailAddress: 'hana@example.com' },
  })
})

// Value: protects=a name is not shown to the next person at a shared computer; fails_when=somebody typed into the other form, and the first form still has the earlier names; no_claim=a person who never types.
test('typing into the other form ends the way back', () => {
  // Arrange
  received.names = { username: 'hana_k', emailAddress: 'hana@example.com' }
  const signUp = render(<AuthPage flow="sign-up" />)
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  signUp.unmount()
  leaveSignIn('ben@example.com', { byLink: false })

  // Act
  render(<AuthPage flow="sign-up" />)

  // Assert
  expect(received.signUp).not.toHaveProperty('initialValues')
})

test('a form that is locked by a slow answer offers a way out', () => {
  // Arrange
  render(<AuthPage flow="sign-in" />)

  // Act
  act(() => received.report('slow'))

  // Assert
  expect(screen.getByRole('status')).toHaveTextContent(
    'This takes longer than usual.',
  )

  // Act
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  fireEvent.click(screen.getByRole('button', { name: 'Reload the page' }))

  // Assert
  expect(reload).toHaveBeenCalledTimes(1)
})

// Value: protects=a name never waits for the next person at a shared computer; fails_when=an old entry fills the form, or stays in the browser; no_claim=a password, which is never kept.
test.each([
  ['a moment ago', 1_000, { initialValues: { username: 'hana_k' } }],
  ['an hour ago', -3_600_000, {}],
])(
  'a name that was kept %s is used once at most',
  async (_, left, expected) => {
    // Arrange
    window.sessionStorage.setItem(
      'corelive.typed-names',
      JSON.stringify({
        names: { username: 'hana_k' },
        until: Date.now() + left,
      }),
    )
    clerk.isLoaded = false

    // Act: the page is there first, and Clerk's form comes later.
    const page = render(<AuthPage flow="sign-up" />)
    clerk.isLoaded = true
    page.rerender(<AuthPage flow="sign-up" />)

    // Assert
    expect(window.sessionStorage.getItem('corelive.typed-names')).toBeNull()
    expect(received.signUp).toMatchObject(expected)
    if (left < 0) expect(received.signUp).not.toHaveProperty('initialValues')
  },
)
