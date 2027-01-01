import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { cn } from '@/lib/utils'

import { useFormCare, type FormTrouble } from './useFormCare'

/** What Clerk draws: a title, a field, a button that turns, and sometimes a reason. */
type Step = {
  title: string
  isLoading?: boolean
  fieldError?: string
  alert?: string
  /** Which button turns; the one of the form without this. */
  isGoogle?: boolean
  /** Whether the field is locked, which Clerk does during a request. */
  isLocked?: boolean
}

/** Stands in for Clerk's form with the class names that the real one has.
 * @example <Form step={{ title: 'Sign in' }} /> */
function Form({ step }: { step: Step }) {
  const [trouble, setTrouble] = useState<FormTrouble | null>(null)
  const formRef = useFormCare(setTrouble)
  return (
    <>
      {trouble === null ? null : <p>No answer: {trouble}</p>}
      <div ref={formRef}>
        <h1 className="cl-headerTitle">{step.title}</h1>
        {step.alert ? <div className="cl-alert">{step.alert}</div> : null}
        <div className="cl-socialButtons">
          <button
            type="button"
            className={step.isLoading && step.isGoogle ? 'cl-loading' : ''}
          >
            Continue with Google
          </button>
        </div>
        <form>
          <div className="cl-formField">
            <input
              aria-label="Name"
              disabled={step.isLocked}
              aria-invalid={step.fieldError ? true : undefined}
            />
            {step.fieldError ? (
              <p className="cl-formFieldErrorText">{step.fieldError}</p>
            ) : null}
          </div>
          <button
            type="submit"
            className={step.isLoading && !step.isGoogle ? 'cl-loading' : ''}
          >
            Continue
          </button>
        </form>
      </div>
    </>
  )
}

/** Draws one state after the other and lets the observer see each of them.
 * @example await show([{ title: 'Sign in' }]) */
async function show(steps: Step[]): Promise<void> {
  const { rerender } = render(<Form step={steps[0]!} />)
  for (const step of steps.slice(1)) {
    rerender(<Form step={step} />)
    await act(async () => vi.advanceTimersByTimeAsync(20))
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  // A browser that does not tell how a request ended; watchRequests() puts one there that does.
  vi.stubGlobal('PerformanceResourceTiming', undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// Value: protects=a lost connection is said and the keyboard is back on the pressed button; fails_when=Continue does nothing and says nothing; no_claim=Clerk's own class names, which QA checks in a browser.
test('a press on Continue without any answer is reported, with the focus on the button', async () => {
  // Arrange
  await show([
    { title: 'Sign in' },
    { title: 'Sign in', isLoading: true },
    { title: 'Sign in' },
  ])
  expect(screen.queryByText(/No answer/)).toBeNull()

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(1_200))

  // Assert
  expect(screen.getByText('No answer: form')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Continue' })).toHaveFocus()
})

test('the button for Google without an answer is named, and has the focus', async () => {
  // Arrange
  await show([
    { title: 'Sign in' },
    { title: 'Sign in', isLoading: true, isGoogle: true },
    { title: 'Sign in' },
  ])

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(1_200))

  // Assert
  expect(screen.getByText('No answer: google')).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Continue with Google' }),
  ).toHaveFocus()
})

// Value: protects=a way out of a form that is locked; fails_when=a request that never ends says nothing; no_claim=what the page offers then.
test('a request that turns for five seconds is reported, until its answer comes', async () => {
  // Arrange
  const { rerender } = render(<Form step={{ title: 'Sign in' }} />)
  rerender(<Form step={{ title: 'Sign in', isLoading: true }} />)

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(4_900))

  // Assert
  expect(screen.queryByText(/No answer/)).toBeNull()

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(200))

  // Assert
  expect(screen.getByText('No answer: slow')).toBeVisible()

  // Act
  rerender(<Form step={{ title: 'Enter your password' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Assert
  expect(screen.queryByText(/No answer/)).toBeNull()
})

test.each<[string, Step]>([
  ['a reason at the field', { title: 'Sign in', fieldError: 'No account' }],
  ['a reason above the form', { title: 'Sign in', alert: 'Too many tries' }],
  ['the next step', { title: 'Enter your password' }],
])('%s counts as an answer', async (_, answer) => {
  // Arrange
  await show([
    { title: 'Sign in' },
    { title: 'Sign in', isLoading: true },
    answer,
  ])

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(5_000))

  // Assert
  expect(screen.queryByText(/No answer/)).toBeNull()
})

test('a screen reader hears the reason above the form', async () => {
  // Arrange / Act
  await show([
    { title: 'Sign in' },
    { title: 'Sign in', alert: 'Too many tries' },
  ])

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent('Too many tries')
})

// Value: protects=a mistake that is being corrected loses its red text; fails_when=the field is not marked as edited, so the style in clerkLook cannot hide the text; no_claim=the style itself.
test('typing marks a wrong field as edited until the next answer', async () => {
  // Arrange
  const { rerender } = render(
    <Form step={{ title: 'Sign in', fieldError: 'No account' }} />,
  )
  const field = screen.getByRole('textbox', { name: 'Name' })

  // Act
  fireEvent.input(field, { target: { value: 'hana' } })

  // Assert: a screen reader does not call it wrong any more either.
  expect(field.parentElement).toHaveAttribute('data-edited')
  expect(field).toBeValid()

  // Act
  rerender(<Form step={{ title: 'Sign in', isLoading: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Assert: the old text is still in the page while the answer is on its way.
  expect(field.parentElement).toHaveAttribute('data-edited')

  // Act
  rerender(<Form step={{ title: 'Sign in', fieldError: 'Another reason' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(200))

  // Assert
  expect(field.parentElement).not.toHaveAttribute('data-edited')
  expect(field).toBeInvalid()
  expect(field).toHaveFocus()
})

/** Stands in for Clerk's sign-up form, whose rules are known before anything is sent.
 * @example <SignUpForm isLoading={false} /> */
function SignUpForm({
  isLoading,
  isGoogle = false,
  passwordError,
}: {
  isLoading: boolean
  isGoogle?: boolean
  passwordError?: string
}) {
  const [trouble, setTrouble] = useState<FormTrouble | null>(null)
  const formRef = useFormCare(setTrouble)
  return (
    <div ref={formRef}>
      {trouble === null ? null : <p>No answer: {trouble}</p>}
      <div className="cl-signUp-start">
        <h1 className="cl-headerTitle">Create an account</h1>
        <form>
          {['username', 'emailAddress', 'password'].map((name) => (
            <div key={name} className="cl-formField">
              <input name={name} aria-label={name} />
              {name === 'password' && passwordError ? (
                <p className="cl-formFieldErrorText">{passwordError}</p>
              ) : null}
            </div>
          ))}
          <button
            type="submit"
            className={isLoading && !isGoogle ? 'cl-loading' : ''}
          >
            Continue
          </button>
        </form>
        <div className="cl-socialButtons">
          <button
            type="button"
            className={isLoading && isGoogle ? 'cl-loading' : ''}
          >
            Continue with Google
          </button>
        </div>
      </div>
    </div>
  )
}

// Value: protects=a mistake is said at the field before the form is sent; fails_when=a short username is reported only by the server; no_claim=how the sentence looks.
test('leaving a field of the sign-up form says which rule is broken, until it is corrected', () => {
  // Arrange
  render(<SignUpForm isLoading={false} />)
  const username = screen.getByRole('textbox', { name: 'username' })

  // Act
  fireEvent.input(username, { target: { value: 'ab' } })
  fireEvent.focusOut(username)

  // Assert
  expect(username.parentElement).toHaveAttribute(
    'data-hint',
    'Use 4 or more letters, digits, - or _.',
  )
  expect(username).toHaveAccessibleDescription(
    'Use 4 or more letters, digits, - or _.',
  )

  // Act
  fireEvent.input(username, { target: { value: 'abcd' } })

  // Assert
  expect(username.parentElement).not.toHaveAttribute('data-hint')
})

test('after a press the focus is in the first wrong field from the top', async () => {
  // Arrange
  const { rerender } = render(<SignUpForm isLoading={false} />)
  const username = screen.getByRole('textbox', { name: 'username' })
  fireEvent.input(username, { target: { value: 'ab' } })
  fireEvent.input(screen.getByLabelText('password'), {
    target: { value: 'short' },
  })

  // Act
  rerender(<SignUpForm isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  rerender(<SignUpForm isLoading={false} />)
  await act(async () => vi.advanceTimersByTimeAsync(200))

  // Assert
  expect(username).toHaveFocus()
  expect(screen.getByLabelText('password').parentElement).toHaveAttribute(
    'data-hint',
    'Use at least 8 characters.',
  )
})

test('a form that stays locked is still reported when its button turns no more', async () => {
  // Arrange
  await show([
    { title: 'Sign in' },
    { title: 'Sign in', isLoading: true, isLocked: true },
    { title: 'Sign in', isLocked: true },
  ])

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(10_000))

  // Assert
  expect(screen.getByText('No answer: slow')).toBeVisible()
})

// Value: protects=what a person types lands where they type it; fails_when=a late answer takes the focus away from another field; no_claim=the focus after an answer that finds nobody typing.
test('a late report leaves the focus with a person who went on', async () => {
  // Arrange
  await show([
    { title: 'Sign in' },
    { title: 'Sign in', isLoading: true },
    { title: 'Sign in' },
  ])

  // Act
  const field = screen.getByRole('textbox', { name: 'Name' })
  field.focus()
  fireEvent.input(field, { target: { value: 'hana' } })
  await act(async () => vi.advanceTimersByTimeAsync(1_200))

  // Assert
  expect(screen.getByText('No answer: form')).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
})

test('a mistake that comes with a new field is not hidden', async () => {
  // Arrange / Act
  await show([
    { title: 'Sign in' },
    { title: 'Sign in', fieldError: 'No account' },
  ])
  cleanup()
  render(<Form step={{ title: 'Enter your password', fieldError: 'Wrong' }} />)

  // Assert
  expect(
    screen.getByRole('textbox', { name: 'Name' }).parentElement,
  ).not.toHaveAttribute('data-untouched')
})

test('going through a field is no mistake before the first press', () => {
  // Arrange
  render(<Form step={{ title: 'Sign in' }} />)
  const field = screen.getByRole('textbox', { name: 'Name' }).parentElement
  expect(field).toHaveAttribute('data-untouched')

  // Act
  fireEvent.submit(screen.getByRole('button', { name: 'Continue' }))

  // Assert
  expect(field).not.toHaveAttribute('data-untouched')
})

test('a broken rule in the form does not hide that Google gave no answer', async () => {
  // Arrange
  const { rerender } = render(<SignUpForm isLoading={false} />)
  const username = screen.getByRole('textbox', { name: 'username' })
  fireEvent.input(username, { target: { value: 'ab' } })
  fireEvent.focusOut(username)

  // Act
  rerender(<SignUpForm isLoading isGoogle />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  rerender(<SignUpForm isLoading={false} isGoogle />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: google')).toBeVisible()
})

// Value: protects=a corrected field stays corrected; fails_when=an answer about the password calls the username wrong again, because Clerk leaves the old sentence in the page, unlinked; no_claim=an answer that names the same field again.
test('an answer about another field does not bring back an old mistake', async () => {
  // Arrange
  const { rerender } = render(<TwoFields errors={{ username: 'Taken' }} />)
  const username = screen.getByRole('textbox', { name: 'username' })
  fireEvent.input(username, { target: { value: 'hana_new' } })

  // Act
  rerender(<TwoFields errors={{ username: 'Taken' }} isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  rerender(
    <TwoFields
      errors={{ username: 'Taken', password: 'Stolen' }}
      isOver="username"
    />,
  )
  await act(async () => vi.advanceTimersByTimeAsync(200))

  // Assert
  expect(username).toBeValid()
  expect(screen.getByLabelText('password')).toHaveFocus()
})

test('a second name that is taken too is called wrong beside a new mistake', async () => {
  // Arrange
  const { rerender } = render(<TwoFields errors={{ username: 'Taken' }} />)
  const username = screen.getByRole('textbox', { name: 'username' })
  fireEvent.input(username, { target: { value: 'hana_new' } })

  // Act
  rerender(<TwoFields errors={{ username: 'Taken' }} isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  rerender(<TwoFields errors={{ username: 'Taken', password: 'Stolen' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(200))

  // Assert
  expect(username.parentElement).not.toHaveAttribute('data-edited')
  expect(username).toBeInvalid()
  expect(username).toHaveFocus()
})

test('a reason that comes while somebody types is shown at once', async () => {
  // Arrange
  const { rerender } = render(<TwoFields errors={{}} />)
  const password = screen.getByLabelText('password')
  fireEvent.input(password, { target: { value: 'other' } })
  expect(password.parentElement).toHaveAttribute('data-edited')

  // Act
  rerender(<TwoFields errors={{ password: 'The passwords differ.' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Assert
  expect(password.parentElement).not.toHaveAttribute('data-edited')
})

// Value: protects=nobody waits for a request that is lost; fails_when=the step for a code stays locked and says "You can wait"; no_claim=browsers that do not tell the status of a request.
test('a form that stays locked after a lost request says so soon', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { rerender } = render(<Form step={{ title: 'Check your email' }} />)
  rerender(
    <Form
      step={{ title: 'Check your email', isLoading: true, isLocked: true }}
    />,
  )
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Act
  reportRequest(0)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: stuck')).toBeVisible()
})

test('a mistake that the next answer names again is shown again', async () => {
  // Arrange
  const { rerender } = render(<TwoFields errors={{ username: 'Taken' }} />)
  const username = screen.getByRole('textbox', { name: 'username' })
  fireEvent.input(username, { target: { value: 'hana_new' } })

  // Act
  rerender(<TwoFields errors={{ username: 'Taken' }} isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  rerender(<TwoFields errors={{ username: 'Taken' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(200))

  // Assert
  expect(username.parentElement).not.toHaveAttribute('data-edited')
  expect(username).toBeInvalid()
})

// Value: protects=the press on "Sign in" below a half filled form; fails_when=the sentence about a broken rule moves the link away before the button of the mouse is up; no_claim=a keyboard, which presses nothing.
test('a broken rule is not said before the press that left the field has ended', async () => {
  // Arrange
  render(<SignUpForm isLoading={false} />)
  const username = screen.getByRole('textbox', { name: 'username' })
  fireEvent.input(username, { target: { value: 'ab' } })

  // Act
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.focusOut(username)

  // Assert
  expect(username.parentElement).not.toHaveAttribute('data-hint')

  // Act
  fireEvent.pointerUp(screen.getByRole('button', { name: 'Continue' }))
  await act(async () => vi.advanceTimersByTimeAsync(1))

  // Assert
  expect(username.parentElement).toHaveAttribute('data-hint')
})

/** Stands in for a form in which Clerk leaves an old sentence until a new one takes its place.
 * @example <TwoFields errors={{ username: 'Taken' }} /> */
function TwoFields({
  errors,
  isOver,
  isLoading = false,
}: {
  errors: { username?: string; password?: string }
  /** The field whose mistake is over; Clerk unlinks the sentence and leaves it in the page. */
  isOver?: 'username' | 'password'
  isLoading?: boolean
}) {
  const formRef = useFormCare(() => undefined)
  return (
    <div ref={formRef}>
      <h1 className="cl-headerTitle">Create an account</h1>
      <form>
        {(['username', 'password'] as const).map((name) => (
          <div key={name} className="cl-formField">
            <input
              name={name}
              aria-label={name}
              aria-invalid={errors[name] && isOver !== name ? true : undefined}
              aria-describedby={
                errors[name] && isOver !== name ? `error-${name}` : undefined
              }
            />
            {errors[name] ? (
              <p className="cl-formFieldErrorText" id={`error-${name}`}>
                {errors[name]}
              </p>
            ) : null}
          </div>
        ))}
        <button type="submit" className={isLoading ? 'cl-loading' : ''}>
          Continue
        </button>
      </form>
    </div>
  )
}

/** Lets the browser report how a request of the form ended, as the resource timing of a real browser does.
 * @example const reportRequest = watchRequests(); reportRequest(0) // the request was lost */
function watchRequests({ hasStatus = true }: { hasStatus?: boolean } = {}): (
  responseStatus: number,
  startTime?: number,
) => void {
  class Safari {
    constructor(
      readonly name: string,
      _: number,
      readonly startTime: number,
    ) {}
  }
  class Timing {
    constructor(
      readonly name: string,
      private readonly status: number,
      readonly startTime: number,
    ) {}
    get responseStatus(): number {
      return this.status
    }
  }
  let pass: PerformanceObserverCallback = () => undefined
  class Observer {
    constructor(callback: PerformanceObserverCallback) {
      pass = callback
    }
    observe = vi.fn()
    disconnect = vi.fn()
  }
  vi.stubGlobal('PerformanceResourceTiming', hasStatus ? Timing : Safari)
  vi.stubGlobal('PerformanceObserver', Observer)
  return (responseStatus, startTime = performance.now()): void => {
    const entry = new (hasStatus ? Timing : Safari)(
      'https://clerk.example.com/v1/client/sign_ins',
      responseStatus,
      startTime,
    )
    pass(
      { getEntries: () => [entry] } as unknown as PerformanceObserverEntryList,
      {} as PerformanceObserver,
    )
  }
}

// Value: protects=nobody hears "no account" about an address that no server has seen; fails_when=the sentence about the address before comes back after a lost connection; no_claim=browsers that do not tell the status of a request.
test('after a lost connection a corrected name is not called wrong again', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const mistake = { title: 'Sign in', fieldError: 'No account' }
  const { rerender } = render(<Form step={mistake} />)
  const field = screen.getByRole('textbox', { name: 'Name' })
  fireEvent.input(field, { target: { value: 'hana_new' } })

  // Act
  rerender(<Form step={{ ...mistake, isLoading: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  reportRequest(0)
  rerender(<Form step={mistake} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: form')).toBeVisible()
  expect(field.parentElement).toHaveAttribute('data-edited')
  expect(field).toBeValid()
})

test('an answer of the server is no lost connection', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const mistake = { title: 'Sign in', fieldError: 'No account' }
  const { rerender } = render(<Form step={{ title: 'Sign in' }} />)

  // Act
  rerender(<Form step={{ title: 'Sign in', isLoading: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  reportRequest(422)
  rerender(<Form step={mistake} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.queryByText(/^No answer/)).toBeNull()
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
})

test('a rule stands below its field, is broken, and stands there again after the correction', () => {
  // Arrange
  render(<SignUpForm isLoading={false} />)
  const username = screen.getByRole('textbox', { name: 'username' })
  const rule = 'You can sign in with it. 4 or more letters, digits, - or _.'
  expect(username).toHaveAccessibleDescription(rule)

  // Act
  fireEvent.input(username, { target: { value: 'ab' } })
  fireEvent.focusOut(username)

  // Assert
  expect(username).toHaveAccessibleDescription(
    'Use 4 or more letters, digits, - or _.',
  )
  expect(username).toBeInvalid()

  // Act
  fireEvent.input(username, { target: { value: 'abcd' } })

  // Assert
  expect(username).toHaveAccessibleDescription(rule)
  expect(username).toBeValid()
})

/** Shows where the hook wants its words, and what it wants to be read out.
 * @example <Reported step={{ title: 'Sign in' }} /> */
function Reported({
  isLoading,
  drawing = 1,
}: {
  isLoading: boolean
  /** Another number is a new form in place of the old one. */
  drawing?: number
}) {
  const [place, setPlace] = useState<Element | null>(null)
  const [hint, setHint] = useState('')
  const formRef = useFormCare((_, below) => setPlace(below), setHint)
  return (
    <div ref={formRef}>
      <p>Read out: {hint}</p>
      <h1 className="cl-headerTitle">Sign in</h1>
      <div
        key={drawing}
        className={cn('cl-socialButtonsRoot', drawing > 1 && drawing)}
      >
        <button type="button" className={isLoading ? 'cl-loading' : ''}>
          Continue with Google
        </button>
        {/* The hook adds its place here. */}
      </div>
      <form>
        <div className="cl-formField">
          <input name="identifier" aria-label="Address" />
        </div>
        <button type="submit">Continue</button>
      </form>
      <output>{place?.parentElement?.className ?? 'nowhere'}</output>
    </div>
  )
}

test('the words about a lost connection belong right below the button that was pressed', async () => {
  // Arrange
  const { rerender } = render(<Reported isLoading={false} />)

  // Act
  rerender(<Reported isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  rerender(<Reported isLoading={false} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('cl-socialButtonsRoot')).toBeVisible()
})

test('an incomplete address is read out when somebody leaves its field', () => {
  // Arrange
  render(<Reported isLoading={false} />)
  const address = screen.getByRole('textbox', { name: 'Address' })

  // Act
  fireEvent.input(address, { target: { value: 'hana@' } })
  fireEvent.focusOut(address)

  // Assert
  expect(
    screen.getByText(
      'Read out: The part after @ is missing. Example: name@example.com',
    ),
  ).toBeVisible()
})

// Value: protects=an answer that is on screen is not called missing; fails_when=the news about an earlier lost request comes late and counts for this one; no_claim=two requests within half a second, which the locked form does not allow.
test('an earlier lost request says nothing about the answer to this one', async () => {
  // Arrange
  const reportRequest = watchRequests()
  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  const { rerender } = render(<Form step={{ title: 'Sign in' }} />)

  // Act
  rerender(<Form step={{ title: 'Sign in', isLoading: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  reportRequest(0, performance.now() - 4_000)
  rerender(<Form step={{ title: 'Sign in', fieldError: 'No account' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.queryByText(/^No answer/)).toBeNull()
})

test('an answer that comes late takes the message about no answer away', async () => {
  // Arrange
  await show([
    { title: 'Sign in' },
    { title: 'Sign in', isLoading: true },
    { title: 'Sign in' },
  ])
  await act(async () => vi.advanceTimersByTimeAsync(1_300))
  expect(screen.getByText('No answer: form')).toBeVisible()
  const alert = document.createElement('div')
  alert.className = 'cl-alert'
  alert.textContent = 'Too many tries.'

  // Act
  screen.getByRole('heading', { name: 'Sign in' }).after(alert)
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Assert
  expect(screen.queryByText('No answer: form')).toBeNull()
})

// Value: protects=a person can leave the form with a press beside it; fails_when=the field with the broken rule pulls the focus back, and a phone opens its keyboard; no_claim=the focus after an answer of the server.
test('a press beside the form leaves a field with a broken rule', async () => {
  // Arrange
  render(<Reported isLoading={false} />)
  const address = screen.getByRole('textbox', { name: 'Address' })
  address.focus()
  fireEvent.input(address, { target: { value: 'hana@' } })

  // Act
  fireEvent.pointerDown(document.body)
  act(() => address.blur())
  fireEvent.pointerUp(document.body)
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Assert
  expect(address).toBeInvalid()
  expect(address).not.toHaveFocus()
})

test('typing while the request runs keeps the focus where somebody types', async () => {
  // Arrange
  const { rerender } = render(<TwoFields errors={{}} />)
  rerender(<TwoFields errors={{}} isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  const password = screen.getByLabelText('password')
  password.focus()
  fireEvent.input(password, { target: { value: 'long enough' } })

  // Act
  rerender(<TwoFields errors={{ username: 'Taken' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(200))

  // Assert
  expect(password).toHaveFocus()
})

test('the words stand in the form that is on screen when Clerk has drawn a new one', async () => {
  // Arrange
  const { rerender } = render(<Reported isLoading={false} />)
  rerender(<Reported isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Act
  rerender(<Reported isLoading={false} drawing={2} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('cl-socialButtonsRoot 2')).toBeVisible()
})

test('the element for the words goes away with them', async () => {
  // Arrange
  const { container, rerender } = render(<Reported isLoading={false} />)
  rerender(<Reported isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  rerender(<Reported isLoading={false} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))
  const buttons = container.querySelector('.cl-socialButtonsRoot')
  expect(buttons?.childElementCount).toBe(2)

  // Act
  rerender(<Reported isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Assert
  expect(buttons?.childElementCount).toBe(1)
})

test('after the page is gone a press that was cancelled checks nothing any more', () => {
  // Arrange
  const page = render(<Reported isLoading={false} />)
  const address = screen.getByRole('textbox', { name: 'Address' })
  fireEvent.input(address, { target: { value: 'hana@' } })
  fireEvent.pointerDown(document.body)
  fireEvent.focusOut(address)

  // Act
  page.unmount()
  fireEvent.pointerUp(document.body)
  vi.advanceTimersByTime(20)

  // Assert
  expect(address).not.toHaveAttribute('data-hint')
  expect(address.parentElement).not.toHaveAttribute('data-hint')
})

test('the same broken rule is read out again after a change', () => {
  // Arrange
  render(<Reported isLoading={false} />)
  const address = screen.getByRole('textbox', { name: 'Address' })
  fireEvent.input(address, { target: { value: 'a@' } })
  fireEvent.focusOut(address)

  // Act
  fireEvent.input(address, { target: { value: 'ab@' } })

  // Assert
  expect(screen.getByText('Read out:')).toBeVisible()
})

// Value: protects=a wrong code is called wrong and not a lost connection; fails_when=the field for a code is no place for an answer; no_claim=the words of Clerk.
test('a wrong code is an answer', async () => {
  // Arrange
  const Code = ({ isWrong, isLoading }: Record<string, boolean>) => {
    const [trouble, setTrouble] = useState<FormTrouble | null>(null)
    const formRef = useFormCare(setTrouble)
    return (
      <div ref={formRef}>
        <p>Trouble: {trouble ?? 'none'}</p>
        <h1 className="cl-headerTitle">Check your email</h1>
        <div className="cl-otpCodeField">
          <input aria-label="Code" />
          {isWrong ? (
            <p className="cl-otpCodeFieldErrorText" id="error-undefined">
              Incorrect code
            </p>
          ) : null}
        </div>
        <button type="button" className={isLoading ? 'cl-loading' : ''}>
          Continue
        </button>
      </div>
    )
  }
  const { rerender } = render(<Code />)

  // Act
  rerender(<Code isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  rerender(<Code isWrong />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('Trouble: none')).toBeVisible()
})

// Value: protects=a person learns that the password is stolen; fails_when=Clerk's "Long enough." takes the place of the server's sentence, and the page speaks of a lost connection; no_claim=which passwords the server refuses.
test('a password that the server refused stays refused until it is changed', async () => {
  // Arrange
  const { rerender } = render(<SignUpForm isLoading={false} />)
  const password = screen.getByLabelText('password')
  fireEvent.input(password, { target: { value: 'password123' } })

  // Act
  rerender(<SignUpForm isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  rerender(<SignUpForm isLoading={false} passwordError="It is stolen." />)
  await act(async () => vi.advanceTimersByTimeAsync(200))
  rerender(<SignUpForm isLoading={false} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))
  fireEvent.focusOut(password)

  // Assert
  expect(password).toHaveAccessibleDescription('It is stolen.')
  expect(screen.queryByText(/^No answer/)).toBeNull()

  // Act
  fireEvent.input(password, { target: { value: 'another one 9' } })

  // Assert
  expect(password).toBeValid()
})

test('an address that cannot be one is not sent', () => {
  // Arrange
  const send = vi.fn((event: Event) => event.preventDefault())
  const { container } = render(<Reported isLoading={false} />)
  container.querySelector('form')?.addEventListener('submit', send)
  const address = screen.getByRole('textbox', { name: 'Address' })
  fireEvent.input(address, { target: { value: 'hana@' } })

  // Act
  fireEvent.submit(container.querySelector('form')!)

  // Assert
  expect(send).not.toHaveBeenCalled()
  expect(address).toHaveFocus()
  expect(address).toBeInvalid()

  // Act
  fireEvent.input(address, { target: { value: 'hana@example.com' } })
  fireEvent.submit(container.querySelector('form')!)

  // Assert
  expect(send).toHaveBeenCalledTimes(1)
})

// Value: protects=nobody is told to press again while the answer is on its way; fails_when=a step whose button stops turning at once reports a lost connection after a second; no_claim=browsers that do not tell how a request ended.
test('a request that still runs is no lost connection', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { rerender } = render(<Form step={{ title: 'Enter your password' }} />)
  rerender(<Form step={{ title: 'Enter your password', isLoading: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Act
  rerender(<Form step={{ title: 'Enter your password' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(3_000))

  // Assert
  expect(screen.queryByText(/^No answer/)).toBeNull()

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(3_000))

  // Assert
  expect(screen.getByText('No answer: slow')).toBeVisible()

  // Act
  reportRequest(422)
  rerender(
    <Form step={{ title: 'Enter your password', fieldError: 'Wrong' }} />,
  )
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Assert
  expect(screen.queryByText(/^No answer/)).toBeNull()
})

test('a lost connection after a mistake is said, although the old mistake still stands there', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const mistake = { title: 'Enter your password', fieldError: 'Wrong' }
  const { rerender } = render(<Form step={mistake} />)
  rerender(<Form step={{ ...mistake, isLoading: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Act
  rerender(<Form step={mistake} />)
  await act(async () => vi.advanceTimersByTimeAsync(100))
  reportRequest(0)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: form')).toBeVisible()
})

test('a form behind its stand-in gets the focus when it is drawn', async () => {
  // Arrange
  const Late = ({ isDrawn }: { isDrawn: boolean }) => {
    const formRef = useFormCare(() => undefined)
    return (
      <div ref={formRef}>
        {isDrawn ? null : <p>Loading</p>}
        <div style={isDrawn ? {} : { display: 'none' }}>
          <h1 className="cl-headerTitle">Sign in</h1>
          <input aria-label="Address" />
        </div>
      </div>
    )
  }
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  const { rerender } = render(<Late isDrawn={false} />)
  expect(screen.getByLabelText('Address')).not.toHaveFocus()

  // Act
  rerender(<Late isDrawn />)
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Assert
  expect(screen.getByLabelText('Address')).toHaveFocus()
})

// Value: protects=a lost connection is said on every step; fails_when=a button that stops turning within one frame leaves no trace, and the press ends in silence; no_claim=which steps of Clerk do that.
test('a press whose button never seems to turn is watched too', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { container } = render(<Form step={{ title: 'Enter your password' }} />)

  // Act
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(300))
  reportRequest(0)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: form')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Continue' })).toHaveFocus()
})

// Value: protects=a stolen password is never blamed on the connection; fails_when=Clerk wipes out the reason of the server before it is drawn, and the page says "There was no answer"; no_claim=the reason itself, which nobody can read then.
test('a sign-up that the server refused without a visible reason points at the password', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { rerender } = render(<SignUpForm isLoading={false} />)
  const password = screen.getByLabelText('password')
  fireEvent.input(password, { target: { value: 'password123' } })

  // Act
  rerender(<SignUpForm isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  reportRequest(422)
  rerender(<SignUpForm isLoading={false} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(password).toHaveAccessibleDescription(
    'This password was not accepted. It may be in a public list of stolen passwords. Choose another one.',
  )
  expect(password).toHaveFocus()
  expect(screen.queryByText(/^No answer/)).toBeNull()
})

test('a sign-in that the server refused without a visible reason is no lost connection', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { rerender } = render(<Form step={{ title: 'Enter your password' }} />)

  // Act
  rerender(<Form step={{ title: 'Enter your password', isLoading: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  reportRequest(500)
  rerender(<Form step={{ title: 'Enter your password' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: refused')).toBeVisible()
})

// Value: protects=the same words in Safari, which hides how a request ended and reports only answered ones; fails_when=a refused password is called a lost connection there; no_claim=what future versions of Safari report.
test('in Safari a refused password is named too', async () => {
  // Arrange
  const reportRequest = watchRequests({ hasStatus: false })
  const { rerender } = render(<SignUpForm isLoading={false} />)
  const password = screen.getByLabelText('password')
  fireEvent.input(password, { target: { value: 'password123' } })

  // Act
  rerender(<SignUpForm isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  reportRequest(422)
  rerender(<SignUpForm isLoading={false} />)
  await act(async () => vi.advanceTimersByTimeAsync(2_600))

  // Assert
  expect(password).toHaveAccessibleDescription(
    'That did not work. The password may be in a public list of stolen passwords. Choose another one.',
  )
})

test('in Safari a sign-in that was answered but leads nowhere is called slow', async () => {
  // Arrange
  const reportRequest = watchRequests({ hasStatus: false })
  const { container } = render(<Form step={{ title: 'Enter your password' }} />)

  // Act
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(200))
  reportRequest(200)
  await act(async () => vi.advanceTimersByTimeAsync(4_500))
  const saidBefore = screen.queryByText(/^No answer/)
  await act(async () => vi.advanceTimersByTimeAsync(1_000))

  // Assert
  expect(saidBefore).toBeNull()
  expect(screen.getByText('No answer: slow')).toBeVisible()
})

// The next cases hold what a second reader found: two presses must not mix.

test('a field that nobody can correct does not stop the form', () => {
  // Arrange
  const send = vi.fn((event: Event) => event.preventDefault())
  const Hidden = () => {
    const formRef = useFormCare(() => undefined)
    return (
      <div ref={formRef} className="cl-signUp-start">
        <h1 className="cl-headerTitle">Create an account</h1>
        <form>
          <input type="hidden" name="emailAddress" value="hana@" />
          <button type="submit">Continue</button>
        </form>
      </div>
    )
  }
  const { container } = render(<Hidden />)
  const form = container.querySelector('form')!
  form.addEventListener('submit', send)

  // Act
  fireEvent.submit(form)

  // Assert
  expect(send).toHaveBeenCalledTimes(1)
})

test('a sign-in that was accepted but leads nowhere is called slow, and not unanswered', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { container } = render(<Form step={{ title: 'Check your email' }} />)

  // Act
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(100))
  reportRequest(200)
  await act(async () => vi.advanceTimersByTimeAsync(4_500))
  const saidBefore = screen.queryByText(/^No answer/)
  await act(async () => vi.advanceTimersByTimeAsync(1_000))

  // Assert
  expect(saidBefore).toBeNull()
  expect(screen.getByText('No answer: slow')).toBeVisible()
})

test('a request that is slow first and lost later is called lost in the end', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { container } = render(<Form step={{ title: 'Enter your password' }} />)
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(5_100))
  expect(screen.getByText('No answer: slow')).toBeVisible()

  // Act
  reportRequest(0)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: form')).toBeVisible()
})

test('a second press has nothing to do with the lost request of the first', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { container } = render(<Form step={{ title: 'Enter your password' }} />)
  const form = container.querySelector('form')!
  fireEvent.submit(form)
  const startOfFirst = performance.now()
  await act(async () => vi.advanceTimersByTimeAsync(300))
  fireEvent.submit(form)

  // Act
  reportRequest(0, startOfFirst)
  await act(async () => vi.advanceTimersByTimeAsync(2_000))

  // Assert
  expect(screen.queryByText(/^No answer/)).toBeNull()
})

test('an address that is not sent ends the watch of the press before', async () => {
  // Arrange
  const { container } = render(<Reported isLoading={false} />)
  const form = container.querySelector('form')!
  const address = screen.getByRole('textbox', { name: 'Address' })
  fireEvent.input(address, { target: { value: 'hana@example.com' } })
  fireEvent.submit(form)
  await act(async () => vi.advanceTimersByTimeAsync(300))

  // Act
  fireEvent.input(address, { target: { value: 'hana@' } })
  fireEvent.submit(form)
  await act(async () => vi.advanceTimersByTimeAsync(3_000))

  // Assert
  expect(screen.getByText('nowhere')).toBeVisible()
})

test('a title that is gone for a moment is no answer', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { container, rerender } = render(
    <Form step={{ title: 'Enter your password' }} />,
  )
  fireEvent.submit(container.querySelector('form')!)

  // Act
  rerender(<Form step={{ title: '' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(50))
  rerender(<Form step={{ title: 'Enter your password' }} />)
  reportRequest(0)
  await act(async () => vi.advanceTimersByTimeAsync(1_400))

  // Assert
  expect(screen.getByText('No answer: form')).toBeVisible()
})

test('a new password does not get the reason of the one before', async () => {
  // Arrange: the server has refused the first one.
  watchRequests()
  const { rerender } = render(<SignUpForm isLoading={false} />)
  const password = screen.getByLabelText('password')
  fireEvent.input(password, { target: { value: 'password123' } })
  rerender(<SignUpForm isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  rerender(<SignUpForm isLoading={false} passwordError="It is stolen." />)
  await act(async () => vi.advanceTimersByTimeAsync(300))
  expect(password).toHaveAccessibleDescription('It is stolen.')

  // Act: another one is on its way, and Clerk still shows the old reason.
  fireEvent.input(password, { target: { value: 'another one 9' } })
  rerender(<SignUpForm isLoading passwordError="It is stolen." />)
  await act(async () => vi.advanceTimersByTimeAsync(200))

  // Assert
  expect(password.parentElement).not.toHaveAttribute('data-hint')
  expect(password).toBeValid()
})

test('a server that is down is not taken for a refused password', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { rerender } = render(<SignUpForm isLoading={false} />)
  const password = screen.getByLabelText('password')
  fireEvent.input(password, { target: { value: 'long enough 1' } })

  // Act
  rerender(<SignUpForm isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  reportRequest(503)
  rerender(<SignUpForm isLoading={false} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: refused')).toBeVisible()
  expect(password).toBeValid()
})

test('Google that answered with an error is no lost connection', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { rerender } = render(<Form step={{ title: 'Sign in' }} />)

  // Act
  rerender(
    <Form step={{ title: 'Sign in', isLoading: true, isGoogle: true }} />,
  )
  await act(async () => vi.advanceTimersByTimeAsync(20))
  reportRequest(500)
  rerender(<Form step={{ title: 'Sign in', isGoogle: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: refused')).toBeVisible()
})

test('a form that unlocks after a lost request offers its button again and not a reload', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { rerender } = render(<Form step={{ title: 'Check your email' }} />)
  rerender(
    <Form
      step={{ title: 'Check your email', isLoading: true, isLocked: true }}
    />,
  )
  await act(async () => vi.advanceTimersByTimeAsync(20))
  reportRequest(0)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))
  expect(screen.getByText('No answer: stuck')).toBeVisible()

  // Act
  rerender(<Form step={{ title: 'Check your email' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: form')).toBeVisible()
})

test('the words about a slow answer go away when the password is refused', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { rerender } = render(<SignUpForm isLoading={false} />)
  const password = screen.getByLabelText('password')
  fireEvent.input(password, { target: { value: 'password123' } })
  rerender(<SignUpForm isLoading />)
  await act(async () => vi.advanceTimersByTimeAsync(5_100))
  expect(screen.getByText('No answer: slow')).toBeVisible()

  // Act
  reportRequest(422)
  rerender(<SignUpForm isLoading={false} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.queryByText(/^No answer/)).toBeNull()
  expect(password).toBeInvalid()
})

test('somebody who types beside the form keeps the focus', async () => {
  // Arrange
  const outside = document.createElement('input')
  document.body.append(outside)
  const { rerender } = render(<Form step={{ title: 'Sign in' }} />)
  rerender(<Form step={{ title: 'Sign in', isLoading: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(20))
  outside.focus()

  // Act
  rerender(<Form step={{ title: 'Sign in', fieldError: 'No account' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(300))

  // Assert
  expect(outside).toHaveFocus()
  outside.remove()
})

test('a form that was taken out of the page starts no endless loop', async () => {
  // Arrange
  const { container, rerender } = render(<Form step={{ title: 'Sign in' }} />)
  rerender(<Form step={{ title: 'Sign in', isLoading: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(5_100))
  expect(screen.getByText('No answer: slow')).toBeVisible()
  const root = container.querySelector('.cl-headerTitle')!.parentElement!
  const changes = vi.fn()
  new MutationObserver(changes).observe(root, {
    childList: true,
    subtree: true,
  })

  // Act
  container.remove()
  root.classList.add('changed')
  await act(async () => vi.advanceTimersByTimeAsync(1_000))

  // Assert
  expect(changes.mock.calls.length).toBeLessThan(3)
})

// The next cases come from a reader who went through Clerk's source step by step.

test('a server that is down does not bring an old mistake back to the corrected words', async () => {
  // Arrange: "No account" was the answer to the address before.
  const reportRequest = watchRequests()
  const step = { title: 'Sign in', fieldError: 'No account' }
  const { container, rerender } = render(<Form step={{ title: 'Sign in' }} />)
  rerender(<Form step={step} />)
  const field = screen.getByRole('textbox', { name: 'Name' })
  fireEvent.input(field, { target: { value: 'hana@example.com' } })

  // Act
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(100))
  reportRequest(500)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(field.closest('.cl-formField')).toHaveAttribute('data-edited')
  expect(screen.getByText('No answer: refused')).toBeVisible()
})

test('nobody hears of a mistake while Clerk asks for a proof, and the time of the proof is not slow', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { container } = render(<Form step={{ title: 'Enter your password' }} />)
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(100))

  // Act: the server wants a proof, and somebody needs eight seconds for it.
  reportRequest(401)
  const proof = document.createElement('div')
  proof.id = 'cl-modal-captcha-wrapper'
  document.body.append(proof)
  await act(async () => vi.advanceTimersByTimeAsync(8_000))
  const saidDuring = screen.queryByText(/^No answer/)
  proof.remove()
  await act(async () => vi.advanceTimersByTimeAsync(2_000))

  // Assert
  expect(saidDuring).toBeNull()
  expect(screen.queryByText(/^No answer/)).toBeNull()
})

test('in Safari a password that needs longer is not called unanswered', async () => {
  // Arrange
  watchRequests({ hasStatus: false })
  const { container } = render(<Form step={{ title: 'Enter your password' }} />)

  // Act
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(4_000))

  // Assert
  expect(screen.queryByText(/^No answer/)).toBeNull()
})

test('without a connection Safari says so at once', async () => {
  // Arrange
  watchRequests({ hasStatus: false })
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const { container } = render(<Form step={{ title: 'Enter your password' }} />)

  // Act
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: form')).toBeVisible()
})

test('a new code that was not sent is reported', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const Code = () => {
    const [trouble, setTrouble] = useState<string | null>(null)
    const formRef = useFormCare(setTrouble)
    return (
      <div ref={formRef}>
        <h1 className="cl-headerTitle">Check your email</h1>
        <form>
          <button type="button" className="cl-formResendCodeLink">
            Send a new one
          </button>
        </form>
        <p>{trouble}</p>
      </div>
    )
  }
  render(<Code />)

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Send a new one' }))
  await act(async () => vi.advanceTimersByTimeAsync(100))
  reportRequest(0)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('code')).toBeVisible()
})

test('a reason counts also when Clerk writes it into the second place of the field', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const Field = ({ isAnswered }: { isAnswered: boolean }) => {
    const [trouble, setTrouble] = useState<string | null>(null)
    const formRef = useFormCare(setTrouble)
    return (
      <div ref={formRef}>
        <h1 className="cl-headerTitle">Sign in</h1>
        <form>
          <div className="cl-formField">
            <input
              aria-label="Name"
              aria-describedby={isAnswered ? 'second' : undefined}
            />
            <p id="first" className="cl-formFieldErrorText">
              Enter a name.
            </p>
            {isAnswered ? (
              <p id="second" className="cl-formFieldErrorText">
                No account has this name.
              </p>
            ) : null}
          </div>
          <button type="submit">Continue</button>
        </form>
        <p>trouble: {trouble ?? 'none'}</p>
      </div>
    )
  }
  const { container, rerender } = render(<Field isAnswered={false} />)

  // Act
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(100))
  rerender(<Field isAnswered />)
  reportRequest(422)
  await act(async () => vi.advanceTimersByTimeAsync(1_500))

  // Assert
  expect(screen.getByText('trouble: none')).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
})

test('a refused password keeps its reason also when somebody sets a new one after "Forgot password"', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const NewPassword = () => {
    const formRef = useFormCare(() => undefined)
    return (
      <div ref={formRef}>
        <h1 className="cl-headerTitle">Set a new password</h1>
        <form>
          <div className="cl-formField">
            <input name="password" aria-label="New password" />
          </div>
          <div className="cl-formField">
            <input name="confirmPassword" aria-label="The same again" />
          </div>
          <button type="submit">Save</button>
        </form>
      </div>
    )
  }
  const { container } = render(<NewPassword />)
  const password = screen.getByRole('textbox', { name: 'New password' })
  for (const field of screen.getAllByRole('textbox'))
    fireEvent.input(field, { target: { value: 'password123' } })

  // Act
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(100))
  reportRequest(422)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(password).toHaveAccessibleDescription(
    'This password was not accepted. It may be in a public list of stolen passwords. Choose another one.',
  )
})

test('a new password that was typed only once is not sent, and the second field says what is missing', () => {
  // Arrange
  const hints = vi.fn()
  const NewPassword = () => {
    const formRef = useFormCare(() => undefined, hints)
    return (
      <div ref={formRef}>
        <h1 className="cl-headerTitle">Set a new password</h1>
        <form>
          <div className="cl-formField">
            <input name="password" aria-label="New password" />
          </div>
          <div className="cl-formField">
            <input name="confirmPassword" aria-label="The same again" />
          </div>
        </form>
      </div>
    )
  }
  const { container } = render(<NewPassword />)
  fireEvent.input(screen.getByRole('textbox', { name: 'New password' }), {
    target: { value: 'long enough 1' },
  })

  // Act
  const wasSent = fireEvent.submit(container.querySelector('form')!)
  screen.getByRole('textbox', { name: 'New password' }).focus()
  screen.getByRole('textbox', { name: 'The same again' }).focus()

  // Assert
  const second = screen.getByRole('textbox', { name: 'The same again' })
  expect(wasSent).toBe(false)
  expect(second).toHaveFocus()
  expect(second).toHaveAccessibleDescription('Type the same password here.')
  expect(hints).toHaveBeenCalledWith('Type the same password here.')
})

test('a check for a person that runs unseen for long starts no endless loop', async () => {
  // Arrange
  watchRequests()
  const { container } = render(<Form step={{ title: 'Enter your password' }} />)
  const proof = document.createElement('div')
  proof.id = 'cl-modal-captcha-wrapper'
  proof.style.visibility = 'hidden'
  document.body.append(proof)
  const changes = vi.fn()
  new MutationObserver(changes).observe(container, {
    childList: true,
    subtree: true,
  })

  // Act
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(8_000))

  // Assert
  expect(screen.getByText('No answer: slow')).toBeVisible()
  expect(changes.mock.calls.length).toBeLessThan(5)
  proof.remove()
})

test('a mistake that was read and is being corrected is not followed by a second one', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { container, rerender } = render(
    <Form step={{ title: 'Enter your password' }} />,
  )
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(100))
  reportRequest(422)
  rerender(
    <Form
      step={{ title: 'Enter your password', fieldError: 'Wrong password' }}
    />,
  )
  await act(async () => vi.advanceTimersByTimeAsync(400))

  // Act: Clerk takes its reason away as soon as somebody types.
  fireEvent.input(screen.getByRole('textbox', { name: 'Name' }), {
    target: { value: 'another' },
  })
  rerender(<Form step={{ title: 'Enter your password' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(3_000))

  // Assert
  expect(screen.queryByText(/^No answer/)).toBeNull()
})

test('a new code that takes long is called slow, and the words go away when it was sent', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const Code = () => {
    const [trouble, setTrouble] = useState<string | null>(null)
    const formRef = useFormCare(setTrouble)
    return (
      <div ref={formRef}>
        <h1 className="cl-headerTitle">Check your email</h1>
        <form>
          <button type="button" className="cl-formResendCodeLink">
            Send a new one
          </button>
        </form>
        <p>trouble: {trouble ?? 'none'}</p>
      </div>
    )
  }
  render(<Code />)
  fireEvent.click(screen.getByRole('button', { name: 'Send a new one' }))
  await act(async () => vi.advanceTimersByTimeAsync(5_100))
  expect(screen.getByText('trouble: slow')).toBeVisible()

  // Act
  reportRequest(200)
  await act(async () => vi.advanceTimersByTimeAsync(100))

  // Assert
  expect(screen.getByText('trouble: none')).toBeVisible()
})

test('somebody who pressed beside the form after a lost request is not called back', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const { container } = render(<Form step={{ title: 'Enter your password' }} />)
  const field = screen.getByRole('textbox', { name: 'Name' })
  field.focus()
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(100))
  reportRequest(0)

  // Act
  field.blur()
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: form')).toBeVisible()
  expect(document.body).toHaveFocus()
})

// The next cases come from the reader of the reworked watch.

test('in Safari a right code whose next page never comes is called slow', async () => {
  // Arrange
  const reportRequest = watchRequests({ hasStatus: false })
  const { rerender } = render(<Form step={{ title: 'Check your email' }} />)

  // Act: the button goes on turning after the answer.
  rerender(<Form step={{ title: 'Check your email', isLoading: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(100))
  reportRequest(200)
  await act(async () => vi.advanceTimersByTimeAsync(5_200))

  // Assert
  expect(screen.getByText('No answer: slow')).toBeVisible()
})

test('in Safari a lost request does not bring an old mistake back to the corrected words', async () => {
  // Arrange: "No account" was the answer to the words before.
  watchRequests({ hasStatus: false })
  const step = { title: 'Sign in', fieldError: 'No account' }
  const { container, rerender } = render(<Form step={{ title: 'Sign in' }} />)
  rerender(<Form step={step} />)
  const field = screen.getByRole('textbox', { name: 'Name' })
  fireEvent.input(field, { target: { value: 'hana@example.com' } })

  // Act
  fireEvent.submit(container.querySelector('form')!)
  rerender(<Form step={{ ...step, isLoading: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(300))
  rerender(<Form step={step} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(field.closest('.cl-formField')).toHaveAttribute('data-edited')
  expect(screen.getByText('No answer: form')).toBeVisible()
})

test('a slow answer does not bring an old mistake back to the corrected words', async () => {
  // Arrange
  watchRequests()
  const step = { title: 'Enter your password', fieldError: 'Wrong password' }
  const { container, rerender } = render(
    <Form step={{ title: 'Enter your password' }} />,
  )
  rerender(<Form step={step} />)
  const field = screen.getByRole('textbox', { name: 'Name' })
  fireEvent.input(field, { target: { value: 'another' } })

  // Act
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(5_200))

  // Assert
  expect(field.closest('.cl-formField')).toHaveAttribute('data-edited')
  expect(screen.getByText('No answer: slow')).toBeVisible()
})

test.each([
  { ending: 'is lost', status: 0, says: 'code' },
  { ending: 'is sent', status: 200, says: 'none' },
  { ending: 'is not asked for', status: null, says: 'none' },
])(
  'when the step for a code opens and the first code $ending, the page says: $says',
  async ({ status, says }) => {
    // Arrange
    const reportRequest = watchRequests()
    const Code = ({ isOpen }: { isOpen: boolean }) => {
      const [trouble, setTrouble] = useState<string | null>(null)
      const formRef = useFormCare(setTrouble)
      return (
        <div ref={formRef}>
          <h1 className="cl-headerTitle">
            {isOpen ? 'Check your email' : 'Sign in'}
          </h1>
          <form>
            {isOpen ? (
              <button type="button" className="cl-formResendCodeLink">
                Send a new one
              </button>
            ) : null}
          </form>
          <p>trouble: {trouble ?? 'none'}</p>
        </div>
      )
    }
    const { rerender } = render(<Code isOpen={false} />)

    // Act
    rerender(<Code isOpen />)
    await act(async () => vi.advanceTimersByTimeAsync(100))
    if (status !== null) reportRequest(status)
    await act(async () => vi.advanceTimersByTimeAsync(6_000))

    // Assert
    expect(screen.getByText(`trouble: ${says}`)).toBeVisible()
  },
)

test('somebody who comes back from Google finds the form without old words', async () => {
  // Arrange
  watchRequests()
  const { rerender } = render(<Form step={{ title: 'Sign in' }} />)
  rerender(
    <Form step={{ title: 'Sign in', isLoading: true, isGoogle: true }} />,
  )
  await act(async () => vi.advanceTimersByTimeAsync(5_100))
  expect(screen.getByText('No answer: slow')).toBeVisible()

  // Act
  act(() => {
    window.dispatchEvent(
      Object.assign(new Event('pageshow'), { persisted: true }),
    )
  })

  // Assert
  expect(screen.queryByText(/^No answer/)).toBeNull()
})

test('in Safari the words about a lost password request go away when the answer comes after all', async () => {
  // Arrange
  const reportRequest = watchRequests({ hasStatus: false })
  const { container } = render(<Form step={{ title: 'Enter your password' }} />)
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(5_200))
  expect(screen.getByText('No answer: form')).toBeVisible()

  // Act
  reportRequest(200)
  await act(async () => vi.advanceTimersByTimeAsync(500))

  // Assert
  expect(screen.queryByText(/^No answer/)).toBeNull()
})

test('"Too many tries" of the press before does not hide that this one is slow', async () => {
  // Arrange
  watchRequests()
  const { container } = render(
    <Form step={{ title: 'Enter your password', alert: 'Too many tries.' }} />,
  )

  // Act
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(5_200))

  // Assert
  expect(screen.getByText('No answer: slow')).toBeVisible()
})

test('the button for Google has the focus after a lost request also when a press gives it none', async () => {
  // Arrange: Safari takes the focus from the field and gives it to nobody.
  watchRequests({ hasStatus: false })
  const { rerender } = render(<Form step={{ title: 'Sign in' }} />)
  const field = screen.getByRole('textbox', { name: 'Name' })
  field.focus()
  field.blur()

  // Act
  rerender(
    <Form step={{ title: 'Sign in', isLoading: true, isGoogle: true }} />,
  )
  await act(async () => vi.advanceTimersByTimeAsync(300))
  rerender(<Form step={{ title: 'Sign in' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(1_300))

  // Assert
  expect(screen.getByText('No answer: google')).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Continue with Google' }),
  ).toHaveFocus()
})

// The next cases come from the critique of the running pages.

test('a corrected field is not described by its old mistake any more, and gets it back when the answer is the same', async () => {
  // Arrange
  const reportRequest = watchRequests()
  const Linked = () => {
    const formRef = useFormCare(() => undefined)
    return (
      <div ref={formRef}>
        <h1 className="cl-headerTitle">Sign in</h1>
        <form>
          <div className="cl-formField">
            <input aria-label="Name" aria-describedby="reason" />
            <p id="reason" className="cl-formFieldErrorText">
              No account has this name.
            </p>
          </div>
          <button type="submit">Continue</button>
        </form>
      </div>
    )
  }
  const { container } = render(<Linked />)
  const field = screen.getByRole('textbox', { name: 'Name' })
  expect(field).toHaveAccessibleDescription('No account has this name.')

  // Act
  fireEvent.input(field, { target: { value: 'hana_kato' } })
  expect(field).not.toHaveAccessibleDescription()
  fireEvent.submit(container.querySelector('form')!)
  await act(async () => vi.advanceTimersByTimeAsync(100))
  reportRequest(422)
  await act(async () => vi.advanceTimersByTimeAsync(400))

  // Assert
  expect(field).toHaveAccessibleDescription('No account has this name.')
})

test('Enter in the boxes for the code presses Continue', () => {
  // Arrange
  const press = vi.fn()
  const Code = () => {
    const formRef = useFormCare(() => undefined)
    return (
      <div ref={formRef}>
        <h1 className="cl-headerTitle">Check your email</h1>
        <div className="cl-otpCodeField">
          <input aria-label="Enter verification code" />
        </div>
        <button className="cl-formButtonPrimary" onClick={press}>
          Continue
        </button>
      </div>
    )
  }
  render(<Code />)

  // Act
  fireEvent.keyDown(
    screen.getByRole('textbox', { name: 'Enter verification code' }),
    { key: 'Enter' },
  )
  fireEvent.keyDown(
    screen.getByRole('textbox', { name: 'Enter verification code' }),
    { key: 'Enter', repeat: true },
  )

  // Assert
  expect(press).toHaveBeenCalledTimes(1)
})
