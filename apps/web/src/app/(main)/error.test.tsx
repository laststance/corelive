import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { expect, test, vi } from 'vitest'

import { SidebarProvider } from '@/components/ui/sidebar'
import { log } from '@/lib/logger'

import NotFound from '../not-found'

import MainError from './error'

const session = vi.hoisted(() => ({ isLoaded: true, isSignedIn: true }))
vi.mock('@clerk/nextjs', () => ({ useUser: () => session }))
vi.mock('next/navigation', () => ({ usePathname: () => '/skil-tree' }))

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

// Value: protects=the page of a wrong address shows which one it was; fails_when=the address is in the prepared HTML too, which is the same for every address, so React reports a mismatch; no_claim=the prepared file of a real build, which QA opens.
test('a wrong address is printed by the browser and not by the server', () => {
  // Act
  const prepared = renderToString(<NotFound />)
  render(<NotFound />)

  // Assert
  expect(prepared).not.toContain('/skil-tree')
  expect(screen.getByText('/skil-tree')).toBeVisible()
})
