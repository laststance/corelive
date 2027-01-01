import { ClerkAPIResponseError } from '@clerk/nextjs/errors'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { SignUpForm } from './SignUpForm'
import { readWaitingNames } from './typedNames'

/** Plays the object of Clerk that holds one sign-up. Each test says what the next call answers. */
const signUp = vi.hoisted(() => ({
  id: 0,
  status: 'missing_requirements',
  emailAddress: null as string | null,
  missingFields: [] as string[],
  create: vi.fn(),
  update: vi.fn(),
  authenticateWithRedirect: vi.fn(),
  finalize: vi.fn(),
  verifications: {
    sendEmailCode: vi.fn(),
    verifyEmailCode: vi.fn(),
    emailAddress: { status: null as string | null },
    externalAccount: { error: null as { code: string } | null },
  },
}))
vi.mock('@clerk/nextjs', () => ({
  useSignUp: () => ({ signUp }),
  useUser: () => ({ isLoaded: true, user: null }),
  useClerk: () => ({ loaded: true, client: { signUp } }),
  ClerkFailed: () => null,
}))

const WORKED = { error: null }
/** Plays an answer that says nothing new: it only puts new objects into the one of Clerk, as each answer does; see
 * `authAnswers.ts`. */
const answerTheSame = async (): Promise<typeof WORKED> => {
  const { verifications } = signUp
  verifications.emailAddress = { ...verifications.emailAddress }
  return Promise.resolve(WORKED)
}
/** Plays an answer that goes on with the sign-up that is open. */
const work = answerTheSame
/** Plays an answer that begins another sign-up. Nothing that belongs to the one before works after it. */
const begin = async (): Promise<typeof WORKED> => {
  signUp.id += 1
  return work()
}
const onDone = vi.fn()
const onLeave = vi.fn()

/** Makes the answer of a server that refuses fields.
 * @example refuse(['form_identifier_exists', 'username']) */
const refuse = (...mistakes: [code: string, param: string][]) => ({
  error: new ClerkAPIResponseError('No', {
    data: mistakes.map(([code, param]) => ({
      code,
      message: 'Words of the server',
      meta: { param_name: param },
    })),
    status: 422,
  }),
})

/** Shows the form, as `/sign-up` does. */
function show({ isAfterGoogle = false } = {}): void {
  render(
    <SignUpForm
      nextPath="/home"
      googleReturn="/sign-up/sso-callback?redirect_url=%2Fhome"
      isAfterGoogle={isAfterGoogle}
      macState={null}
      names={{}}
      signInHref="/login"
      onDone={onDone}
      onLeave={onLeave}
    />,
  )
}

beforeEach(() => {
  signUp.status = 'missing_requirements'
  signUp.missingFields = []
  signUp.emailAddress = null
  signUp.verifications.emailAddress.status = null
  for (const call of [
    signUp.create,
    signUp.update,
    signUp.authenticateWithRedirect,
    signUp.verifications.sendEmailCode,
    signUp.verifications.verifyEmailCode,
  ])
    call.mockReset().mockImplementation(work)
  signUp.create.mockImplementation(begin)
  signUp.finalize
    .mockReset()
    .mockImplementation(
      async ({ navigate }: { navigate: (going: object) => void }) => {
        navigate({ session: {}, decorateUrl: (url: string) => url })
        return Promise.resolve(WORKED)
      },
    )
  onDone.mockReset()
  onLeave.mockReset()
  window.history.replaceState(null, '', '/sign-up')
})
afterEach(() => vi.useRealTimers())

// Value: protects=an account needs an address that belongs to the person; fails_when=the account is finished without the code, or the code goes to another address than the one that is shown; no_claim=the email itself.
test('the account is finished by the code that went to the address', async () => {
  // Arrange
  signUp.verifications.verifyEmailCode.mockImplementation(async () => {
    signUp.status = 'complete'
    return work()
  })
  const user = userEvent.setup()
  show()
  expect(screen.getByText('Step 1 of 2')).toBeVisible()

  // Act: nobody has to think of a username.
  await user.type(screen.getByLabelText('Email address'), 'hana.k@example.com')
  await user.type(screen.getByLabelText('Password'), 'my secret words')
  expect(screen.getByLabelText('Username')).toHaveValue('hana_k')
  await user.click(screen.getByRole('button', { name: 'Continue' }))

  // Assert
  expect(signUp.create).toHaveBeenCalledExactlyOnceWith({
    emailAddress: 'hana.k@example.com',
    username: 'hana_k',
    password: 'my secret words',
  })
  expect(
    await screen.findByRole('heading', { name: 'Check your email' }),
  ).toBeVisible()
  expect(screen.getByText('Step 2 of 2')).toBeVisible()
  expect(screen.getByText('hana.k@example.com')).toBeVisible()
  expect(onDone).not.toHaveBeenCalled()

  // Act
  await user.type(screen.getByLabelText('Code with 6 digits'), '424242')

  // Assert
  expect(signUp.verifications.verifyEmailCode).toHaveBeenCalledExactlyOnceWith({
    code: '424242',
  })
  expect(onDone).toHaveBeenCalledExactlyOnceWith('/home')
})

test('a username of one’s own is never replaced by a suggestion', async () => {
  // Arrange
  const user = userEvent.setup()
  show()

  // Act
  await user.type(screen.getByLabelText('Username'), 'moon')
  await user.type(screen.getByLabelText('Email address'), 'hana.k@example.com')

  // Assert
  expect(screen.getByLabelText('Username')).toHaveValue('moon')
})

test('broken rules are said at their fields, each once, and nothing is sent', async () => {
  // Arrange
  const user = userEvent.setup()
  show()
  await user.type(screen.getByLabelText('Email address'), 'hana@')
  await user.clear(screen.getByLabelText('Username'))
  await user.type(screen.getByLabelText('Username'), 'ab')

  // Act
  await user.click(screen.getByRole('button', { name: 'Continue' }))

  // Assert
  expect(screen.getByLabelText('Email address')).toHaveAccessibleDescription(
    'The part after @ is missing. Example: name@example.com',
  )
  expect(screen.getByLabelText('Username')).toHaveAccessibleDescription(
    'Use 4 or more letters, digits, - or _.',
  )
  expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(
    'Type a password with 8 or more characters.',
  )
  expect(
    screen.getAllByText('Type a password with 8 or more characters.'),
  ).toHaveLength(1)
  expect(screen.getByLabelText('Email address')).toHaveFocus()
  expect(signUp.create).not.toHaveBeenCalled()
})

test('two refused fields are both named, and a taken username gets another one with one press', async () => {
  // Arrange
  signUp.create.mockResolvedValue(
    refuse(
      ['form_identifier_exists', 'username'],
      ['form_password_pwned', 'password'],
    ),
  )
  const user = userEvent.setup()
  show()
  await user.type(screen.getByLabelText('Email address'), 'hana.k@example.com')
  await user.type(screen.getByLabelText('Password'), 'password1')

  // Act
  await user.click(screen.getByRole('button', { name: 'Continue' }))

  // Assert: the keyboard is in the first of them.
  expect(screen.getByLabelText('Username')).toHaveFocus()
  expect(screen.getByText(/Someone else has this username\./)).toBeVisible()
  expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(
    'This password is known as stolen. Choose another.',
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Try hana_k2' }))

  // Assert
  expect(screen.getByLabelText('Username')).toHaveValue('hana_k2')
  expect(screen.queryByText(/Someone else has this username\./)).toBeNull()
  expect(screen.getByLabelText('Password')).toBeInvalid()
})

test('an address that has an account leads to the sign-in', async () => {
  // Arrange
  signUp.create.mockResolvedValue(
    refuse(['form_identifier_exists', 'email_address']),
  )
  const user = userEvent.setup()
  show()
  await user.type(screen.getByLabelText('Email address'), 'hana.k@example.com')
  await user.type(screen.getByLabelText('Password'), 'my secret words')

  // Act
  await user.click(screen.getByRole('button', { name: 'Continue' }))

  // Assert
  expect(screen.getByLabelText('Email address')).toHaveAccessibleDescription(
    'This address already has an account. Sign in instead',
  )
  expect(screen.getByRole('link', { name: 'Sign in instead' })).toHaveAttribute(
    'href',
    '/login',
  )
})

test('a code that did not leave is said, and a new one can be sent at once', async () => {
  // Arrange
  signUp.verifications.sendEmailCode.mockResolvedValueOnce({
    error: new TypeError('Failed to fetch'),
  })
  const user = userEvent.setup()
  show()
  await user.type(screen.getByLabelText('Email address'), 'hana.k@example.com')
  await user.type(screen.getByLabelText('Password'), 'my secret words')

  // Act
  await user.click(screen.getByRole('button', { name: 'Continue' }))

  // Assert
  expect(
    await screen.findByRole('heading', {
      name: 'We cannot tell whether a code was sent',
    }),
  ).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('There was no answer.')

  // Act
  await user.click(screen.getByRole('button', { name: 'Send a code' }))

  // Assert
  expect(await screen.findByText(/^We sent a code to/)).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Send a new code' }),
  ).toHaveAttribute('aria-disabled', 'true')
})

test('after Google only the username is missing', async () => {
  // Arrange
  signUp.missingFields = ['username']
  signUp.emailAddress = 'hana.k@example.com'
  signUp.update.mockImplementation(async () => {
    signUp.status = 'complete'
    return work()
  })
  const user = userEvent.setup()
  show({ isAfterGoogle: true })
  expect(screen.queryByLabelText('Password')).toBeNull()
  expect(screen.queryByRole('button', { name: /Google/ })).toBeNull()

  // Somebody who only wanted to sign in learns that there was no account.
  expect(
    screen.getByText(/It has no CoreLive account yet\./),
  ).toHaveTextContent(
    'Google gave us hana.k@example.com. It has no CoreLive account yet. Choose a username to create one.',
  )

  // Act: the name is suggested here too.
  expect(screen.getByLabelText('Username')).toHaveValue('hana_k')
  await user.click(screen.getByRole('button', { name: 'Create account' }))

  // Assert
  expect(signUp.update).toHaveBeenCalledExactlyOnceWith({ username: 'hana_k' })
  expect(onDone).toHaveBeenCalledExactlyOnceWith('/home')
})

test('the step after Google sends somebody who was not there to the beginning', () => {
  // Act
  show({ isAfterGoogle: true })

  // Assert
  expect(onLeave).toHaveBeenCalledExactlyOnceWith('/sign-up')
})

// Value: protects=nobody waits for an account that was never begun; fails_when=Clerk reports no error for a lost request, and the page goes on to the code; no_claim=how a request gets lost.
test('a sign-up without any answer stays on its first step', async () => {
  // Arrange: no error, and nothing has changed either.
  signUp.create.mockImplementation(async () => Promise.resolve(WORKED))
  const user = userEvent.setup()
  show()
  await user.type(screen.getByLabelText('Email address'), 'hana.k@example.com')
  await user.type(screen.getByLabelText('Password'), 'my secret words')

  // Act
  await user.click(screen.getByRole('button', { name: 'Continue' }))

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'There was no answer. Check your connection, then try again.',
  )
  expect(screen.getByText('Step 1 of 2')).toBeVisible()
  expect(signUp.verifications.sendEmailCode).not.toHaveBeenCalled()
})

test('a reload in the step of the code comes back to that step', () => {
  // Arrange
  window.history.replaceState(null, '', '/sign-up#next')
  signUp.emailAddress = 'hana.k@example.com'
  signUp.verifications.emailAddress.status = 'unverified'

  // Act
  show()

  // Assert
  expect(screen.getByText('Step 2 of 2')).toBeVisible()
  expect(screen.getByText('hana.k@example.com')).toBeVisible()
})

test('a rule gets its check mark as soon as it is kept', async () => {
  // Arrange
  const user = userEvent.setup()
  show()
  const field = screen.getByLabelText('Password')
  expect(field).toHaveAccessibleDescription(
    '8 or more characters. Known stolen ones are refused.',
  )

  // Act
  await user.type(field, 'long enough')

  // Assert
  expect(field).toHaveAccessibleDescription('Done: 8 or more characters.')
})

// Value: protects=a check mark stands only beside what this page knows; fails_when=the form says "Done: You can sign in with it" about a name that somebody else has; no_claim=whether the name is free.
test('the check mark of a username speaks of its letters, and promises nothing about the name', async () => {
  // Arrange
  const user = userEvent.setup()
  show()
  const field = screen.getByLabelText('Username')
  expect(field).toHaveAccessibleDescription(
    '4 or more letters, digits, - or _. You can sign in with it.',
  )

  // Act
  await user.type(field, 'hana_k')

  // Assert
  expect(field).toHaveAccessibleDescription(
    'Done: 4 or more letters, digits, - or _.',
  )
})

/** Types an address and a password, and presses "Continue". */
async function enter(): Promise<void> {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Email address'), 'hana.k@example.com')
  await user.type(screen.getByLabelText('Password'), 'my secret words')
  await user.click(screen.getByRole('button', { name: 'Continue' }))
}

// Value: protects=somebody can always finish an account that they have begun; fails_when=an answer that says the same as the one before counts as none, so the form says "There was no answer" for good; no_claim=the values that Clerk changes.
test('the same data, sent once more after the way back from the code, go on to the code', async () => {
  // Arrange: the sign-up is made, and its code did not leave.
  signUp.verifications.sendEmailCode.mockImplementationOnce(async () =>
    Promise.resolve(WORKED),
  )
  show()
  await enter()
  await screen.findByRole('heading', {
    name: 'We cannot tell whether a code was sent',
  })
  await userEvent.click(
    screen.getByRole('button', { name: 'Change the address' }),
  )

  // Act: Clerk knows all of this already.
  signUp.create.mockImplementation(answerTheSame)
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'Check your email' }),
  ).toBeVisible()
})

// Value: protects=a page never says that a code left when nobody knows; fails_when="Stop waiting" while the code is sent leads to "We sent a code"; no_claim=whether the email comes all the same.
test('a stopped wait for the code stays on the form, and says nothing about a code', async () => {
  // Arrange
  signUp.verifications.sendEmailCode.mockReturnValue(
    new Promise(() => undefined),
  )
  show()
  fireEvent.input(screen.getByLabelText('Email address'), {
    target: { value: 'hana.k@example.com' },
  })
  fireEvent.input(screen.getByLabelText('Password'), {
    target: { value: 'my secret words' },
  })
  vi.useFakeTimers()
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await act(async () => vi.advanceTimersByTimeAsync(5_000))

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Stop waiting' }))
  await act(async () => vi.advanceTimersByTimeAsync(0))

  // Assert
  expect(screen.getByText('Step 1 of 2')).toBeVisible()
  expect(screen.queryByText(/We sent a code/)).toBeNull()
  expect(screen.getByLabelText('Email address')).toHaveValue(
    'hana.k@example.com',
  )
})

/** Fills the form and presses a button. From then on the test moves the time.
 * @returns The pressed button, and the place of Clerk's check, which a test can fill and empty.
 */
function pressAndWait(name: string) {
  show()
  fireEvent.input(screen.getByLabelText('Email address'), {
    target: { value: 'hana.k@example.com' },
  })
  fireEvent.input(screen.getByLabelText('Password'), {
    target: { value: 'my secret words' },
  })
  vi.useFakeTimers()
  const button = screen.getByRole('button', { name })
  fireEvent.click(button)
  // Clerk looks for the place after the press, and it is at the pressed button.
  const place = document.getElementById('clerk-captcha')!
  vi.spyOn(place, 'offsetHeight', 'get').mockImplementation(() =>
    place.firstChild ? 68 : 0,
  )
  const remove = vi.fn(() => place.replaceChildren())
  vi.stubGlobal('turnstile', { remove })
  return {
    button,
    place,
    remove,
    ask: (): void => {
      place.append(document.createElement('div'))
      place.style.minHeight = '68px'
    },
  }
}

// Value: protects=nobody leaves because the page waits for them in silence; fails_when=the check for a person stands there while the button turns, nothing says whose turn it is, or there is no way to stop; no_claim=the check itself.
test.each([
  ['Continue', 'form'],
  ['Continue with Google', 'line for Google'],
])(
  'while the person is asked whether they are one, "%s" does not turn, the %s says whose turn it is, and "Stop" keeps what was typed',
  async (name, where) => {
    // Arrange
    signUp.create.mockReturnValue(new Promise(() => undefined))
    signUp.authenticateWithRedirect.mockReturnValue(
      new Promise(() => undefined),
    )
    const { button, place, remove, ask } = pressAndWait(name)
    expect(button).toHaveAttribute('aria-busy', 'true')

    // Act: the person takes a minute.
    ask()
    await act(async () => vi.advanceTimersByTimeAsync(60_000))

    // Assert
    const news = screen.getByText(
      /^Tick the box above, and it goes on by itself\./,
    )
    expect(news).toHaveTextContent(/Stop$/)
    expect(place.closest('form') === null).toBe(where === 'line for Google')
    expect(news.closest('form') === null).toBe(where === 'line for Google')
    expect(document.querySelectorAll('#clerk-captcha')).toHaveLength(1)
    expect(button).toHaveAttribute('aria-busy', 'false')
    expect(button).toHaveAttribute('aria-disabled', 'true')

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    await act(async () => vi.advanceTimersByTimeAsync(0))

    // Assert: the question is gone with the room that Clerk has made for it.
    expect(
      screen.getByText(`Stopped. Press “${name}” to try again.`),
    ).toBeVisible()
    expect(remove).toHaveBeenCalledExactlyOnceWith('#clerk-captcha')
    expect(place).not.toHaveAttribute('style')
    expect(button).toHaveFocus()
    expect(button).toHaveAttribute('aria-disabled', 'false')
    expect(screen.getByLabelText('Email address')).toHaveValue(
      'hana.k@example.com',
    )
    expect(screen.getByLabelText('Username')).toHaveValue('hana_k')
    expect(screen.getByLabelText('Password')).toHaveValue('my secret words')
    vi.unstubAllGlobals()
  },
)

// Value: protects=the check for a person can be answered; fails_when=its place at the pressed button comes only after Clerk was called, which then takes a check that nobody sees; no_claim=which check Clerk takes.
test.each([
  ['Continue with Google', false],
  ['Continue', true],
])(
  'the place for the check is at “%s” when Clerk is called',
  (name, isInForm) => {
    // Arrange
    const places: (boolean | null)[] = []
    const look = async (): Promise<never> => {
      const place = document.getElementById('clerk-captcha')
      places.push(
        place && !place.hidden ? place.closest('form') !== null : null,
      )
      return new Promise(() => undefined)
    }
    signUp.create.mockImplementation(look)
    signUp.authenticateWithRedirect.mockImplementation(look)

    // Act
    pressAndWait(name)

    // Assert
    expect(places).toEqual([isInForm])
    vi.unstubAllGlobals()
  },
)

test('a question that is answered goes on, and the button turns again', async () => {
  // Arrange
  signUp.create.mockReturnValue(new Promise(() => undefined))
  const { button, place, ask } = pressAndWait('Continue')
  ask()
  await act(async () => vi.advanceTimersByTimeAsync(2_000))
  expect(screen.getByText(/Tick the box above/)).toBeVisible()

  // Act
  place.replaceChildren()
  await act(async () => vi.advanceTimersByTimeAsync(1_000))

  // Assert
  expect(button).toHaveAttribute('aria-busy', 'true')
  expect(screen.queryByText(/Tick the box above/)).toBeNull()
  vi.unstubAllGlobals()
})

// Value: protects=the next press works after somebody has stopped; fails_when=the question of the press before still stands there, and Cloudflare refuses to ask a second one; no_claim=the check itself.
test('a question that came after “Stop waiting” is gone with the next press', async () => {
  // Arrange
  signUp.create.mockReturnValue(new Promise(() => undefined))
  const { button, remove, ask } = pressAndWait('Continue')
  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  fireEvent.click(screen.getByRole('button', { name: 'Stop waiting' }))
  await act(async () => vi.advanceTimersByTimeAsync(0))
  ask()
  expect(remove).not.toHaveBeenCalled()

  // Act
  fireEvent.click(button)
  await act(async () => vi.advanceTimersByTimeAsync(0))

  // Assert
  expect(remove).toHaveBeenCalledExactlyOnceWith('#clerk-captcha')
  expect(signUp.create).toHaveBeenCalledTimes(2)
  vi.unstubAllGlobals()
})

// Value: protects=whoever stops is asked nothing more; fails_when=the check for a person comes late and stands in the form of somebody who has stopped; no_claim=the check itself.
test('a question that comes after “Stop waiting” is not shown', async () => {
  // Arrange
  signUp.create.mockReturnValue(new Promise(() => undefined))
  const { button, place, ask } = pressAndWait('Continue')
  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  expect(place).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Stop waiting' }))
  await act(async () => vi.advanceTimersByTimeAsync(0))

  // Act
  ask()

  // Assert
  expect(place).not.toBeVisible()

  // Act: the next press needs the place again.
  fireEvent.click(button)

  // Assert
  expect(place).toBeVisible()
  vi.unstubAllGlobals()
})

// Value: protects=a refusal is about what stands in the field; fails_when=an address that is corrected during the wait is called taken, or a username that stays is not; no_claim=an answer that comes before the correction.
test('a refusal of an address is not said about the one that is typed meanwhile', async () => {
  // Arrange
  const late = Promise.withResolvers<unknown>()
  signUp.create.mockReturnValue(late.promise)
  show()
  const address = screen.getByLabelText('Email address')
  await userEvent.type(address, 'hana.k@example.com')
  await userEvent.type(screen.getByLabelText('Username'), '_own')
  await userEvent.type(screen.getByLabelText('Password'), 'my secret words')
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))

  // Act
  await userEvent.clear(address)
  await userEvent.type(address, 'hana.k@example.org')
  await act(async () =>
    Promise.resolve(
      late.resolve(
        refuse(
          ['form_identifier_exists', 'email_address'],
          ['form_identifier_exists', 'username'],
        ),
      ),
    ),
  )

  // Assert
  expect(address).toBeValid()
  expect(address).toHaveFocus()
  expect(screen.getByLabelText('Username')).toBeInvalid()
})

// Value: protects=a mistake that somebody is making now is named; fails_when=the late refusal of the address before takes the newer sentence away; no_claim=an answer that comes before the correction.
test('a late refusal keeps what is said about the address that stands there now', async () => {
  // Arrange
  const late = Promise.withResolvers<unknown>()
  signUp.create.mockReturnValue(late.promise)
  show()
  const address = screen.getByLabelText('Email address')
  await userEvent.type(address, 'hana.k@example.com')
  await userEvent.type(screen.getByLabelText('Password'), 'my secret words')
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await userEvent.clear(address)
  await userEvent.type(address, 'hana@')
  await userEvent.tab()
  const said = 'The part after @ is missing. Example: name@example.com'
  expect(screen.getByText(said)).toBeVisible()

  // Act
  await act(async () =>
    Promise.resolve(
      late.resolve(refuse(['form_identifier_exists', 'email_address'])),
    ),
  )

  // Assert
  expect(screen.getByText(said)).toBeVisible()
  expect(screen.queryByText(/already has an account/)).toBeNull()
})

// Value: protects=a username is not called taken before it is tried; fails_when=the address is corrected, the page writes another username, and the refusal of the one before stays at it; no_claim=whether the next one is free.
test('another suggested username loses the refusal of the one before', async () => {
  // Arrange
  signUp.create.mockResolvedValue(
    refuse(['form_identifier_exists', 'username']),
  )
  show()
  const address = screen.getByLabelText('Email address')
  await userEvent.type(address, 'hana.k@example.com')
  await userEvent.type(screen.getByLabelText('Password'), 'my secret words')
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByLabelText('Username')).toBeInvalid()

  // Act: the same name stands there after it.
  await userEvent.type(address, '.au')

  // Assert
  expect(screen.getByLabelText('Username')).toHaveValue('hana_k')
  expect(screen.getByLabelText('Username')).toBeInvalid()

  // Act
  await userEvent.clear(address)
  await userEvent.type(address, 'another.name@example.com')

  // Assert
  expect(screen.getByLabelText('Username')).toHaveValue('another_name')
  expect(screen.getByLabelText('Username')).toBeValid()
})

// Value: protects=an account that is made can be entered; fails_when=the code is asked for again after it was right, which Clerk refuses for good; no_claim=why the session did not come.
test('a right code is not asked for again when only the last step got lost', async () => {
  // Arrange
  signUp.verifications.verifyEmailCode.mockImplementation(async () => {
    signUp.status = 'complete'
    return work()
  })
  signUp.finalize.mockImplementationOnce(async () => Promise.resolve(WORKED))
  show()
  await enter()

  // Act
  await userEvent.type(
    await screen.findByLabelText('Code with 6 digits'),
    '424242',
  )

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'Your account is ready' }),
  ).toBeVisible()
  expect(onDone).not.toHaveBeenCalled()

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

  // Assert
  expect(signUp.verifications.verifyEmailCode).toHaveBeenCalledTimes(1)
  expect(onDone).toHaveBeenCalledExactlyOnceWith('/home')
})

test('Google opens with a sign-up of its own after the form was sent', async () => {
  // Arrange
  signUp.create.mockResolvedValue(
    refuse(['form_identifier_exists', 'email_address']),
  )
  signUp.authenticateWithRedirect.mockImplementation(async () => {
    signUp.verifications.externalAccount = { error: null }
    return Promise.resolve()
  })
  show()
  await enter()

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Continue with Google' }),
  )

  // Assert
  expect(signUp.authenticateWithRedirect).toHaveBeenCalledExactlyOnceWith({
    strategy: 'oauth_google',
    redirectUrl: '/sign-up/sso-callback?redirect_url=%2Fhome',
    redirectUrlComplete: '/home',
  })
  expect(screen.queryByText(/There was no answer/)).toBeNull()
})

// Value: protects=a name that the page has written itself is never called wrong; fails_when=the empty field was marked, and the suggestion that fills it stays red; no_claim=whether the name is free.
test('a suggested username takes the reason of the empty field away', async () => {
  // Arrange
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByLabelText('Username')).toBeInvalid()

  // Act
  await userEvent.type(
    screen.getByLabelText('Email address'),
    'hana.k@example.com',
  )

  // Assert
  expect(screen.getByLabelText('Username')).toHaveValue('hana_k')
  expect(screen.getByLabelText('Username')).toBeValid()
})

// Value: protects=the same, when already the answer about the code got lost; fails_when=the refusal stands there as a mistake of the person, who can do nothing about it; no_claim=what the new page shows.
test('a code that Clerk has taken already loads the page anew instead of being refused', async () => {
  // Arrange
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  signUp.verifications.verifyEmailCode
    .mockImplementationOnce(async () => Promise.resolve(WORKED))
    .mockResolvedValueOnce(refuse(['client_state_invalid', '']))
  show()
  await enter()
  await userEvent.type(
    await screen.findByLabelText('Code with 6 digits'),
    '424242',
  )
  await screen.findByRole('alert')
  expect(reload).not.toHaveBeenCalled()

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }))

  // Assert
  expect(reload).toHaveBeenCalledTimes(1)
  expect(screen.queryByText(/That did not work/)).toBeNull()
  reload.mockRestore()
})

test('a code that the service refuses to send was not sent', async () => {
  // Arrange
  signUp.verifications.sendEmailCode.mockResolvedValueOnce(
    refuse(['too_many_requests', '']),
  )
  show()

  // Act
  await enter()

  // Assert
  expect(
    await screen.findByRole('heading', { name: 'No code was sent yet' }),
  ).toBeVisible()
})

// Value: protects=the check mark and the button say the same; fails_when=a space at the end of a password counts for the mark and not for the press; no_claim=the rules of the service.
test('a space in a password is a character', async () => {
  // Arrange
  const user = userEvent.setup()
  show()
  await user.type(screen.getByLabelText('Email address'), 'hana.k@example.com')
  await user.type(screen.getByLabelText('Password'), 'abcdefg ')
  expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(
    /^Done:/,
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Continue' }))

  // Assert
  expect(signUp.create).toHaveBeenCalledExactlyOnceWith({
    emailAddress: 'hana.k@example.com',
    username: 'hana_k',
    password: 'abcdefg ',
  })
})

test('a step after Google that asks for more than a username goes to the form of Clerk', () => {
  // Arrange
  signUp.missingFields = ['phone_number']

  // Act
  show({ isAfterGoogle: true })

  // Assert
  expect(onLeave).toHaveBeenCalledExactlyOnceWith(
    '/sign-up/continue?form=service',
  )
})

// Value: protects=an account that is made can be entered; fails_when=the way out leads to the filled sign-up, which can only refuse the address; no_claim=how the sign-in goes on.
test('a reload after the account was made offers only the sign-in', async () => {
  // Arrange
  window.history.replaceState(null, '', '/sign-up#next')
  signUp.status = 'complete'
  signUp.emailAddress = 'hana.k@example.com'

  // Act
  show()

  // Assert
  expect(
    screen.getByRole('heading', { name: 'Your account is ready' }),
  ).toBeVisible()
  expect(screen.queryByLabelText('Password')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Start again' })).toBeNull()

  // Act
  const link = screen.getByRole('link', { name: 'Go to the sign-in' })
  expect(link).toHaveAttribute('href', '/login')
  link.addEventListener('click', (event) => event.preventDefault())
  await userEvent.click(link)

  // Assert
  expect(readWaitingNames('sign-in')).toEqual({
    emailAddress: 'hana.k@example.com',
  })
})

// Value: protects=somebody who said no at Google knows why they are back; fails_when=the form stands there as if nothing had happened; no_claim=what Google says.
test('a no at Google is explained on the sign-up too', () => {
  // Arrange
  signUp.verifications.externalAccount = {
    error: { code: 'oauth_access_denied' },
  }

  // Act
  show()

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Google did not sign you in, because you or Google said no.',
  )
  expect(signUp.create).not.toHaveBeenCalled()
  signUp.verifications.externalAccount = { error: null }
})

/** Fills the form, and goes on to the code. */
async function askForCode(): Promise<void> {
  await userEvent.type(
    screen.getByLabelText('Email address'),
    'hana.k@example.com',
  )
  await userEvent.type(screen.getByLabelText('Password'), 'my secret words')
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await screen.findByRole('heading', { name: 'Check your email' })
}

/** Plays the buttons Back and Forward of the browser. */
function travel(direction: 'Back' | 'Forward'): void {
  window.history.replaceState(
    null,
    '',
    direction === 'Back' ? '/sign-up' : '/sign-up#next',
  )
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
}

// Value: protects=nobody types a code that can no longer work; fails_when=Forward shows the code of a sign-up that a refused one has ended; no_claim=a code that is too old.
test('Forward does not return to the code of an earlier sign-up', async () => {
  // Arrange: the real service begins another sign-up also when it refuses it.
  show()
  await askForCode()
  travel('Back')
  signUp.create.mockImplementation(async () => {
    await begin()
    return refuse(['form_identifier_exists', 'email_address'])
  })
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByLabelText('Email address')).toBeInvalid()

  // Act
  travel('Forward')

  // Assert
  expect(screen.queryByLabelText('Code with 6 digits')).toBeNull()
  expect(screen.getByLabelText('Email address')).toBeVisible()
  expect(window.location.hash).toBe('')
})

// Value: protects=the code that somebody reads in the mail is the one that works; fails_when=a code that left after Back is forgotten, so that a third one can be sent at once; no_claim=which code the service takes.
test('a new code that is on its way when somebody goes back to the address counts as sent', async () => {
  // Arrange: the half minute after the first code is over.
  show()
  await askForCode()
  vi.useFakeTimers()
  travel('Back')
  vi.setSystemTime(Date.now() + 60_000)
  travel('Forward')
  const late = Promise.withResolvers<undefined>()
  signUp.verifications.sendEmailCode.mockImplementation(async () => {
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
})

// Value: protects=whoever goes back stays there; fails_when=Back is undone while the last step of a sign-up is under way; no_claim=whether the session is made.
test('Back stays back while the account is being finished', async () => {
  // Arrange
  signUp.verifications.verifyEmailCode.mockImplementation(async () => {
    signUp.status = 'complete'
    return work()
  })
  signUp.finalize.mockReturnValue(new Promise(() => undefined))
  show()
  await askForCode()
  await userEvent.type(screen.getByLabelText('Code with 6 digits'), '424242')

  // Act
  travel('Back')
  await act(async () => Promise.resolve())

  // Assert
  expect(screen.getByLabelText('Email address')).toBeVisible()
  expect(window.location.hash).toBe('')
})

// Value: protects=a press never looks dead; fails_when=the button stops turning while the finished account is signed in; no_claim=how long the service takes.
test('after Google “Create account” turns until the account is signed in', async () => {
  // Arrange
  signUp.missingFields = ['username']
  signUp.update.mockImplementation(async () => {
    signUp.status = 'complete'
    return work()
  })
  signUp.finalize.mockReturnValue(new Promise(() => undefined))
  show({ isAfterGoogle: true })
  await userEvent.type(screen.getByLabelText('Username'), 'hana_k')

  // Act
  const button = screen.getByRole('button', { name: 'Create account' })
  await userEvent.click(button)

  // Assert
  expect(signUp.finalize).toHaveBeenCalledTimes(1)
  expect(button).toHaveAttribute('aria-busy', 'true')
})
