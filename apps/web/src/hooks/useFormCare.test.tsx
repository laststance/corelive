import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { useFormCare } from './useFormCare'

/** What Clerk draws: a title, a field, a button that turns, and sometimes a reason. */
type Step = {
  title: string
  isLoading?: boolean
  fieldError?: string
  alert?: string
}

/** Stands in for Clerk's form with the class names that the real one has.
 * @example <Form step={{ title: 'Sign in' }} /> */
function Form({ step }: { step: Step }) {
  const [isSilent, setIsSilent] = useState(false)
  const formRef = useFormCare(setIsSilent)
  return (
    <>
      {isSilent ? <p>No answer</p> : null}
      <div ref={formRef}>
        <h1 className="cl-headerTitle">{step.title}</h1>
        {step.alert ? <div className="cl-alert">{step.alert}</div> : null}
        <form>
          <div className="cl-formField">
            <input
              aria-label="Name"
              aria-invalid={step.fieldError ? true : undefined}
            />
            {step.fieldError ? (
              <p className="cl-formFieldErrorText">{step.fieldError}</p>
            ) : null}
          </div>
          <button type="submit" className={step.isLoading ? 'cl-loading' : ''}>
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

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

// Value: protects=a lost connection is said and the keyboard is back in the field; fails_when=Continue does nothing and says nothing; no_claim=Clerk's own class names, which QA checks in a browser.
test('a press on Continue without any answer is reported, with the focus in the field', async () => {
  // Arrange
  await show([
    { title: 'Sign in' },
    { title: 'Sign in', isLoading: true },
    { title: 'Sign in' },
  ])
  expect(screen.queryByText('No answer')).toBeNull()

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(1_200))

  // Assert
  expect(screen.getByText('No answer')).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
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
  expect(screen.queryByText('No answer')).toBeNull()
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

  // Assert
  expect(field.parentElement).toHaveAttribute('data-edited')

  // Act
  rerender(<Form step={{ title: 'Sign in', isLoading: true }} />)
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Assert: the old text is still in the page while the answer is on its way.
  expect(field.parentElement).toHaveAttribute('data-edited')

  // Act
  rerender(<Form step={{ title: 'Sign in', fieldError: 'Another reason' }} />)
  await act(async () => vi.advanceTimersByTimeAsync(20))

  // Assert
  expect(field.parentElement).not.toHaveAttribute('data-edited')
  expect(field).toHaveFocus()
})
