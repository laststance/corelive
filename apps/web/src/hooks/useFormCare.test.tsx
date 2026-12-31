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
    'Use 4 or more letters or digits.',
  )
  expect(username).toHaveAccessibleDescription(
    'Use 4 or more letters or digits.',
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
function watchRequests(): (responseStatus: number, startTime?: number) => void {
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
  vi.stubGlobal('PerformanceResourceTiming', Timing)
  vi.stubGlobal('PerformanceObserver', Observer)
  return (responseStatus, startTime = performance.now()): void => {
    const entry = new Timing(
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
    'Use 4 or more letters or digits.',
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
