import { ClerkAPIResponseError, ClerkRuntimeError } from '@clerk/nextjs/errors'
import {
  act,
  fireEvent,
  render,
  screen,
  within,
  type RenderResult,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { SignInForm } from './SignInForm'

/** Plays the object of Clerk that holds one sign-in. Each test says what the next call answers. */
const signIn = vi.hoisted(() => ({
  id: 0,
  identifier: null as string | null,
  status: 'needs_identifier',
  firstFactorVerification: {
    error: null as { code: string } | null,
    strategy: null as string | null,
    status: null as string | null,
  },
  supportedFirstFactors: [
    { strategy: 'email_code', safeIdentifier: 'h*******@e******.com' },
  ],
  supportedSecondFactors: [
    { strategy: 'email_code', safeIdentifier: 'h*******@e******.com' },
  ],
  create: vi.fn(),
  password: vi.fn(),
  /** Starts Google with a new sign-in. */
  authenticateWithRedirect: vi.fn(),
  /** Starts Google too, but sends nothing when another sign-in is open. */
  sso: vi.fn(),
  finalize: vi.fn(),
  emailCode: { sendCode: vi.fn(), verifyCode: vi.fn() },
  mfa: { sendEmailCode: vi.fn(), verifyEmailCode: vi.fn() },
  resetPasswordEmailCode: {
    sendCode: vi.fn(),
    verifyCode: vi.fn(),
    submitPassword: vi.fn(),
  },
}))
/** Whether the script of Clerk is there, and the object that it has put in the place of `signIn` since then. */
const service = vi.hoisted(() => ({
  isLoaded: true,
  next: null as object | null,
}))
vi.mock('@clerk/nextjs', () => ({
  useSignIn: () => ({ signIn: service.next ?? signIn }),
  useUser: () => ({ isLoaded: service.isLoaded, user: null }),
  useClerk: () => ({ loaded: service.isLoaded, client: { signIn } }),
  ClerkFailed: () => null,
}))
vi.mock('@/lib/logger', () => ({ log: { error: vi.fn(), warn: vi.fn() } }))

const WORKED = { error: null }
/** Plays an answer that says nothing new: it only puts a new object into the one of Clerk, as each answer does; see
 * `authAnswers.ts`. */
const answerTheSame = async (): Promise<typeof WORKED> => {
  signIn.firstFactorVerification = { ...signIn.firstFactorVerification }
  return Promise.resolve(WORKED)
}
/** Plays an answer that goes on with the sign-in that is open. */
const work = answerTheSame
/** Plays an answer that begins another sign-in. Nothing that belongs to the one before works after it. */
const begin = async (): Promise<typeof WORKED> => {
  signIn.id += 1
  return work()
}

/** Makes what Clerk returns when its server says no.
 * @example refuse('form_password_incorrect', 'password') */
const refuse = (
  code: string,
  param: string,
  meta: Record<string, unknown> = {},
) => ({
  error: new ClerkAPIResponseError('No', {
    data: [
      {
        code,
        message: 'Words of the server',
        meta: { param_name: param, ...meta },
      },
    ],
    status: 422,
  }),
})

const onDone = vi.fn()
const onLeave = vi.fn()

/** The form as `/login` has it. */
const form = (nextPath = '/home'): ReactElement => (
  <SignInForm
    nextPath={nextPath}
    googleReturn="/login/sso-callback?redirect_url=%2Fhome"
    macState={nextPath.startsWith('/oauth/callback') ? 'abc' : null}
    names={{}}
    signUpHref="/sign-up"
    onDone={onDone}
    onLeave={onLeave}
  />
)
const show = (nextPath?: string): RenderResult => render(form(nextPath))

/** Types an address and a password, and presses "Sign in". */
async function enter(identifier: string, password: string): Promise<void> {
  const user = userEvent.setup()
  await user.type(
    screen.getByLabelText('Email address or username'),
    identifier,
  )
  if (password) await user.type(screen.getByLabelText('Password'), password)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

/** Whether one element stands before another on the page. */
const isBefore = (first: Element, second: Element): boolean =>
  Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  )

beforeEach(() => {
  service.isLoaded = true
  service.next = null
  signIn.status = 'needs_identifier'
  signIn.firstFactorVerification = { error: null, strategy: null, status: null }
  for (const call of [
    signIn.create,
    signIn.password,
    signIn.authenticateWithRedirect,
    signIn.emailCode.sendCode,
    signIn.emailCode.verifyCode,
    signIn.mfa.sendEmailCode,
    signIn.mfa.verifyEmailCode,
    signIn.resetPasswordEmailCode.sendCode,
    signIn.resetPasswordEmailCode.verifyCode,
    signIn.resetPasswordEmailCode.submitPassword,
  ])
    call.mockReset().mockImplementation(work)
  signIn.create.mockImplementation(begin)
  signIn.password.mockImplementation(begin)
  signIn.sso.mockReset().mockResolvedValue(WORKED)
  signIn.finalize
    .mockReset()
    .mockImplementation(
      async ({
        navigate,
      }: {
        navigate: (going: {
          session: { currentTask?: object }
          decorateUrl: (url: string) => string
        }) => void
      }) => {
        navigate({ session: {}, decorateUrl: (url) => url })
        return Promise.resolve(WORKED)
      },
    )
  onDone.mockReset()
  onLeave.mockReset()
  window.history.replaceState(null, '', '/login')
})
afterEach(() => {
  vi.useRealTimers()
  // The window of Clerk's check, where a test has opened one.
  document.getElementById('cl-modal-captcha-wrapper')?.remove()
})

// Value: protects=a person sees that the button they pressed is the one that works; fails_when="Email me a code" makes "Sign in" turn, or says nothing itself; no_claim=how long a code takes.
test.each([
  ['Email me a code', 'Sending a code…'],
  ['Forgot password?', 'Sending a code…'],
])(
  '"%s" itself says that it waits, and "Sign in" does not',
  async (name, waits) => {
    // Arrange: Clerk does not answer yet.
    const user = userEvent.setup()
    signIn.create.mockReturnValue(new Promise(() => undefined))
    show()
    await user.type(
      screen.getByLabelText('Email address or username'),
      'hana@example.com',
    )

    // Act
    await user.click(screen.getByRole('button', { name }))

    // Assert
    expect(screen.getAllByRole('button', { name: waits })).toHaveLength(1)
    expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveAttribute(
      'aria-busy',
      'false',
    )
  },
)

// Value: protects=a password account gets in with one press; fails_when=the two fields are not sent together, or the next page is another one; no_claim=the session itself, which QA makes with the real service.
test('an address and a password sign in with one press, and lead to the page that was asked for', async () => {
  // Arrange
  signIn.password.mockImplementation(async () => {
    signIn.status = 'complete'
    return work()
  })
  show('/exp')

  // Act
  await enter('  hana@example.com ', 'my secret words')

  // Assert
  expect(signIn.password).toHaveBeenCalledExactlyOnceWith({
    identifier: 'hana@example.com',
    password: 'my secret words',
  })
  expect(onDone).toHaveBeenCalledExactlyOnceWith('/exp')
})

// Value: protects=each mistake stands below its field, and the keyboard is there; fails_when=a mistake is silent, in words of the server, or at the wrong place; no_claim=every code of the service.
test.each([
  [
    refuse('form_password_incorrect', 'password'),
    'Password',
    'Wrong password. Try again, or set a new one',
  ],
  [
    refuse('form_identifier_not_found', 'identifier'),
    'Email address or username',
    'No account has this address. Check it, or create an account',
  ],
])('a refusal is said at its field', async (answer, label, sentence) => {
  // Arrange
  signIn.password.mockResolvedValue(answer)
  show()

  // Act
  await enter('hana@example.com', 'wrong words')

  // Assert
  const field = screen.getByLabelText(label)
  expect(field).toHaveAccessibleDescription(sentence)
  expect(field).toBeInvalid()
  expect(field).toHaveFocus()
  expect(screen.queryByText('Words of the server')).toBeNull()

  // Act
  await userEvent.type(field, 'x')

  // Assert: a mistake that is being corrected is none any more.
  expect(field).toBeValid()
})

test.each([
  [
    'a locked account',
    refuse('user_locked', '', { lockout_expires_in_seconds: 3540 }),
    'These were too many tries, so this account is locked. Try again in 59 minutes.',
  ],
  [
    'an account without a password',
    refuse('strategy_for_user_invalid', ''),
    'This account has no password, because it was made with Google. Continue with Google, or get a code by email',
  ],
  [
    'a mistake that nobody expected',
    refuse('something_new', ''),
    'That did not work. Check what you typed and try again, or choose another way.',
  ],
  [
    'a lost connection',
    { error: new TypeError('Failed to fetch') },
    'There was no answer. Check your connection, then try again.',
  ],
])('%s is said above the button', async (_, answer, sentence) => {
  // Arrange
  signIn.password.mockResolvedValue(answer)
  show()

  // Act
  await enter('hana@example.com', 'some words')

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(sentence)
  expect(screen.getByLabelText('Password')).toHaveValue('some words')
  expect(onDone).not.toHaveBeenCalled()
})

test('empty fields are named, and nothing is sent', async () => {
  // Arrange
  show()

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

  // Assert
  expect(screen.getByText('Type your email address or username.')).toBeVisible()
  expect(screen.getByText('Type your password.')).toBeVisible()
  expect(screen.getByLabelText('Email address or username')).toHaveFocus()
  expect(signIn.password).not.toHaveBeenCalled()
})

// Value: protects=the check of a new browser cannot be passed without the code; fails_when=the password alone leads on, or the code goes to another call; no_claim=when the service calls a browser new.
test('a new browser asks for the code from the email before it leads on', async () => {
  // Arrange
  signIn.password.mockImplementation(async () => {
    signIn.status = 'needs_client_trust'
    return work()
  })
  signIn.mfa.verifyEmailCode.mockImplementation(async () => {
    signIn.status = 'complete'
    return work()
  })
  show()

  // Act
  await enter('hana_k', 'my secret words')

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'Check your email' }),
  ).toBeVisible()
  expect(screen.getByText('h•••@e•••.com')).toBeVisible()
  expect(signIn.mfa.sendEmailCode).toHaveBeenCalledTimes(1)
  expect(onDone).not.toHaveBeenCalled()

  // Act: the last digit is the press on the button.
  await userEvent.type(screen.getByLabelText('Code with 6 digits'), '424242')

  // Assert
  expect(signIn.mfa.verifyEmailCode).toHaveBeenCalledExactlyOnceWith({
    code: '424242',
  })
  expect(onDone).toHaveBeenCalledExactlyOnceWith('/home')
})

test('a wrong code is named, and the next one replaces it', async () => {
  // Arrange
  signIn.emailCode.verifyCode.mockResolvedValue(
    refuse('form_code_incorrect', 'code'),
  )
  show()
  const user = userEvent.setup()
  await user.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )
  await user.click(screen.getByRole('button', { name: 'Email me a code' }))
  const field = await screen.findByLabelText('Code with 6 digits')
  expect(signIn.create).toHaveBeenCalledWith({ identifier: 'hana@example.com' })
  expect(signIn.emailCode.sendCode).toHaveBeenCalledTimes(1)

  // Act
  await user.type(field, '111111')

  // Assert
  expect(field).toHaveAccessibleDescription(
    'This is not the code. Check it, or send a new one.',
  )

  // Act
  await user.keyboard('2')

  // Assert
  expect(field).toHaveValue('2')
  expect(onDone).not.toHaveBeenCalled()
})

test('a forgotten password is replaced after the code, and the rule is said before it is broken', async () => {
  // Arrange
  signIn.resetPasswordEmailCode.verifyCode.mockImplementation(async () => {
    signIn.status = 'needs_new_password'
    return work()
  })
  signIn.resetPasswordEmailCode.submitPassword.mockImplementation(async () => {
    signIn.status = 'complete'
    return work()
  })
  const user = userEvent.setup()
  show()
  await user.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Forgot password?' }))
  await user.type(await screen.findByLabelText('Code with 6 digits'), '424242')

  // Assert
  const field = await screen.findByLabelText('New password')
  expect(field).toHaveAccessibleDescription(
    '8 or more characters. Known stolen ones are refused.',
  )

  // Act
  await user.type(field, 'short')
  await user.click(screen.getByRole('button', { name: 'Save and sign in' }))

  // Assert
  expect(field).toHaveAccessibleDescription('Use at least 8 characters.')
  expect(signIn.resetPasswordEmailCode.submitPassword).not.toHaveBeenCalled()

  // Act
  await user.clear(field)
  await user.type(field, 'my new secret words')
  await user.click(screen.getByRole('button', { name: 'Save and sign in' }))

  // Assert: somebody who knew the old password is out everywhere.
  expect(
    signIn.resetPasswordEmailCode.submitPassword,
  ).toHaveBeenCalledExactlyOnceWith({
    password: 'my new secret words',
    signOutOfOtherSessions: true,
  })
  expect(onDone).toHaveBeenCalledExactlyOnceWith('/home')
})

// Value: protects=a password manager saves the new password for the right account; fails_when=the form names no account, also after a reload, or a person meets an empty second field; no_claim=what each password manager does with it.
test.each([
  ['in one go', 'start'],
  ['after a reload', 'reload'],
])('the new password belongs to a named account, %s', async (_, way) => {
  // Arrange
  if (way === 'reload') {
    window.history.replaceState(null, '', '/login#next')
    signIn.identifier = 'hana@example.com'
    signIn.status = 'needs_new_password'
    show()
  } else {
    signIn.resetPasswordEmailCode.verifyCode.mockImplementation(async () => {
      signIn.status = 'needs_new_password'
      return work()
    })
    show()
    await userEvent.type(
      screen.getByLabelText('Email address or username'),
      'hana@example.com',
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Forgot password?' }),
    )
    await userEvent.type(
      await screen.findByLabelText('Code with 6 digits'),
      '424242',
    )
  }

  // Assert: Chromium takes no `type="hidden"` for an account name, only a text field that is not shown.
  const password = await screen.findByLabelText('New password')
  const account = password
    .closest('form')!
    .querySelector('input[autocomplete="username"]')
  expect(account).toHaveValue('hana@example.com')
  expect(account).toHaveAttribute('type', 'text')
  expect(account).not.toBeVisible()
  signIn.identifier = null
})

test('a code without an address asks for the address first', async () => {
  // Arrange
  show()

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }))

  // Assert
  expect(screen.getByLabelText('Email address or username')).toHaveFocus()
  expect(
    screen.getByText('Type your address here first. We send the code to it.'),
  ).toBeVisible()
  expect(signIn.create).not.toHaveBeenCalled()
})

// Value: protects=no step of the service is skipped; fails_when=a second factor or a task of the account leads to the next page; no_claim=Clerk's form for these steps.
test.each([
  ['needs_second_factor', undefined, '/login/factor-two'],
  ['complete', { key: 'reset-password' }, '/login/tasks'],
])(
  '%s with the task %o goes to the form of Clerk',
  async (status, currentTask, path) => {
    // Arrange
    signIn.password.mockImplementation(async () => {
      signIn.status = status
      return work()
    })
    signIn.finalize.mockImplementation(
      async ({ navigate }: { navigate: (going: object) => void }) => {
        navigate({
          session: { currentTask },
          decorateUrl: (url: string) => url,
        })
        return Promise.resolve(WORKED)
      },
    )
    show()

    // Act
    await enter('hana@example.com', 'my secret words')

    // Assert
    expect(onLeave).toHaveBeenCalledExactlyOnceWith(path)
    expect(onDone).not.toHaveBeenCalled()
  },
)

test('Google gets the page to return to, and a no at Google is explained once', async () => {
  // Arrange
  signIn.firstFactorVerification = {
    error: { code: 'oauth_access_denied' },
    strategy: 'oauth_google',
    status: 'failed',
  }

  // Act
  show('/exp')

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Google did not sign you in, because you or Google said no. Press “Continue with Google” again, or use your address.',
  )
  expect(signIn.create).toHaveBeenCalledExactlyOnceWith({})

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Continue with Google' }),
  )

  // Assert
  expect(signIn.authenticateWithRedirect).toHaveBeenCalledExactlyOnceWith({
    strategy: 'oauth_google',
    redirectUrl: '/login/sso-callback?redirect_url=%2Fhome',
    redirectUrlComplete: '/exp',
  })
})

// Value: protects=every press ends; fails_when=an answer that never comes leaves the button turning for good, or a second press sends a second request; no_claim=an answer that comes later.
test('a press without an answer is called slow, and ends after half a minute', async () => {
  // Arrange
  signIn.password.mockReturnValue(new Promise(() => undefined))
  show()
  fireEvent.input(screen.getByLabelText('Email address or username'), {
    target: { value: 'hana@example.com' },
  })
  fireEvent.input(screen.getByLabelText('Password'), {
    target: { value: 'my secret words' },
  })
  vi.useFakeTimers()
  const button = screen.getByRole('button', { name: 'Sign in' })

  // Act
  fireEvent.click(button)
  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  fireEvent.click(button)

  // Assert
  expect(screen.getByText(/This takes longer than usual\./)).toBeVisible()
  expect(button).toHaveAttribute('aria-busy', 'true')
  expect(signIn.password).toHaveBeenCalledTimes(1)

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(25_000))

  // Assert
  expect(button).toHaveAttribute('aria-busy', 'false')
  expect(screen.getByRole('alert')).toHaveTextContent('There was no answer.')
})

test('the Back button of the browser returns to the address, which is still there', async () => {
  // Arrange
  const user = userEvent.setup()
  show()
  await user.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )
  await user.click(screen.getByRole('button', { name: 'Email me a code' }))
  await screen.findByRole('heading', { name: 'Check your email' })

  // Act
  window.history.replaceState(null, '', '/login')
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))

  // Assert
  expect(screen.getByLabelText('Email address or username')).toHaveValue(
    'hana@example.com',
  )
})

test('a sign-in for the Mac app says that CoreLive opens again, and can be stopped', () => {
  // Act
  show('/oauth/callback?state=abc')

  // Assert
  expect(
    screen.getByText(
      'CoreLive on your Mac opens again when you are signed in.',
    ),
  ).toBeVisible()
  // The window of the app hears of a no, and waits no longer.
  expect(
    screen.getByRole('link', { name: 'Cancel and go back to CoreLive' }),
  ).toHaveAttribute(
    'href',
    'corelive://oauth/callback?state=abc&error=access_denied',
  )
})

// Value: protects=nobody waits for a code that never left; fails_when=Clerk reports no error for a lost request, and the page says "We sent a code"; no_claim=how a request gets lost.
test.each([
  ['Email me a code', signIn.create],
  ['Email me a code', signIn.emailCode.sendCode],
  ['Forgot password?', signIn.resetPasswordEmailCode.sendCode],
])('"%s" without any answer says so and stays', async (name, call) => {
  // Arrange: no error, and nothing has changed either.
  call.mockImplementation(async () => Promise.resolve(WORKED))
  const user = userEvent.setup()
  show()
  await user.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )

  // Act
  await user.click(screen.getByRole('button', { name }))

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'There was no answer. Check your connection, then try again.',
  )
  expect(screen.getByLabelText('Email address or username')).toBeVisible()
  expect(screen.queryByText(/We sent a code/)).toBeNull()
})

// Value: protects=a lost connection is never called a fault of the sign-in; fails_when=one of the two ways in which Clerk reports it is not known here; no_claim=the words of Clerk.
test.each([
  ['no error', async (): Promise<void> => Promise.resolve()],
  [
    'an error of its own',
    async (): Promise<void> =>
      Promise.reject(new Error('ClerkJS: Response: 0 not supported yet.')),
  ],
])(
  'Google without any answer is said at its own button: %s',
  async (_, lose) => {
    // Arrange
    signIn.authenticateWithRedirect.mockImplementation(lose)
    show()
    const google = screen.getByRole('button', { name: 'Continue with Google' })

    // Act
    await userEvent.click(google)

    // Assert
    const reason = await screen.findByRole('alert')
    expect(reason).toHaveTextContent('There was no answer.')
    expect(isBefore(google, reason)).toBe(true)
    expect(
      isBefore(reason, screen.getByLabelText('Email address or username')),
    ).toBe(true)
  },
)

test('a code for a new browser that did not leave is offered again, with the reason', async () => {
  // Arrange
  signIn.password.mockImplementation(async () => {
    signIn.status = 'needs_client_trust'
    return work()
  })
  signIn.mfa.sendEmailCode.mockImplementationOnce(async () =>
    Promise.resolve(WORKED),
  )
  show()

  // Act
  await enter('hana@example.com', 'my secret words')

  // Assert
  expect(
    await screen.findByRole('heading', {
      name: 'We cannot tell whether a code was sent',
    }),
  ).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('There was no answer.')
  expect(screen.queryByText(/spam folder too/)).toBeNull()

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Send a code' }))

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'Check your email' }),
  ).toBeVisible()
  expect(signIn.mfa.sendEmailCode).toHaveBeenCalledTimes(2)
})

// Value: protects=no email leaves by accident; fails_when=Tab after the address stands on "Forgot password?", and Enter after the password presses it; no_claim=the order in other browsers.
test('Tab goes from the address to the password', async () => {
  // Arrange
  const user = userEvent.setup()
  show()
  await user.click(screen.getByLabelText('Email address or username'))

  // Act
  await user.tab()

  // Assert
  expect(screen.getByLabelText('Password')).toHaveFocus()
})

// Value: protects=a password never stands in an address or in a log of the server; fails_when=the prepared page has a form that the browser itself can send with its fields behind a "?"; no_claim=how long the scripts need.
test('the prepared page cannot send the password before the scripts run', () => {
  // Act
  const prepared = renderToString(
    <SignInForm
      nextPath="/home"
      googleReturn="/login/sso-callback"
      macState={null}
      names={{}}
      signUpHref="/sign-up"
      onDone={onDone}
      onLeave={onLeave}
    />,
  )

  // Assert
  expect(prepared).toContain('method="post"')
  expect(prepared).not.toContain('type="submit"')
})

test('a pasted sentence gives its code', async () => {
  // Arrange
  const user = userEvent.setup()
  show()
  await user.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )
  await user.click(screen.getByRole('button', { name: 'Email me a code' }))
  await user.click(await screen.findByLabelText('Code with 6 digits'))

  // Act
  await user.paste('Your code is 424 242.')

  // Assert
  expect(signIn.emailCode.verifyCode).toHaveBeenCalledExactlyOnceWith({
    code: '424242',
  })
})

// Value: protects=somebody whose phone has loaded the page again after a look into the mail; fails_when=the code from the email has no field any more; no_claim=how long Clerk keeps the sign-in.
test('a reload in the step of the code comes back to that step', () => {
  // Arrange
  window.history.replaceState(null, '', '/login#next')
  signIn.status = 'needs_first_factor'
  signIn.identifier = 'hana@example.com'
  signIn.firstFactorVerification = {
    error: null,
    strategy: 'reset_password_email_code',
    status: 'unverified',
  }

  // Act
  show()

  // Assert
  expect(
    screen.getByRole('heading', { name: 'Check your email' }),
  ).toBeVisible()
  expect(screen.getByText('hana@example.com')).toBeVisible()
  expect(screen.getByText(/Then you set a new password\./)).toBeVisible()
  signIn.identifier = null
})

test('a long wait can be stopped, and the form works again', async () => {
  // Arrange
  const first = Promise.withResolvers<unknown>()
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  signIn.password.mockReturnValue(first.promise)
  show()
  fireEvent.input(screen.getByLabelText('Email address or username'), {
    target: { value: 'hana@example.com' },
  })
  fireEvent.input(screen.getByLabelText('Password'), {
    target: { value: 'my secret words' },
  })
  vi.useFakeTimers()
  const button = screen.getByRole('button', { name: 'Sign in' })
  fireEvent.click(button)
  await act(async () => vi.advanceTimersByTimeAsync(5_000))

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Stop waiting' }))
  await act(async () => vi.advanceTimersByTimeAsync(0))

  // Assert
  expect(button).toHaveAttribute('aria-busy', 'false')
  expect(button).toHaveFocus()
  expect(
    screen.getByText('Stopped. Press “Sign in” to try again.'),
  ).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByLabelText('Password')).toHaveValue('my secret words')

  // Act: the next press counts, and the answer to the first one comes now.
  signIn.password.mockImplementation(work)
  signIn.status = 'complete'
  fireEvent.click(button)
  first.resolve(refuse('session_exists', ''))
  await act(async () => vi.advanceTimersByTimeAsync(0))

  // Assert
  expect(reload).not.toHaveBeenCalled()
  expect(onDone).toHaveBeenCalledExactlyOnceWith('/home')
  reload.mockRestore()
})

// Value: protects=news about a button stand where somebody looks, and the way on is right there; fails_when=a slow press on one button is told at another one, or "Stop waiting" leads the keyboard to a button that was not pressed; no_claim=how far apart they are in pixels (looked at in a browser).
test.each([
  {
    name: 'Continue with Google',
    wait: signIn.authenticateWithRedirect,
    after: 'Continue with Google',
    before: 'Email address or username',
  },
  {
    name: 'Forgot password?',
    wait: signIn.create,
    after: 'Password',
    before: 'Sign in',
  },
  {
    name: 'Sign in',
    wait: signIn.password,
    after: 'Sign in',
    before: 'Email me a code',
  },
  {
    name: 'Email me a code',
    wait: signIn.create,
    after: 'Email me a code',
    before: 'Create account',
  },
])(
  'a slow press on "$name" is told at that button, and a stop leads back to it',
  async ({ name, wait, after, before }) => {
    // Arrange
    wait.mockReturnValue(new Promise(() => undefined))
    show()
    fireEvent.input(screen.getByLabelText('Email address or username'), {
      target: { value: 'hana@example.com' },
    })
    fireEvent.input(screen.getByLabelText('Password'), {
      target: { value: 'my secret words' },
    })
    const find = (label: string): Element =>
      screen.queryByLabelText(label) ??
      screen.getByText(label, { selector: 'button, a' })
    const button = find(name)
    const [above, below] = [find(after), find(before)]
    vi.useFakeTimers()

    // Act
    fireEvent.click(button)
    await act(async () => vi.advanceTimersByTimeAsync(5_000))

    // Assert
    const slow = screen.getByText(/This takes longer than usual\./)
    expect(isBefore(above, slow)).toBe(true)
    expect(isBefore(slow, below)).toBe(true)

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Stop waiting' }))
    await act(async () => vi.advanceTimersByTimeAsync(0))

    // Assert
    const stopped = screen.getByText(`Stopped. Press “${name}” to try again.`)
    expect(isBefore(above, stopped)).toBe(true)
    expect(isBefore(stopped, below)).toBe(true)
    expect(button).toHaveFocus()
  },
)

// Value: protects=a refusal stands at the button that was pressed; fails_when=the reason why no code was sent stands at "Sign in", as if the password had been refused; no_claim=which refusals the service has.
test('a code that could not be sent is explained at its button', async () => {
  // Arrange
  signIn.create.mockResolvedValue(refuse('too_many_requests', ''))
  show()
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }))

  // Assert
  const reason = screen.getByRole('alert')
  expect(reason).toHaveTextContent('Too many tries.')
  expect(
    isBefore(screen.getByRole('button', { name: 'Email me a code' }), reason),
  ).toBe(true)
})

// Value: protects=the same on the step of a code; fails_when=a slow new code is told at the button that checks the code; no_claim=the email itself.
test('a slow new code is told at “Send a new code”', async () => {
  // Arrange: the half minute after the first code is over.
  show()
  fireEvent.input(screen.getByLabelText('Email address or username'), {
    target: { value: 'hana@example.com' },
  })
  vi.useFakeTimers()
  fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }))
  for (let second = 0; second < 31; second += 1)
    await act(async () => vi.advanceTimersByTimeAsync(1_000))
  signIn.emailCode.sendCode.mockReturnValue(new Promise(() => undefined))
  const button = screen.getByRole('button', { name: 'Send a new code' })

  // Act
  fireEvent.click(button)
  await act(async () => vi.advanceTimersByTimeAsync(5_000))

  // Assert
  expect(
    isBefore(button, screen.getByText(/This takes longer than usual\./)),
  ).toBe(true)

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Stop waiting' }))
  await act(async () => vi.advanceTimersByTimeAsync(0))

  // Assert
  // The half minute has begun with the press, so the button does nothing yet.
  expect(button).toHaveAttribute('aria-disabled', 'true')
  expect(
    screen.getByText('Stopped. The new code may still arrive.'),
  ).toBeVisible()
  expect(button).toHaveFocus()

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Back to the sign-in' }))
  travel('Back')

  // Assert: nobody has stopped a press there.
  expect(screen.getByLabelText('Email address or username')).toBeVisible()
  expect(screen.queryByText(/Stopped/)).toBeNull()
})

// Value: protects=each press has its own news; fails_when=the words about an earlier stop stand beside what is missing now, and name another button; no_claim=the order of the words.
test('a press that misses something takes the words about an earlier stop away', async () => {
  // Arrange
  signIn.create.mockReturnValue(new Promise(() => undefined))
  show()
  fireEvent.input(screen.getByLabelText('Email address or username'), {
    target: { value: 'hana@example.com' },
  })
  vi.useFakeTimers()
  fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  fireEvent.click(screen.getByRole('button', { name: 'Stop waiting' }))
  await act(async () => vi.advanceTimersByTimeAsync(0))
  expect(screen.getByText(/Stopped/)).toBeVisible()

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

  // Assert
  expect(screen.getByText('Type your password.')).toBeVisible()
  expect(screen.queryByText(/Stopped/)).toBeNull()
})

// Value: protects=the keyboard is never nowhere; fails_when=it was on "Stop waiting" when the wait ended by itself, and that button is gone; no_claim=a refusal of a field, which takes the keyboard.
test('a wait that ends by itself gives the keyboard back from “Stop waiting”', async () => {
  // Arrange
  signIn.password.mockReturnValue(new Promise(() => undefined))
  show()
  fireEvent.input(screen.getByLabelText('Email address or username'), {
    target: { value: 'hana@example.com' },
  })
  fireEvent.input(screen.getByLabelText('Password'), {
    target: { value: 'my secret words' },
  })
  vi.useFakeTimers()
  const button = screen.getByRole('button', { name: 'Sign in' })
  fireEvent.click(button)
  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  screen.getByRole('button', { name: 'Stop waiting' }).focus()

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(25_000))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent('There was no answer.')
  expect(button).toHaveFocus()
})

// Value: protects=the focus moves only where somebody has put it; fails_when=somebody clicked on an empty part of the page during the wait, and its end takes the focus, and on a phone the page, to the button; no_claim=a refusal of a field, which takes the keyboard.
test.each([
  ['Sign in', signIn.password],
  ['Save and sign in', signIn.resetPasswordEmailCode.submitPassword],
])(
  'a wait for “%s” that ends by itself leaves the focus on the page',
  async (name, wait) => {
    // Arrange
    const late = Promise.withResolvers<unknown>()
    wait.mockReturnValue(late.promise)
    if (name === 'Save and sign in') {
      window.history.replaceState(null, '', '/login#next')
      signIn.status = 'needs_new_password'
    }
    show()
    for (const field of document.querySelectorAll<HTMLInputElement>(
      'input:not([hidden])',
    ))
      fireEvent.input(field, { target: { value: 'hana@example.com' } })
    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name }))
    await act(async () => vi.advanceTimersByTimeAsync(5_000))
    expect(screen.getByText(/This takes longer than usual\./)).toBeVisible()
    // A click on an empty part of the page.
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur()
    expect(document.body).toHaveFocus()

    // Act
    await act(async () => {
      late.resolve(refuse('too_many_requests', ''))
      await vi.advanceTimersByTimeAsync(0)
    })

    // Assert
    expect(screen.getByRole('alert')).toHaveTextContent('Too many tries.')
    expect(document.body).toHaveFocus()
  },
)

// Value: protects=the pressed button looks pressed; fails_when=“Sign in” fades while the check for a person waits in its own window, as if another button had been pressed; no_claim=when Clerk asks at a sign-in.
test('“Sign in” does not fade while the person is asked whether they are one', async () => {
  // Arrange
  signIn.password.mockReturnValue(new Promise(() => undefined))
  const question = document.createElement('div')
  question.id = 'cl-modal-captcha-wrapper'
  show()
  fireEvent.input(screen.getByLabelText('Email address or username'), {
    target: { value: 'hana@example.com' },
  })
  fireEvent.input(screen.getByLabelText('Password'), {
    target: { value: 'my secret words' },
  })
  vi.useFakeTimers()
  const button = screen.getByRole('button', { name: 'Sign in' })
  fireEvent.click(button)
  document.body.append(question)

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(1_000))

  // Assert
  expect(screen.getByText(/^Tick the box above/)).toBeVisible()
  expect(button).not.toHaveClass('opacity-50')
  expect(
    screen.getByRole('button', { name: 'Continue with Google' }),
  ).toHaveClass('opacity-50')
})

// Value: protects=a stop is said, also where no code has left yet; fails_when=the refusal before the press comes back, as if the press had been refused again; no_claim=whether the code leaves all the same.
test('a stop on “Send a code” is said in place of the earlier reason', async () => {
  // Arrange
  signIn.status = 'needs_client_trust'
  signIn.mfa.sendEmailCode
    .mockImplementationOnce(async () => Promise.resolve(WORKED))
    .mockReturnValue(new Promise(() => undefined))
  show()
  await enter('hana@example.com', 'my secret words')
  const button = await screen.findByRole('button', { name: 'Send a code' })
  vi.useFakeTimers()
  fireEvent.click(button)
  await act(async () => vi.advanceTimersByTimeAsync(5_000))

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Stop waiting' }))
  await act(async () => vi.advanceTimersByTimeAsync(0))

  // Assert
  expect(
    screen.getByText('Stopped. Press “Send a code” to try again.'),
  ).toBeVisible()
  expect(screen.queryByText(/There was no answer/)).toBeNull()
  expect(button).toHaveFocus()
})

test('an address that cannot be one is named when somebody leaves the field', async () => {
  // Arrange
  const user = userEvent.setup()
  show()
  const field = screen.getByLabelText('Email address or username')

  // Act
  await user.type(field, 'hana@')
  await user.tab()

  // Assert
  expect(field).toHaveAccessibleDescription(
    'The part after @ is missing. Example: name@example.com',
  )
})

test('an answer that says the same as the one before is an answer', async () => {
  // Arrange
  signIn.create.mockImplementation(answerTheSame)
  signIn.emailCode.sendCode.mockImplementation(answerTheSame)
  show()
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }))

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'Check your email' }),
  ).toBeVisible()
})

// Value: protects=what the service has taken once is never asked for again, and nobody types a second password over the saved one; fails_when=the last step gets lost, and the page still shows the field; no_claim=why the last step got lost.
test('a new password that is saved leaves no field, and only the sign-in is tried again', async () => {
  // Arrange
  const { resetPasswordEmailCode } = signIn
  resetPasswordEmailCode.verifyCode.mockImplementation(async () => {
    signIn.status = 'needs_new_password'
    return work()
  })
  resetPasswordEmailCode.submitPassword.mockImplementation(async () => {
    signIn.status = 'complete'
    return work()
  })
  signIn.finalize.mockImplementationOnce(async () => Promise.resolve(WORKED))
  show()
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )
  await userEvent.click(
    screen.getByRole('button', { name: 'Forgot password?' }),
  )
  await userEvent.type(
    await screen.findByLabelText('Code with 6 digits'),
    '424242',
  )
  await userEvent.type(
    await screen.findByLabelText('New password'),
    'my new secret words',
  )

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Save and sign in' }),
  )

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'Your new password is saved' }),
  ).toBeVisible()
  expect(screen.getByText('Only the sign-in is missing.')).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('There was no answer.')
  expect(screen.queryByLabelText('New password')).toBeNull()

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

  // Assert
  expect(resetPasswordEmailCode.submitPassword).toHaveBeenCalledTimes(1)
  expect(onDone).toHaveBeenCalledExactlyOnceWith('/home')
})

test('a right code is not asked for again when only the last step got lost', async () => {
  // Arrange
  signIn.emailCode.verifyCode.mockImplementation(async () => {
    signIn.status = 'complete'
    return work()
  })
  signIn.finalize.mockImplementationOnce(async () => Promise.resolve(WORKED))
  show()
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }))

  // Act
  await userEvent.type(
    await screen.findByLabelText('Code with 6 digits'),
    '424242',
  )
  expect(
    await screen.findByRole('heading', { name: 'Your code is right' }),
  ).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

  // Assert
  expect(signIn.emailCode.verifyCode).toHaveBeenCalledTimes(1)
  expect(onDone).toHaveBeenCalledExactlyOnceWith('/home')
})

// Value: protects=somebody whose account was made with Google gets in; fails_when=Google goes on with the sign-in of a wrong password or a code, for which Clerk sends nothing, so our own advice leads nowhere; no_claim=the page of Google.
test('Google opens with a sign-in of its own after another way was tried', async () => {
  // Arrange
  signIn.password.mockResolvedValue(
    refuse('strategy_for_user_invalid', 'password'),
  )
  show('/exp')
  await enter('hana@example.com', 'some words')
  expect(await screen.findByText(/This account has no password/)).toBeVisible()

  // Act: the button in the message, where the advice stands.
  await userEvent.click(
    within(screen.getByRole('alert')).getByRole('button', {
      name: 'Continue with Google',
    }),
  )

  // Assert
  expect(signIn.authenticateWithRedirect).toHaveBeenCalledExactlyOnceWith({
    strategy: 'oauth_google',
    redirectUrl: '/login/sso-callback?redirect_url=%2Fhome',
    redirectUrlComplete: '/exp',
  })
  expect(screen.queryByText(/There was no answer/)).toBeNull()
  // The message is gone, and the big button says what happens.
  expect(
    screen.getByRole('button', { name: 'Continue with Google' }),
  ).toHaveFocus()
})

// Value: protects=somebody whose account was made with Google is not sent back to a password that never was; fails_when=“Forgot password?” names the password, or only names the other ways in; no_claim=for which accounts the service offers a new password.
test('“Forgot password?” offers the other ways in to an account without a password', async () => {
  // Arrange
  const before = signIn.supportedFirstFactors
  signIn.supportedFirstFactors = [
    { strategy: 'oauth_google', safeIdentifier: '' },
    ...before,
  ]
  signIn.resetPasswordEmailCode.sendCode.mockResolvedValue({
    error: new ClerkRuntimeError('No such factor', {
      code: 'factor_not_found',
    }),
  })
  show()
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Forgot password?' }),
  )

  // Assert
  const message = await screen.findByRole('alert')
  expect(message).toHaveTextContent(
    /^This account has no password, because it was made with Google\. Continue with Google, or get a code by email$/,
  )
  expect(
    within(message).getByRole('button', { name: 'Continue with Google' }),
  ).toBeVisible()

  // Act
  await userEvent.click(
    within(message).getByRole('button', { name: 'get a code by email' }),
  )

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'Check your email' }),
  ).toBeVisible()
  expect(signIn.emailCode.sendCode).toHaveBeenCalledTimes(1)
  signIn.supportedFirstFactors = before
})

// Value: protects=no advice leads in a circle; fails_when=somebody who asked for a code is told to use a password that the account may not have; no_claim=which accounts get no code.
test('an account that cannot use a code hears of Google first', async () => {
  // Arrange
  signIn.emailCode.sendCode.mockResolvedValue({
    error: new ClerkRuntimeError('No such factor', {
      code: 'factor_not_found',
    }),
  })
  show()
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }))

  // Assert
  const message = await screen.findByRole('alert')
  expect(message).toHaveTextContent(
    /^This account cannot use a code here\. Continue with Google, or use the password if you have one\.$/,
  )
  expect(
    within(message).getByRole('button', { name: 'Continue with Google' }),
  ).toBeVisible()
})

// Value: protects=whoever has a stolen password gets a new one with one press; fails_when=the message only names a button that stands elsewhere; no_claim=how the service knows the password.
test('a stolen password leads to a new one from its message', async () => {
  // Arrange
  signIn.password.mockResolvedValue(
    refuse('form_password_compromised', 'password'),
  )
  show()
  await enter('hana@example.com', 'password1')

  // Act
  await userEvent.click(
    await screen.findByRole('button', { name: 'Set a new one' }),
  )

  // Assert
  expect(await screen.findByText(/Then you set a new password\./)).toBeVisible()
  expect(signIn.resetPasswordEmailCode.sendCode).toHaveBeenCalledTimes(1)
})

// Value: protects=somebody who looks at the sign-in again gets the next code when it was promised; fails_when=Back and Forward start the half minute anew, although no code was sent; no_claim=a reload, after which nobody knows when the code left.
test('Back and Forward do not make the wait for the next code longer', async () => {
  // Arrange
  show()
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2027, 0, 1, 12, 0, 0))
  fireEvent.input(screen.getByLabelText('Email address or username'), {
    target: { value: 'hana@example.com' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Email me a code' }))
  await act(async () => vi.advanceTimersByTimeAsync(20_000))
  expect(screen.getByText('in 10 s')).toBeVisible()

  // Act
  window.history.replaceState(null, '', '/login')
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
  expect(screen.getByLabelText('Password')).toBeVisible()
  window.history.replaceState(null, '', '/login#next')
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))

  // Assert
  expect(screen.getByText('in 10 s')).toBeVisible()

  // Act
  for (let second = 1; second <= 10; second += 1)
    await act(async () => vi.advanceTimersByTimeAsync(1_000))
  fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }))
  await act(async () => vi.advanceTimersByTimeAsync(0))

  // Assert: only a code that was sent starts the wait again.
  expect(signIn.emailCode.sendCode).toHaveBeenCalledTimes(2)
  expect(screen.getByText('in 30 s')).toBeVisible()
})

// Value: protects=the tab is found again after a look into the mail; fails_when=every step is called "Sign in", or the late title of Next.js takes the place of ours; no_claim=how a browser shows it.
test('the browser tab is called like the step that stands there', async () => {
  // Arrange
  document.title = 'Sign in | CoreLive Dashboard'
  signIn.resetPasswordEmailCode.verifyCode.mockImplementation(async () => {
    signIn.status = 'needs_new_password'
    return work()
  })
  show()
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )
  expect(document.title).toBe('Sign in | CoreLive Dashboard')

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Forgot password?' }),
  )
  const field = await screen.findByLabelText('Code with 6 digits')

  // Assert
  expect(document.title).toBe('Check your email | CoreLive Dashboard')

  // Act: Next.js writes the title of the page late.
  document.title = 'Sign in | CoreLive Dashboard'

  // Assert
  await vi.waitFor(() =>
    expect(document.title).toBe('Check your email | CoreLive Dashboard'),
  )

  // Act
  await userEvent.type(field, '424242')
  await screen.findByLabelText('New password')

  // Assert
  expect(document.title).toBe('Set a new password | CoreLive Dashboard')

  // Act
  window.history.replaceState(null, '', '/login')
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))

  // Assert
  expect(document.title).toBe('Sign in | CoreLive Dashboard')
})

// Value: protects=the code is looked for in the right mailbox; fails_when=the sentence names what stands in the field when the answer comes; no_claim=where the service sends it.
test('the address of the code is the one that was sent, and not a later one', async () => {
  // Arrange
  const answer = Promise.withResolvers<typeof WORKED>()
  signIn.password.mockImplementation(async () => {
    await answer.promise
    signIn.status = 'needs_client_trust'
    return work()
  })
  show()
  await enter('hana@example.com', 'my secret words')

  // Act
  const field = screen.getByLabelText('Email address or username')
  await userEvent.clear(field)
  await userEvent.type(field, 'other@example.com')
  answer.resolve(WORKED)

  // Assert
  expect(await screen.findByText('hana@example.com')).toBeVisible()
  expect(screen.queryByText('other@example.com')).toBeNull()
})

test('a code that was sent at last stays sent after Back and Forward', async () => {
  // Arrange
  signIn.password.mockImplementation(async () => {
    signIn.status = 'needs_client_trust'
    return work()
  })
  signIn.mfa.sendEmailCode.mockImplementationOnce(async () =>
    Promise.resolve(WORKED),
  )
  show()
  await enter('hana@example.com', 'my secret words')
  await userEvent.click(
    await screen.findByRole('button', { name: 'Send a code' }),
  )
  await screen.findByRole('heading', { name: 'Check your email' })

  // Act
  window.history.replaceState(null, '', '/login')
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
  window.history.replaceState(null, '', '/login#next')
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))

  // Assert
  expect(
    screen.getByRole('heading', { name: 'Check your email' }),
  ).toBeVisible()
})

// Value: protects=the next password is typed once; fails_when=new letters are added behind the refused ones, which nobody sees; no_claim=a password that only breaks a rule.
test('typing replaces a refused password', async () => {
  // Arrange
  signIn.password.mockResolvedValue(
    refuse('form_password_incorrect', 'password'),
  )
  show()
  await enter('hana@example.com', 'wrong words')

  // Act
  await userEvent.keyboard('right words')

  // Assert
  expect(screen.getByLabelText('Password')).toHaveValue('right words')
})

// Value: protects=a right password or code is never called wrong; fails_when=the answer got lost, and the refusal of the next press stands there as a mistake of the person; no_claim=what the new page shows.
test.each(['session_exists', 'verification_not_sent'])(
  'a press that Clerk refuses with %s, because it is further already, loads the page anew',
  async (code) => {
    // Arrange
    const reload = vi
      .spyOn(window.location, 'reload')
      .mockImplementation(() => undefined)
    signIn.password.mockResolvedValue(refuse(code, ''))
    show()

    // Act
    await enter('hana@example.com', 'my secret words')

    // Assert
    expect(reload).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/That did not work/)).toBeNull()
    reload.mockRestore()
  },
)

// Value: protects=a lost request is never taken for an answer; fails_when=a press before the script of Clerk is there compares its stand-in with the real object, and goes on without an answer; no_claim=how the script loads.
test('a press before the sign-in service has loaded waits for it, and still notices a lost request', async () => {
  // Arrange: until then every look at the sign-in gets another stand-in.
  service.isLoaded = false
  const real = signIn.firstFactorVerification
  const look = vi
    .spyOn(signIn, 'firstFactorVerification', 'get')
    .mockImplementation(() => (service.isLoaded ? real : { ...real }))
  signIn.password.mockImplementation(async () => Promise.resolve(WORKED))
  const page = show()

  // Act
  await enter('hana@example.com', 'my secret words')

  // Assert
  expect(signIn.password).not.toHaveBeenCalled()

  // Act
  service.isLoaded = true
  page.rerender(form())

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'There was no answer.',
  )
  expect(signIn.password).toHaveBeenCalledTimes(1)
  look.mockRestore()
})

// Value: protects=a press gets an honest answer at once; fails_when=it turns for half a minute although the browser has refused the script; no_claim=why the script was refused.
test('a press on a service that is known to be missing is answered at once', async () => {
  // Arrange
  service.isLoaded = false
  show()
  const script = document.createElement('script')
  script.src = 'https://clerk.example.com/npm/@clerk/clerk-js'
  document.body.append(script)
  act(() => void script.dispatchEvent(new Event('error')))

  // Act
  await enter('hana@example.com', 'my secret words')

  // Assert
  expect(screen.getByRole('button', { name: 'Sign in' })).toHaveAttribute(
    'aria-busy',
    'false',
  )
  expect(
    screen.getByText(
      'The sign-in service did not load. Press “Reload the page” first.',
    ),
  ).toBeVisible()
  expect(signIn.password).not.toHaveBeenCalled()
  script.remove()
})

/** Goes to the code from the email, without a password. */
async function askForCode(): Promise<void> {
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }))
  await screen.findByRole('heading', { name: 'Check your email' })
}

// Value: protects=whoever goes back stays there; fails_when=a code that was asked for before Back arrives late and takes the person away from the address they correct; no_claim=whether the code is sent.
test('an answer that comes after Back changes nothing any more', async () => {
  // Arrange
  show()
  await askForCode()
  await userEvent.type(screen.getByLabelText('Code with 6 digits'), '111111')
  const late = Promise.withResolvers<typeof WORKED>()
  signIn.emailCode.verifyCode.mockResolvedValue(
    refuse('form_code_incorrect', 'code'),
  )
  signIn.emailCode.sendCode.mockImplementation(async () => {
    await late.promise
    return work()
  })
  await userEvent.click(screen.getByRole('button', { name: 'Send a new code' }))

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Back to the sign-in' }),
  )
  window.history.replaceState(null, '', '/login')
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
  late.resolve(WORKED)
  await act(async () => Promise.resolve())

  // Assert
  expect(screen.getByLabelText('Email address or username')).toBeVisible()
  expect(screen.queryByLabelText('Code with 6 digits')).toBeNull()
})

test('Forward finds the code again after a reload of the first step', async () => {
  // Arrange: this page has never shown the code.
  signIn.status = 'needs_first_factor'
  signIn.identifier = 'hana@example.com'
  signIn.firstFactorVerification = {
    error: null,
    strategy: 'email_code',
    status: 'unverified',
  }
  show()
  expect(screen.getByLabelText('Password')).toBeVisible()

  // Act
  window.history.replaceState(null, '', '/login#next')
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'Check your email' }),
  ).toBeVisible()
  signIn.identifier = null
})

// Value: protects=the Mac app and a shared link get the person where they wanted; fails_when=the sign of a later step takes the place of the next page, which Clerk's links keep behind the `#`; no_claim=who makes such a link.
test('the next page behind the # survives the later steps', async () => {
  // Arrange
  window.history.replaceState(null, '', '/login#/?redirect_url=%2Fexp')
  show('/exp')

  // Act
  await askForCode()

  // Assert
  expect(window.location.search).toBe('?redirect_url=%2Fexp')
  expect(window.location.hash).toBe('#next')
  window.history.replaceState(null, '', '/login')
})

test('a code that is corrected while it is checked is checked next, and not called wrong', async () => {
  // Arrange
  const first = Promise.withResolvers<unknown>()
  signIn.emailCode.verifyCode
    .mockReturnValueOnce(first.promise)
    .mockImplementationOnce(async () => {
      signIn.status = 'complete'
      return work()
    })
  show()
  await askForCode()
  const field = screen.getByLabelText('Code with 6 digits')
  await userEvent.type(field, '111111')

  // Act
  fireEvent.input(field, { target: { value: '424242' } })
  first.resolve(refuse('form_code_incorrect', 'code'))

  // Assert
  await vi.waitFor(() => expect(onDone).toHaveBeenCalledWith('/home'))
  expect(signIn.emailCode.verifyCode).toHaveBeenLastCalledWith({
    code: '424242',
  })
})

// Value: protects=nobody has another password than the one they know; fails_when=the service takes the first password after the person has given up and typed a second one; no_claim=which one the service has.
test('a new password without an answer leaves no field, and says what to try', async () => {
  // Arrange
  signIn.resetPasswordEmailCode.verifyCode.mockImplementation(async () => {
    signIn.status = 'needs_new_password'
    return work()
  })
  show()
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )
  await userEvent.click(
    screen.getByRole('button', { name: 'Forgot password?' }),
  )
  await userEvent.type(
    await screen.findByLabelText('Code with 6 digits'),
    '424242',
  )
  const field = await screen.findByLabelText('New password')
  signIn.resetPasswordEmailCode.submitPassword.mockReturnValue(
    new Promise(() => undefined),
  )
  vi.useFakeTimers()
  fireEvent.input(field, { target: { value: 'my new secret words' } })

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Save and sign in' }))
  await act(async () => vi.advanceTimersByTimeAsync(6_000))

  // Assert
  expect(screen.getByText('This takes longer than usual.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Stop waiting' })).toBeNull()

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(24_000))

  // Assert
  expect(
    screen.getByRole('heading', {
      name: 'We cannot tell whether your new password is saved',
    }),
  ).toBeVisible()
  expect(screen.queryByLabelText('New password')).toBeNull()
  expect(
    screen.getByRole('button', { name: 'Back to the sign-in' }),
  ).toBeVisible()
})

// Value: protects=the code is looked for in the right mailbox; fails_when=an account has two addresses, and the page names the one that the service does not take; no_claim=how the service sorts them.
test.each([
  // A sign-in by code goes to the typed address, when the account has it.
  ['Email me a code', 'email_code', 'hana@example.com', 'hana@example.com'],
  ['Email me a code', 'email_code', 'h***@e******.com', 'a•••@work.com'],
  // The code for a new password goes to the first one.
  [
    'Forgot password?',
    'reset_password_email_code',
    'hana@example.com',
    'a•••@work.com',
  ],
])(
  'with two addresses "%s" names the right one (%s, %s)',
  async (button, strategy, second, named) => {
    // Arrange
    const only = signIn.supportedFirstFactors
    signIn.supportedFirstFactors = [
      { strategy, safeIdentifier: 'a****@work.com' },
      { strategy, safeIdentifier: second },
    ]
    show()
    await userEvent.type(
      screen.getByLabelText('Email address or username'),
      'hana@example.com',
    )

    // Act
    await userEvent.click(screen.getByRole('button', { name: button }))

    // Assert
    expect(await screen.findByText(named)).toBeVisible()
    signIn.supportedFirstFactors = only
  },
)

// Value: protects=whoever stops or goes back sends nothing more; fails_when=a code that was corrected meanwhile is sent after that; no_claim=the first code.
test('a corrected code is not sent after “Stop waiting”', async () => {
  // Arrange
  signIn.emailCode.verifyCode.mockReturnValue(new Promise(() => undefined))
  show()
  await askForCode()
  vi.useFakeTimers()
  const field = screen.getByLabelText('Code with 6 digits')
  fireEvent.input(field, { target: { value: '111111' } })
  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  fireEvent.input(field, { target: { value: '424242' } })

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Stop waiting' }))
  await act(async () => vi.advanceTimersByTimeAsync(0))

  // Assert
  expect(signIn.emailCode.verifyCode).toHaveBeenCalledExactlyOnceWith({
    code: '111111',
  })
})

/** Plays the buttons Back and Forward of the browser. */
function travel(direction: 'Back' | 'Forward'): void {
  window.history.replaceState(
    null,
    '',
    direction === 'Back' ? '/login' : '/login#next',
  )
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
}

// Value: protects=the code that somebody reads in the mail is the one that works; fails_when=a code that left after Back is forgotten, so that a third one can be sent at once and the second one stops working; no_claim=which code the service takes.
test('a new code that is on its way when somebody goes back counts as sent', async () => {
  // Arrange: the half minute after the first code is over.
  show()
  await askForCode()
  vi.useFakeTimers()
  travel('Back')
  vi.setSystemTime(Date.now() + 60_000)
  travel('Forward')
  const late = Promise.withResolvers<undefined>()
  signIn.emailCode.sendCode.mockImplementation(async () => {
    await late.promise
    return work()
  })
  fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }))

  // Act
  travel('Back')
  late.resolve(undefined)
  await act(async () => vi.advanceTimersByTimeAsync(0))
  travel('Forward')

  // Assert
  expect(screen.getByText('in 30 s')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }))
  expect(signIn.emailCode.sendCode).toHaveBeenCalledTimes(2)
})

// Value: protects=nobody hears something false about the account that stands in the field; fails_when=the answer about the address before is said about the next one, or takes the keyboard away from somebody who types; no_claim=an answer that comes before the correction.
test.each([
  [
    'Forgot password?',
    () =>
      signIn.resetPasswordEmailCode.sendCode.mockResolvedValue({
        error: new ClerkRuntimeError('No such factor', {
          code: 'factor_not_found',
        }),
      }),
  ],
  [
    'Sign in',
    () =>
      signIn.password.mockResolvedValue(
        refuse('form_password_incorrect', 'password'),
      ),
  ],
  [
    'Sign in',
    () =>
      signIn.password.mockResolvedValue(
        refuse('form_identifier_not_found', 'identifier'),
      ),
  ],
  [
    'Sign in',
    () => signIn.password.mockResolvedValue(refuse('user_locked', '')),
  ],
])(
  'a refusal of one address is not said about another one that is typed meanwhile ("%s")',
  async (button, answer) => {
    // Arrange
    answer()
    const call =
      button === 'Sign in'
        ? signIn.password
        : signIn.resetPasswordEmailCode.sendCode
    const refusal: unknown = await call()
    call.mockClear()
    const late = Promise.withResolvers<unknown>()
    call.mockReturnValue(late.promise)
    show()
    const field = screen.getByLabelText('Email address or username')
    await userEvent.type(field, 'hana@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'some words')
    await userEvent.click(screen.getByRole('button', { name: button }))

    // Act
    await userEvent.clear(field)
    await userEvent.type(field, 'other@example.com')
    await act(async () => Promise.resolve(late.resolve(refusal)))

    // Assert
    expect(screen.queryByRole('alert')).toBeNull()
    expect(field).toBeValid()
    expect(screen.getByLabelText('Password')).toBeValid()
    expect(field).toHaveFocus()
    expect(screen.getByRole('button', { name: button })).toBeVisible()
  },
)

// Value: protects=a press never ends in silence; fails_when=a lost connection is hidden because somebody has typed meanwhile; no_claim=what is wrong with the connection.
test('a lost connection is said, whatever is typed meanwhile', async () => {
  // Arrange
  const late = Promise.withResolvers<unknown>()
  signIn.password.mockReturnValue(late.promise)
  show()
  await enter('hana@example.com', 'my secret words')

  // Act
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    '.au',
  )
  await act(async () =>
    Promise.resolve(late.resolve({ error: new TypeError('Failed to fetch') })),
  )

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'There was no answer. Check your connection, then try again.',
  )
})

// Value: protects=somebody without a mouse goes on from where they pressed; fails_when=the button in a message goes away with the message, and the keyboard starts again at the top of the page; no_claim=what a screen reader says.
test.each([
  [
    'get a code by email',
    refuse('strategy_for_user_invalid', ''),
    'Sending a code…',
  ],
  [
    'set a new one',
    refuse('form_password_incorrect', 'password'),
    'Sending a code…',
  ],
])(
  'after “%s” in a message the keyboard is at the button that waits',
  async (inMessage, refusal, waits) => {
    // Arrange
    signIn.password.mockResolvedValue(refusal)
    signIn.create.mockReturnValue(new Promise(() => undefined))
    show()
    await enter('hana@example.com', 'some words')
    const button = await screen.findByRole('button', { name: inMessage })

    // Act
    button.focus()
    await userEvent.keyboard('{Enter}')

    // Assert
    expect(screen.getByRole('button', { name: waits })).toHaveFocus()
  },
)

// Value: protects=nobody types a code that can no longer work; fails_when=Forward shows the code of a sign-in that another press has ended; no_claim=a code that is too old.
test('Forward does not return to the code of an earlier sign-in', async () => {
  // Arrange
  show()
  await askForCode()
  travel('Back')
  signIn.resetPasswordEmailCode.sendCode.mockResolvedValue({
    error: new ClerkRuntimeError('No such factor', {
      code: 'factor_not_found',
    }),
  })
  const field = screen.getByLabelText('Email address or username')
  await userEvent.clear(field)
  await userEvent.type(field, 'other@example.com')
  await userEvent.click(
    screen.getByRole('button', { name: 'Forgot password?' }),
  )

  // Act
  travel('Forward')

  // Assert
  expect(screen.queryByLabelText('Code with 6 digits')).toBeNull()
  expect(screen.getByLabelText('Email address or username')).toHaveValue(
    'other@example.com',
  )
  expect(window.location.hash).toBe('')
})

// Value: protects=a wrong password after a code is no dead end; fails_when=Forward shows the code again, although Clerk has begun another sign-in and keeps the old one only in an object that the page got before; no_claim=a code that is too old.
test('Forward does not return to a code after a wrong password', async () => {
  // Arrange
  signIn.emailCode.sendCode.mockImplementation(async () => {
    signIn.status = 'needs_first_factor'
    signIn.identifier = 'hana@example.com'
    signIn.firstFactorVerification = {
      error: null,
      strategy: 'email_code',
      status: 'unverified',
    }
    return Promise.resolve(WORKED)
  })
  show()
  await askForCode()
  travel('Back')
  signIn.password.mockImplementation(async () => {
    service.next = {
      ...signIn,
      id: signIn.id + 1,
      firstFactorVerification: { error: null, strategy: null, status: null },
    }
    return Promise.resolve(refuse('form_password_incorrect', 'password'))
  })
  await userEvent.type(screen.getByLabelText('Password'), 'wrong words')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(screen.getByLabelText('Password')).toBeInvalid()

  // Act
  travel('Forward')

  // Assert
  expect(screen.queryByLabelText('Code with 6 digits')).toBeNull()
  expect(screen.getByLabelText('Password')).toBeVisible()
  expect(window.location.hash).toBe('')
  signIn.identifier = null
})

// Value: protects=whoever goes back stays there; fails_when=Back is undone while the last step of a sign-in is under way; no_claim=whether the session is made.
test('Back stays back while the last step is under way', async () => {
  // Arrange
  signIn.emailCode.verifyCode.mockImplementation(async () => {
    signIn.status = 'complete'
    return work()
  })
  signIn.finalize.mockReturnValue(new Promise(() => undefined))
  show()
  await askForCode()
  await userEvent.type(screen.getByLabelText('Code with 6 digits'), '424242')

  // Act
  travel('Back')
  await act(async () => Promise.resolve())

  // Assert
  expect(screen.getByLabelText('Email address or username')).toBeVisible()
  expect(window.location.hash).toBe('')
})

// Value: protects=the code that somebody reads in the mail is the one that works; fails_when=after "Stop waiting" one more code can be sent at once, and the one that is on its way stops working; no_claim=which code the service takes.
test('after “Stop waiting” the next code can come half a minute after the press', async () => {
  // Arrange: a refused code lets the next one come at once.
  signIn.emailCode.verifyCode.mockResolvedValue(
    refuse('form_code_incorrect', 'code'),
  )
  show()
  await askForCode()
  await userEvent.type(screen.getByLabelText('Code with 6 digits'), '111111')
  signIn.emailCode.sendCode.mockReturnValue(new Promise(() => undefined))
  vi.useFakeTimers()
  fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }))
  await act(async () => vi.advanceTimersByTimeAsync(5_000))

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Stop waiting' }))
  await act(async () => vi.advanceTimersByTimeAsync(0))

  // Assert
  expect(screen.getByText('in 25 s')).toBeVisible()
})

// Value: protects=the page never says that a code left for an address that got none; fails_when=the late answer about one sign-in changes the step of the next one; no_claim=an answer that comes in time.
test('a late answer about one address says nothing about the code of the next one', async () => {
  // Arrange: a new code for the first address is on its way.
  signIn.emailCode.verifyCode.mockResolvedValue(
    refuse('form_code_incorrect', 'code'),
  )
  show()
  await askForCode()
  await userEvent.type(screen.getByLabelText('Code with 6 digits'), '111111')
  const late = Promise.withResolvers<undefined>()
  signIn.emailCode.sendCode.mockImplementation(async () => {
    await late.promise
    return work()
  })
  await userEvent.click(screen.getByRole('button', { name: 'Send a new code' }))
  travel('Back')
  // The next sign-in needs a code too, and the service refuses to send it.
  signIn.password.mockImplementation(async () => {
    signIn.status = 'needs_client_trust'
    return begin()
  })
  signIn.mfa.sendEmailCode.mockResolvedValue(refuse('too_many_requests', ''))
  await userEvent.type(screen.getByLabelText('Password'), 'my secret words')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  await screen.findByRole('heading', { name: 'No code was sent yet' })

  // Act
  await act(async () => Promise.resolve(late.resolve(undefined)))

  // Assert
  expect(
    screen.getByRole('heading', { name: 'No code was sent yet' }),
  ).toBeVisible()
  expect(screen.queryByText(/We sent a (new )?code/)).toBeNull()
})

// Value: protects=a code that was taken is not asked for again; fails_when=Forward shows the step that somebody left, although the sign-in has gone on since then; no_claim=why the last step got lost.
test('Forward goes on where the sign-in has got to, and not to a code that is used', async () => {
  // Arrange
  signIn.emailCode.verifyCode.mockImplementation(async () => {
    signIn.status = 'complete'
    return work()
  })
  signIn.finalize.mockReturnValue(new Promise(() => undefined))
  show()
  await askForCode()
  await userEvent.type(screen.getByLabelText('Code with 6 digits'), '424242')
  travel('Back')
  // The two buttons come one after the other, and the page hears of the first one before.
  await act(async () => Promise.resolve())

  // Act
  travel('Forward')

  // Assert
  expect(
    screen.getByRole('heading', { name: 'Your code is right' }),
  ).toBeVisible()
  expect(screen.queryByLabelText('Code with 6 digits')).toBeNull()
})

// Value: protects=a wrong code costs one try; fails_when=somebody clicks into the field with the refused code and types on, and the page sends the refused one again; no_claim=how many tries the service gives.
test('typing after a click into a refused code replaces it', async () => {
  // Arrange
  signIn.emailCode.verifyCode.mockResolvedValue(
    refuse('form_code_incorrect', 'code'),
  )
  show()
  await askForCode()
  const user = userEvent.setup()
  const field = screen.getByLabelText('Code with 6 digits')
  await user.type(field, '111111')

  // Act
  await user.click(field)
  await user.keyboard('2')

  // Assert
  expect(field).toHaveValue('2')
  expect(signIn.emailCode.verifyCode).toHaveBeenCalledTimes(1)
})

// Value: protects=a press never ends in silence; fails_when=somebody deletes a digit while the code is checked, and the lost connection is not said; no_claim=a refusal of the code that is gone.
test('a lost connection is said, although the code is being changed', async () => {
  // Arrange
  const late = Promise.withResolvers<unknown>()
  signIn.emailCode.verifyCode.mockReturnValue(late.promise)
  show()
  await askForCode()
  const field = screen.getByLabelText('Code with 6 digits')
  await userEvent.type(field, '111111')

  // Act
  fireEvent.input(field, { target: { value: '4242' } })
  await act(async () =>
    Promise.resolve(late.resolve({ error: new TypeError('Failed to fetch') })),
  )

  // Assert
  expect(
    await screen.findByText(
      'There was no answer. Check your connection, then try again.',
    ),
  ).toBeVisible()
  expect(field).toHaveValue('4242')
})

// Value: protects=a refusal is about the password that was sent; fails_when=a password that differs by a space from the sent one is called wrong before it is tried; no_claim=an answer that comes before the correction.
test('a password that gets one more space during the wait is another one', async () => {
  // Arrange
  const late = Promise.withResolvers<unknown>()
  signIn.password.mockReturnValue(late.promise)
  show()
  await enter('hana@example.com', 'my secret words')

  // Act
  await userEvent.type(screen.getByLabelText('Password'), ' ')
  await act(async () =>
    Promise.resolve(
      late.resolve(refuse('form_password_incorrect', 'password')),
    ),
  )

  // Assert
  expect(screen.getByLabelText('Password')).toBeValid()
})

// Value: protects=a press never ends in silence; fails_when=a refusal that still holds is hidden, because something was typed that the service never saw or that changes nothing about it; no_claim=an answer that comes before the typing.
test.each([
  [
    'a space after the address',
    'Email address or username',
    ' ',
    refuse('form_password_incorrect', 'password'),
    'Wrong password. Try again, or set a new one',
  ],
  // Clerk keeps addresses in small letters.
  [
    'a capital letter in the address',
    'Email address or username',
    '{Backspace}M',
    refuse('form_password_incorrect', 'password'),
    'Wrong password. Try again, or set a new one',
  ],
  [
    'another password for an account that has none',
    'Password',
    'x',
    refuse('strategy_for_user_invalid', 'password'),
    'This account has no password, because it was made with Google. Continue with Google, or get a code by email',
  ],
])(
  'a refusal that still holds is said after %s',
  async (_, label, typed, refusal, sentence) => {
    // Arrange
    const late = Promise.withResolvers<unknown>()
    signIn.password.mockReturnValue(late.promise)
    show()
    await enter('hana@example.com', 'some words')

    // Act
    await userEvent.type(screen.getByLabelText(label), typed)
    await act(async () => Promise.resolve(late.resolve(refusal)))

    // Assert
    expect(
      screen.getByText(/Wrong password|has no password/),
    ).toHaveTextContent(sentence)
  },
)

// Value: protects=a refusal is about the account in the field; fails_when="Wrong password" stays below the password of another account; no_claim=whether that password is right.
test('another address takes the refusal of the password away', async () => {
  // Arrange
  signIn.password.mockResolvedValue(
    refuse('form_password_incorrect', 'password'),
  )
  show()
  await enter('hana@example.com', 'some words')
  expect(screen.getByLabelText('Password')).toBeInvalid()

  // Act
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    '.au',
  )

  // Assert
  expect(screen.getByLabelText('Password')).toBeValid()
})

// Value: protects=the next new password is typed once; fails_when=the refusal of the one before stands at it, and marks it so that the next key deletes it; no_claim=what the service refuses.
test('a refusal of a new password is not said about the one that is typed meanwhile', async () => {
  // Arrange
  signIn.resetPasswordEmailCode.verifyCode.mockImplementation(async () => {
    signIn.status = 'needs_new_password'
    return work()
  })
  const late = Promise.withResolvers<unknown>()
  signIn.resetPasswordEmailCode.submitPassword.mockReturnValue(late.promise)
  show()
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )
  await userEvent.click(
    screen.getByRole('button', { name: 'Forgot password?' }),
  )
  await userEvent.type(
    await screen.findByLabelText('Code with 6 digits'),
    '424242',
  )
  const field = await screen.findByLabelText('New password')
  await userEvent.type(field, 'password1')
  await userEvent.click(
    screen.getByRole('button', { name: 'Save and sign in' }),
  )

  // Act
  await userEvent.type(field, ' of mine')
  await act(async () =>
    Promise.resolve(late.resolve(refuse('form_password_pwned', 'password'))),
  )
  await userEvent.keyboard('!')

  // Assert
  expect(field).toBeValid()
  expect(field).toHaveValue('password1 of mine!')
})

// Value: protects=the code is looked for in the right mailbox; fails_when=the address is typed with a capital letter, and the page names the other address of the account; no_claim=how the service sorts them.
test('a typed address with capital letters is found among two addresses', async () => {
  // Arrange: Clerk keeps them in small letters, and sends the code to the typed one.
  const only = signIn.supportedFirstFactors
  signIn.supportedFirstFactors = [
    { strategy: 'email_code', safeIdentifier: 'a****@work.com' },
    { strategy: 'email_code', safeIdentifier: 'hana@example.com' },
  ]
  show()
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'Hana@Example.com',
  )

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }))

  // Assert
  expect(await screen.findByText('Hana@Example.com')).toBeVisible()
  signIn.supportedFirstFactors = only
})

// Value: protects=what is missing stays named until it is there; fails_when=typing the address takes "Type your password." away; no_claim=refusals of the service.
test('typing the address leaves the empty password named', async () => {
  // Arrange
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

  // Act
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana_k',
  )

  // Assert
  expect(screen.getByText('Type your password.')).toBeVisible()
  expect(screen.queryByText('Type your email address or username.')).toBeNull()
})

// Value: protects=nobody types a code that is about to stop working; fails_when=Forward shows the old code while another sign-in is under way, whose answer ends it; no_claim=a stopped request.
test('Forward changes nothing while another sign-in is under way', async () => {
  // Arrange
  show()
  await askForCode()
  travel('Back')
  const late = Promise.withResolvers<unknown>()
  signIn.password.mockReturnValue(late.promise)
  await userEvent.type(screen.getByLabelText('Password'), 'wrong words')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

  // Act
  travel('Forward')

  // Assert
  expect(screen.queryByLabelText('Code with 6 digits')).toBeNull()
  expect(screen.getByRole('button', { name: 'Sign in' })).toHaveAttribute(
    'aria-busy',
    'true',
  )

  // Act
  await act(async () =>
    Promise.resolve(
      late.resolve(refuse('form_password_incorrect', 'password')),
    ),
  )

  // Assert
  expect(screen.getByLabelText('Password')).toBeInvalid()
})

/** Gets a code, has it refused, and presses "Send a new code", which {@link late} answers.
 * @returns The field of the code.
 */
async function askForNewCode(
  late: PromiseWithResolvers<undefined>,
): Promise<HTMLElement> {
  signIn.emailCode.verifyCode.mockResolvedValue(
    refuse('form_code_incorrect', 'code'),
  )
  show()
  await askForCode()
  const field = screen.getByLabelText('Code with 6 digits')
  await userEvent.type(field, '111111')
  signIn.emailCode.sendCode.mockImplementationOnce(async () => {
    await late.promise
    return work()
  })
  vi.useFakeTimers()
  fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }))
  return field
}

// Value: protects=a press never ends in silence; fails_when=the late answer to a stopped sending takes away why the code could not be checked; no_claim=the connection.
test('a late answer to a stopped sending leaves the message of a later press', async () => {
  // Arrange: the email is faster than the answer.
  const late = Promise.withResolvers<undefined>()
  const field = await askForNewCode(late)
  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  fireEvent.click(screen.getByRole('button', { name: 'Stop waiting' }))
  await act(async () => vi.advanceTimersByTimeAsync(0))
  signIn.emailCode.verifyCode.mockResolvedValue({
    error: new TypeError('Failed to fetch'),
  })
  fireEvent.input(field, { target: { value: '424242' } })
  await act(async () => vi.advanceTimersByTimeAsync(0))

  // Act
  late.resolve(undefined)
  await act(async () => vi.advanceTimersByTimeAsync(0))

  // Assert
  expect(
    screen.getByText(
      'There was no answer. Check your connection, then try again.',
    ),
  ).toBeVisible()
  expect(screen.getByText('in 25 s')).toBeVisible()
})

// Value: protects=somebody whose code was refused gets the next one; fails_when=Back and Forward bring the half minute back; no_claim=how often the service allows it.
test('after a refused code the next one can come at once, also after Back and Forward', async () => {
  // Arrange
  signIn.emailCode.verifyCode.mockResolvedValue(
    refuse('form_code_incorrect', 'code'),
  )
  show()
  await askForCode()
  await userEvent.type(screen.getByLabelText('Code with 6 digits'), '111111')

  // Act
  travel('Back')
  travel('Forward')

  // Assert
  expect(
    screen.getByRole('button', { name: 'Send a new code' }),
  ).toHaveAttribute('aria-disabled', 'false')
})

// Value: protects=a pasted code is checked as it stands in the mail; fails_when=it is put behind digits that stand there already, and the page checks a mixture; no_claim=what a phone fills in by itself.
test('a pasted code takes the place of what stands in the field', async () => {
  // Arrange
  signIn.emailCode.verifyCode.mockResolvedValue(
    refuse('form_code_incorrect', 'code'),
  )
  show()
  await askForCode()
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Code with 6 digits'), '12')

  // Act
  await user.paste('Your code: 345 678')

  // Assert
  expect(signIn.emailCode.verifyCode).toHaveBeenCalledExactlyOnceWith({
    code: '345678',
  })
})

// Value: protects=digits that somebody has typed stay; fails_when=a click into an unfinished code, or into a refused one to correct a digit, marks all of it; no_claim=the caret on a phone.
test('a click into the code marks nothing', async () => {
  // Arrange
  show()
  await askForCode()
  const user = userEvent.setup()
  const field = screen.getByLabelText('Code with 6 digits')
  await user.type(field, '123{Enter}')
  expect(screen.getByText('Type all 6 digits of the code.')).toBeVisible()

  // Act
  await user.click(field)
  await user.keyboard('456')

  // Assert
  expect(signIn.emailCode.verifyCode).toHaveBeenCalledExactlyOnceWith({
    code: '123456',
  })
})

// Value: protects=a mail that is pasted once more is read as before; fails_when=the year or the minutes in it are taken for the code, because the refused one is skipped; no_claim=whether the code works by now.
test('a mail with a refused code still gives that code', async () => {
  // Arrange
  signIn.emailCode.verifyCode.mockResolvedValue(
    refuse('form_code_incorrect', 'code'),
  )
  show()
  await askForCode()
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Code with 6 digits'), '123456')

  // Act
  await user.paste('123456 expires in 10 minutes')

  // Assert
  expect(signIn.emailCode.verifyCode).toHaveBeenLastCalledWith({
    code: '123456',
  })
  expect(screen.getByLabelText('Code with 6 digits')).toHaveValue('123456')
})

// Value: protects=a code that was taken is not asked for again; fails_when=a late answer to an older request makes Clerk's own object look as if the code were still missing, and Forward believes it; no_claim=what Clerk shows after a reload.
test('Forward returns to the new password, also when an older answer came late', async () => {
  // Arrange
  signIn.resetPasswordEmailCode.verifyCode.mockImplementation(async () => {
    signIn.status = 'needs_new_password'
    return work()
  })
  show()
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )
  await userEvent.click(
    screen.getByRole('button', { name: 'Forgot password?' }),
  )
  await userEvent.type(
    await screen.findByLabelText('Code with 6 digits'),
    '424242',
  )
  await screen.findByLabelText('New password')
  signIn.status = 'needs_first_factor'
  signIn.firstFactorVerification = {
    error: null,
    strategy: 'reset_password_email_code',
    status: 'unverified',
  }

  // Act
  travel('Back')
  travel('Forward')

  // Assert
  expect(screen.getByLabelText('New password')).toBeVisible()
})

// Value: protects=a press never ends in silence; fails_when=Clerk arrives while a sign-in waits for it, and the page goes to the code of an earlier one; no_claim=how long the script takes.
test('a sign-in that waits for the service is not left for an earlier code', async () => {
  // Arrange: after a reload Clerk still knows a code.
  service.isLoaded = false
  signIn.identifier = 'hana@example.com'
  signIn.status = 'needs_first_factor'
  signIn.firstFactorVerification = {
    error: null,
    strategy: 'email_code',
    status: 'unverified',
  }
  signIn.password.mockResolvedValue(
    refuse('form_password_incorrect', 'password'),
  )
  const { rerender } = show()
  await enter('hana@example.com', 'wrong words')
  travel('Forward')

  // Act
  service.isLoaded = true
  await act(async () => Promise.resolve(rerender(form())))

  // Assert
  await vi.waitFor(() =>
    expect(screen.getByLabelText('Password')).toBeInvalid(),
  )
  signIn.identifier = null
})

// Value: protects=the page says only what it knows; fails_when=a new code whose answer nobody has waited for is called sent; no_claim=whether it arrives.
test('a new code that nobody has waited for is not called sent', async () => {
  // Arrange: one new code is there, and another one is asked for.
  show()
  await askForCode()
  vi.useFakeTimers()
  travel('Back')
  vi.setSystemTime(Date.now() + 60_000)
  travel('Forward')
  fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }))
  await act(async () => vi.advanceTimersByTimeAsync(0))
  const said = 'We sent a new code. Only the newest one works.'
  expect(screen.getByText(said)).toBeVisible()
  for (let second = 1; second <= 30; second += 1)
    await act(async () => vi.advanceTimersByTimeAsync(1_000))
  signIn.emailCode.sendCode.mockReturnValue(new Promise(() => undefined))
  fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }))

  // Act
  travel('Back')
  await act(async () => vi.advanceTimersByTimeAsync(0))
  travel('Forward')

  // Assert
  expect(screen.queryByText(said)).toBeNull()
  expect(screen.getByText(/^The code works for ten minutes/)).toBeVisible()
})

// Value: protects=letters go where somebody types them; fails_when=the refusal of an address takes the keyboard out of the password that is being typed; no_claim=an answer that comes before.
test('a refused address is named without taking the keyboard from the password', async () => {
  // Arrange
  const late = Promise.withResolvers<unknown>()
  signIn.create.mockReturnValue(late.promise)
  show()
  await userEvent.type(
    screen.getByLabelText('Email address or username'),
    'hana@example.com',
  )
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }))
  await userEvent.type(screen.getByLabelText('Password'), 'my')

  // Act
  await act(async () =>
    Promise.resolve(
      late.resolve(refuse('form_identifier_not_found', 'identifier')),
    ),
  )

  // Assert
  expect(screen.getByLabelText('Email address or username')).toBeInvalid()
  expect(screen.getByLabelText('Password')).toHaveFocus()
})

// Value: protects=a code is checked as it was typed; fails_when=the field is tidied before the code is whole, which moves the caret away from the missing digits; no_claim=how a code is written.
test('missing digits can be typed in the middle of a code', async () => {
  // Arrange
  show()
  await askForCode()
  const user = userEvent.setup()
  const field = screen.getByLabelText('Code with 6 digits')
  await user.click(field)
  await user.paste('12--56')

  // Act
  await user.type(field, '34', {
    initialSelectionStart: 3,
    initialSelectionEnd: 3,
  })

  // Assert
  expect(signIn.emailCode.verifyCode).toHaveBeenCalledExactlyOnceWith({
    code: '123456',
  })
})

// Value: protects=digits are read as they stand there; fails_when=a code that was refused and deleted is still left out of what comes after it; no_claim=whether that code works.
test('a refused code that was deleted is not left out of the next paste', async () => {
  // Arrange
  signIn.emailCode.verifyCode.mockResolvedValue(
    refuse('form_code_incorrect', 'code'),
  )
  show()
  await askForCode()
  const user = userEvent.setup()
  const field = screen.getByLabelText('Code with 6 digits')
  await user.type(field, '123456')
  await user.clear(field)

  // Act
  await user.paste('1234567')

  // Assert
  expect(field).toHaveValue('123456')
  expect(signIn.emailCode.verifyCode).toHaveBeenCalledTimes(2)
})

// Value: protects=a small mistake is corrected with one key; fails_when=a digit that is put before a refused code is taken for the next code, and the rest is deleted; no_claim=a digit behind it.
test('a forgotten first digit can be put before a refused code', async () => {
  // Arrange
  signIn.emailCode.verifyCode.mockResolvedValue(
    refuse('form_code_incorrect', 'code'),
  )
  show()
  await askForCode()
  const user = userEvent.setup()
  const field = screen.getByLabelText('Code with 6 digits')
  await user.type(field, '234566')

  // Act
  await user.type(field, '1', {
    initialSelectionStart: 0,
    initialSelectionEnd: 0,
  })

  // Assert
  expect(signIn.emailCode.verifyCode).toHaveBeenLastCalledWith({
    code: '123456',
  })
})

// Value: protects=a press never looks dead; fails_when=the button stops turning while the code for a new browser is sent, and looks switched off; no_claim=how long the service takes.
test('“Sign in” turns until the code for a new browser is sent', async () => {
  // Arrange
  signIn.password.mockImplementation(async () => {
    signIn.status = 'needs_client_trust'
    return begin()
  })
  signIn.mfa.sendEmailCode.mockReturnValue(new Promise(() => undefined))
  show()

  // Act
  await enter('hana@example.com', 'my secret words')

  // Assert
  expect(signIn.mfa.sendEmailCode).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'Sign in' })).toHaveAttribute(
    'aria-busy',
    'true',
  )
})
