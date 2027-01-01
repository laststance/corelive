import { act, fireEvent, render, screen } from '@testing-library/react'
import { lazy, Suspense } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { FormTrouble } from '@/hooks/useFormCare'

import { AuthPage } from './AuthPage'

const clerk = vi.hoisted(() => ({
  isLoaded: true,
  user: null as object | null,
}))
const address = vi.hoisted(() => ({ pathname: '/login' }))
/** Reports to the page what the watched form of Clerk does. */
const received = vi.hoisted(() => ({
  report: (_: FormTrouble | null, __?: Element): void => undefined,
  google: vi.fn(async () => Promise.resolve()),
  push: vi.fn(),
  signIn: {
    status: 'complete',
    firstFactorVerification: { error: null },
    password: vi.fn(),
    finalize: vi.fn(),
  },
}))
vi.mock('next/navigation', () => ({
  usePathname: () => address.pathname,
  useRouter: () => ({ push: received.push }),
}))
vi.mock('@clerk/nextjs', () => ({
  // Clerk's form, which stands on the steps that ours does not know.
  SignIn: () => (
    <form>
      <input aria-label="Code of a second factor" name="code" />
      <button type="button">Use another method</button>
    </form>
  ),
  SignUp: () => null,
  ClerkFailed: () => null,
  useClerk: () => ({ loaded: true, handleRedirectCallback: received.google }),
  useSignIn: () => ({ signIn: received.signIn }),
  useSignUp: () => ({
    signUp: {
      missingFields: [],
      verifications: { externalAccount: { error: null } },
    },
  }),
  useUser: () => ({ user: clerk.user, isLoaded: clerk.isLoaded }),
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
  address.pathname = '/login'
  clerk.isLoaded = true
  clerk.user = null
  received.push.mockReset()
})
afterEach(() => vi.restoreAllMocks())

/** Opens one of the two pages.
 * @example const page = open('sign-up') */
function open(flow: 'sign-in' | 'sign-up'): ReturnType<typeof render> {
  address.pathname = flow === 'sign-in' ? '/login' : '/sign-up'
  return render(<AuthPage flow={flow} />)
}

/** Opens a step that only Clerk's form knows, such as a second factor. */
function openClerkStep(): void {
  address.pathname = '/login/factor-two'
  render(<AuthPage flow="sign-in" />)
}

/** Types a name on the sign-in page and leaves it.
 * @example leaveSignIn('hana@example.com', { byLink: true }) */
function leaveSignIn(name: string, { byLink }: { byLink: boolean }): void {
  const page = open('sign-in')
  fireEvent.input(
    screen.getByRole('textbox', { name: 'Email address or username' }),
    { target: { value: name } },
  )
  if (byLink)
    fireEvent.click(screen.getByRole('link', { name: 'Create account' }))
  page.unmount()
}

/** Types both names on the sign-up page, and leaves it by its link. */
function leaveSignUp(): void {
  const page = open('sign-up')
  fireEvent.change(screen.getByLabelText('Email address'), {
    target: { value: 'hana@example.com' },
  })
  fireEvent.change(screen.getByLabelText('Username'), {
    target: { value: 'hana_k' },
  })
  fireEvent.click(screen.getByRole('link', { name: 'Sign in' }))
  page.unmount()
}

// Value: protects=Help answers what the page is about; fails_when=somebody who makes an account gets the article about signing in; no_claim=what the article says.
test.each([
  ['sign-in', '/help/sign-in'],
  ['sign-up', '/help/account'],
] as const)('Help on the %s page leads to its article', (flow, article) => {
  // Act
  open(flow)

  // Assert
  expect(screen.getByRole('link', { name: /^Help/ })).toHaveAttribute(
    'href',
    article,
  )
})

// Value: protects=an address typed once is not typed twice; fails_when=sign-up starts empty after its link; no_claim=what Clerk does with the value.
test.each([
  ['hana@example.com', 'Email address'],
  ['hana_k', 'Username'],
])('"%s" goes along to the sign-up form', (name, label) => {
  // Arrange
  leaveSignIn(name, { byLink: true })

  // Act
  open('sign-up')

  // Assert
  expect(screen.getByLabelText(label)).toHaveValue(name)
})

// Value: protects=an address typed once is not typed twice, also on the first change between the forms; fails_when=React throws the first drawing of the other form away, because a part of the page is still on its way, and the name is gone with it; no_claim=how long the page takes.
test('a name survives a first drawing of the sign-up form that is thrown away', async () => {
  // Arrange
  leaveSignIn('hana@example.com', { byLink: true })
  const arrival = Promise.withResolvers<{ default: () => null }>()
  const Late = lazy(async () => arrival.promise)
  address.pathname = '/sign-up'
  render(
    <Suspense fallback="Loading">
      <AuthPage flow="sign-up" />
      <Late />
    </Suspense>,
  )
  expect(screen.getByText('Loading')).toBeVisible()

  // Act
  await act(async () => {
    arrival.resolve({ default: () => null })
    await arrival.promise
  })

  // Assert
  expect(screen.getByLabelText('Email address')).toHaveValue('hana@example.com')
})

// Value: protects=the next person at a shared computer never sees the address of the last one; fails_when=a name outlives the change from one form to the other; no_claim=what the browser itself fills in.
test('a name is gone after the sign-up form took it, and never kept without the link', () => {
  // Arrange
  leaveSignIn('hana@example.com', { byLink: true })
  open('sign-up').unmount()

  // Act
  const second = open('sign-up')

  // Assert
  expect(screen.getByLabelText('Email address')).toHaveValue('')

  // Act
  second.unmount()
  leaveSignIn('mika@example.com', { byLink: false })
  open('sign-up')

  // Assert
  expect(screen.getByLabelText('Email address')).toHaveValue('')
})

test('a name that is deleted after the link was opened elsewhere is not handed over', () => {
  // Arrange: the link opened another tab, so this form stays.
  const page = open('sign-in')
  const field = screen.getByRole('textbox', {
    name: 'Email address or username',
  })
  fireEvent.input(field, { target: { value: 'hana@example.com' } })
  fireEvent.click(screen.getByRole('link', { name: 'Create account' }))

  // Act
  fireEvent.input(field, { target: { value: '' } })
  page.unmount()
  open('sign-up')

  // Assert
  expect(screen.getByLabelText('Email address')).toHaveValue('')
})

// Value: protects=the form stays when the message about a lost connection goes away; fails_when=the promise that new browsers return from scrolling ends as an effect's clean-up, and the whole page fails; no_claim=when the message comes (useFormCare.test.tsx).
test('the message about a lost connection comes and goes, and the form stays', () => {
  // Arrange
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(
    // New versions of Chrome answer with a promise.
    async () => Promise.resolve(),
  )
  openClerkStep()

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
    screen.getByRole('textbox', { name: 'Code of a second factor' }),
  ).toBeVisible()
})

test('the message stands at the place that the pressed button gives it', () => {
  // Arrange
  openClerkStep()
  const place = document.createElement('div')
  screen.getByRole('button', { name: 'Use another method' }).after(place)

  // Act
  act(() => received.report('form', place))

  // Assert
  expect(place).toHaveTextContent(
    'There was no answer. Check your connection, then press Continue again.',
  )
})

test('the names are still there after a look at the other form', () => {
  // Arrange
  leaveSignUp()
  open('sign-in').unmount()

  // Act
  open('sign-up')

  // Assert
  expect(screen.getByLabelText('Username')).toHaveValue('hana_k')
  expect(screen.getByLabelText('Email address')).toHaveValue('hana@example.com')
})

// Value: protects=a name is not shown to the next person at a shared computer; fails_when=somebody typed into the other form, and the first form still has the earlier names; no_claim=a person who never types.
test('typing into the other form ends the way back', () => {
  // Arrange
  leaveSignUp()
  leaveSignIn('ben@example.com', { byLink: false })

  // Act
  open('sign-up')

  // Assert
  expect(screen.getByLabelText('Username')).toHaveValue('')
  expect(screen.getByLabelText('Email address')).toHaveValue('')
})

test('a form that is locked by a slow answer offers a way out', () => {
  // Arrange
  openClerkStep()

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
  ['a moment ago', 1_000, 'hana_k'],
  ['an hour ago', -3_600_000, ''],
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

    // Act: the page is there first, and Clerk comes later.
    const page = open('sign-up')
    clerk.isLoaded = true
    page.rerender(<AuthPage flow="sign-up" />)

    // Assert
    expect(window.sessionStorage.getItem('corelive.typed-names')).toBeNull()
    expect(screen.getByLabelText('Username')).toHaveValue(expected)
  },
)

// Value: protects=somebody who comes back from Google gets to the page they wanted; fails_when=Clerk hears of another page first, and goes there; no_claim=what Google answers.
test('the way back from Google names the page that was asked for from the first moment', () => {
  // Arrange
  address.pathname = '/login/sso-callback'
  window.history.replaceState(
    null,
    '',
    '/login/sso-callback?redirect_url=%2Fexp',
  )

  // Act
  render(<AuthPage flow="sign-in" />)

  // Assert
  expect(screen.getByRole('heading', { name: 'Signing you in…' })).toBeVisible()
  for (const [props] of received.google.mock.calls as unknown as [object][])
    expect(props).toMatchObject({
      signInForceRedirectUrl: '/exp',
      signInUrl: '/login?redirect_url=%2Fexp',
      continueSignUpUrl: '/sign-up/continue?redirect_url=%2Fexp',
    })
  expect(received.google).toHaveBeenCalled()
  window.history.replaceState(null, '', '/login')
})

// Value: protects=there is one sign-in form; fails_when=Clerk's form goes back to the beginning and stays there beside ours; no_claim=which steps Clerk leaves.
test('our form takes over when Clerk goes back to the beginning', async () => {
  // Arrange
  openClerkStep()
  expect(screen.queryByLabelText('Password')).toBeNull()

  // Act: Clerk changes the address, and then draws its first step.
  window.history.replaceState(null, '', '/login')
  screen
    .getByRole('button', { name: 'Use another method' })
    .after(document.createElement('div'))

  // Assert
  expect(await screen.findByLabelText('Password')).toBeVisible()
})

// Value: protects=a sign-in ends on the page that was asked for, once; fails_when=the form and the news about the session both lead on, and one way stops the other (Safari then loads this page again); no_claim=the next page.
test('after the form the page changes once, without a new document', async () => {
  // Arrange: Clerk sets the session, and everything that asks for the user hears of it.
  window.history.replaceState(null, '', '/login?redirect_url=%2Fexp')
  const replace = vi
    .spyOn(window.location, 'replace')
    .mockImplementation(() => undefined)
  const page = open('sign-in')
  received.signIn.password.mockImplementation(async () => {
    // Every real answer puts a new object into the one of Clerk.
    received.signIn.firstFactorVerification = { error: null }
    return Promise.resolve({ error: null })
  })
  received.signIn.finalize.mockImplementation(
    async ({ navigate }: { navigate: (going: object) => void }) => {
      navigate({ session: {}, decorateUrl: (url: string) => url })
      clerk.user = {}
      page.rerender(<AuthPage flow="sign-in" />)
      return Promise.resolve({ error: null })
    },
  )
  fireEvent.input(screen.getByLabelText('Email address or username'), {
    target: { value: 'hana@example.com' },
  })
  fireEvent.input(screen.getByLabelText('Password'), {
    target: { value: 'my secret words' },
  })

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'You are signed in' }),
  ).toBeVisible()
  expect(received.push).toHaveBeenCalledExactlyOnceWith('/exp')
  expect(replace).not.toHaveBeenCalled()
  // The form is gone by now, and opens no step of its own over the next page.
  await act(async () => Promise.resolve())
  expect(window.location.hash).toBe('')
  window.history.replaceState(null, '', '/login')
})

// Value: protects=the Mac app gets its sign-in also after a step that only Clerk's form knows; fails_when=that form reads the next page before the address has changed, and ends at the start page; no_claim=the step itself.
test('a step that only the form of Clerk knows is a new page with the destination in its address', async () => {
  // Arrange
  window.history.replaceState(
    null,
    '',
    '/login?redirect_url=%2Foauth%2Fcallback%3Fstate%3Dabc',
  )
  const assign = vi
    .spyOn(window.location, 'assign')
    .mockImplementation(() => undefined)
  received.signIn.status = 'needs_second_factor'
  received.signIn.password.mockImplementation(async () => {
    received.signIn.firstFactorVerification = { error: null }
    return Promise.resolve({ error: null })
  })
  open('sign-in')
  fireEvent.input(screen.getByLabelText('Email address or username'), {
    target: { value: 'hana@example.com' },
  })
  fireEvent.input(screen.getByLabelText('Password'), {
    target: { value: 'my secret words' },
  })

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

  // Assert
  await vi.waitFor(() =>
    expect(assign).toHaveBeenCalledExactlyOnceWith(
      '/login/factor-two?redirect_url=%2Foauth%2Fcallback%3Fstate%3Dabc',
    ),
  )
  received.signIn.status = 'complete'
  window.history.replaceState(null, '', '/login')
})

test('an account with a task stays at the task, and is not sent on', () => {
  // Arrange
  address.pathname = '/login/tasks/reset-password'
  const replace = vi
    .spyOn(window.location, 'replace')
    .mockImplementation(() => undefined)
  clerk.user = {}

  // Act
  render(<AuthPage flow="sign-in" />)

  // Assert
  expect(screen.getByLabelText('Code of a second factor')).toBeVisible()
  expect(replace).not.toHaveBeenCalled()
  address.pathname = '/login'
})

// Value: protects=the Mac never gets an account that nobody chose; fails_when=`/login` hands over the account that this browser has already; no_claim=the question itself.
test('somebody who is signed in already is asked before the Mac gets the account', () => {
  // Arrange
  window.history.replaceState(
    null,
    '',
    '/login?redirect_url=%2Foauth%2Fcallback%3Fstate%3Dabc',
  )
  const replace = vi
    .spyOn(window.location, 'replace')
    .mockImplementation(() => undefined)
  clerk.user = {}

  // Act
  open('sign-in')

  // Assert
  expect(replace).toHaveBeenCalledExactlyOnceWith(
    '/oauth/start?provider=google&state=abc',
  )
  window.history.replaceState(null, '', '/login')
})

test('somebody who was signed in before gets a new document', () => {
  // Arrange
  window.history.replaceState(null, '', '/login?redirect_url=%2Fexp')
  const replace = vi
    .spyOn(window.location, 'replace')
    .mockImplementation(() => undefined)
  clerk.user = {}

  // Act
  open('sign-in')

  // Assert
  expect(replace).toHaveBeenCalledExactlyOnceWith('/exp')
  expect(received.push).not.toHaveBeenCalled()
  window.history.replaceState(null, '', '/login')
})
