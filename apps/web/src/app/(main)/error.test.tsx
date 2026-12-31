import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { SidebarProvider } from '@/components/ui/sidebar'
import { log } from '@/lib/logger'

import NotFound from '../not-found'

import MainError from './error'

const session = vi.hoisted(() => ({ isLoaded: true, isSignedIn: true }))
vi.mock('@clerk/nextjs', () => ({ useUser: () => session }))

// Value: protects=one broken page leaves the sidebar and says what to press; fails_when=the message has no heading, no focus or no way out; no_claim=that Next.js keeps the layout, which QA covers.
test('a broken page of the Dashboard keeps its frame and offers two ways on', async () => {
  // Arrange
  vi.spyOn(log, 'error').mockImplementation(() => {})
  const retry = vi.fn()
  render(
    <SidebarProvider>
      <MainError error={new Error('boom')} retry={retry} />
    </SidebarProvider>,
  )

  // Assert
  expect(
    screen.getByRole('heading', { name: 'This page could not open' }),
  ).toBeVisible()
  expect(
    screen.getByRole('heading', { name: 'This page could not open' }),
  ).toHaveFocus()
  expect(screen.getByRole('alert')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Go to Dashboard' })).toHaveAttribute(
    'href',
    '/home',
  )

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

  // Assert
  expect(retry).toHaveBeenCalledTimes(1)
})

test.each([
  [true, 'Go to Dashboard', '/home', 'Search your Journal', '/home#journal'],
  // The Dashboard would only ask a visitor to sign in.
  [false, 'Start page', '/', 'Sign in', '/login'],
])(
  'a wrong address leads to pages that the person can open (signed in: %s)',
  (isSignedIn, first, firstHref, second, secondHref) => {
    // Arrange
    session.isSignedIn = isSignedIn

    // Act
    render(<NotFound />)

    // Assert
    expect(
      screen.getByRole('heading', { name: 'There is no page at this address' }),
    ).toBeVisible()
    expect(screen.getByRole('link', { name: first })).toHaveAttribute(
      'href',
      firstHref,
    )
    expect(screen.getByRole('link', { name: second })).toHaveAttribute(
      'href',
      secondHref,
    )
  },
)
