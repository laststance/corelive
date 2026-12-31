import { act, fireEvent, render, screen } from '@testing-library/react'
import type { PropsWithChildren } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { AuthLoading } from './AuthLoading'

const clerk = vi.hoisted(() => ({ hasFailed: false }))
vi.mock('@clerk/nextjs', () => ({
  ClerkFailed: ({ children }: PropsWithChildren) =>
    clerk.hasFailed ? <>{children}</> : null,
}))

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  clerk.hasFailed = false
  vi.useRealTimers()
})

// Value: protects=a person knows after three seconds that the page still works; fails_when=a slow form looks like a dead page; no_claim=how long Clerk really takes.
test('a slow form says that it takes longer than usual', () => {
  // Arrange
  render(<AuthLoading flow="sign-in" isLeaving={false} />)
  expect(screen.getByRole('status')).toHaveTextContent('Loading the form…')

  // Act
  act(() => vi.advanceTimersByTime(3_000))

  // Assert
  expect(screen.getByRole('status')).toHaveTextContent(
    'Still loading. This takes longer than usual.',
  )
  expect(screen.queryByRole('alert')).toBeNull()
})

// Value: protects=a blocker that stops the sign-in script is named at once; fails_when=the reason comes only after Clerk gave up, about eleven seconds later; no_claim=which blockers do this.
test('a blocked sign-in script gives the reason and a way to reload without a wait', () => {
  // Arrange
  render(<AuthLoading flow="sign-up" isLeaving={false} />)
  const script = document.createElement('script')
  script.src = 'https://clerk.example.com/npm/clerk.browser.js'
  // A detached type keeps the test from asking the network for the file.
  script.type = 'text/plain'
  document.body.append(script)

  // Act
  fireEvent.error(script)

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent('The form could not load')
  expect(screen.getByRole('button', { name: 'Reload the page' })).toBeVisible()
  script.remove()
})

test('a failed image elsewhere on the page does not report the form as failed', () => {
  // Arrange
  render(<AuthLoading flow="sign-in" isLeaving={false} />)
  const image = document.createElement('img')
  document.body.append(image)

  // Act
  fireEvent.error(image)

  // Assert
  expect(screen.queryByRole('alert')).toBeNull()
  image.remove()
})

test('the form that Clerk gave up on is reported as failed', () => {
  // Arrange
  clerk.hasFailed = true

  // Act
  render(<AuthLoading flow="sign-in" isLeaving={false} />)

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent('The form could not load')
})

// Value: protects=somebody who is signed in is never told that the form failed; fails_when=a slow next page shows the failure of the form; no_claim=the next page itself.
test('a signed-in person gets a link to the Dashboard when the next page is slow', () => {
  // Arrange
  render(<AuthLoading flow="sign-in" isLeaving />)
  expect(screen.getByText('Opening your page…')).toBeVisible()

  // Act
  act(() => vi.advanceTimersByTime(20_000))

  // Assert
  expect(screen.queryByText('The form could not load')).toBeNull()
  expect(screen.getByRole('link', { name: 'Go to Dashboard' })).toHaveAttribute(
    'href',
    '/home',
  )
})
