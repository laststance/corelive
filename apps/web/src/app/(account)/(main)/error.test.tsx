import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { beforeEach, expect, test, vi } from 'vitest'

import { SidebarProvider } from '@/components/ui/sidebar'
import { log } from '@/lib/logger'

import NotFound from '../../not-found'

import MainError from './error'

const address = vi.hoisted(() => ({ pathname: '/skil-tree' }))
vi.mock('next/navigation', () => ({ usePathname: () => address.pathname }))

/** Sets the public sign of Clerk by which a page can guess whether somebody is signed in. */
const playBrowser = (isSignedIn: boolean): void => {
  document.cookie = ['__client_uat', Number(isSignedIn)].join('=')
}
beforeEach(() => {
  address.pathname = '/skil-tree'
  // No test here looks into the search of the help.
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Offline')))
})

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
    document.cookie = isSignedIn ? '__client_uat=1' : '__client_uat=0'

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

// Value: protects=the button says where it leads; fails_when=a visitor presses the name of a page and meets a sign-in form without a word; no_claim=the sign-in itself.
test.each([
  [true, 'EXP+'],
  [false, 'Sign in to open EXP+'],
])(
  'a mistyped address offers the page that was meant (signed in: %s)',
  (isSignedIn, name) => {
    // Arrange
    playBrowser(isSignedIn)

    // Act
    render(<NotFound />)

    // Assert
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/exp')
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

// Value: protects=one press from a wrong address to what was meant; fails_when=a part of a page, the page above, or a rare word of the help is not found; no_claim=addresses that are added later.
test.each([
  ['/jurnal', 'Journal', '/home#journal'],
  ['/download/windows', 'Download', '/download'],
  ['/install', 'How do I install CoreLive?', '/help/install'],
  ['/help/undo-a-line', 'How do I bring a finished line back?', '/help/undo'],
])('"%s" offers "%s"', (pathname, name, href) => {
  // Arrange
  address.pathname = pathname
  playBrowser(true)

  // Act
  render(<NotFound />)

  // Assert
  expect(
    within(screen.getByRole('main')).getByRole('link', { name }),
  ).toHaveAttribute('href', href)
})

// Value: protects=somebody who wants to leave is not asked to join; fails_when=an address for signing out offers "Create account", because its name is near; no_claim=the button in Settings.
test.each(['/sign-out', '/signout', '/logout', '/log-out'])(
  '"%s" leads to the button that signs out, or says that nobody is signed in',
  (pathname) => {
    // Arrange
    address.pathname = pathname
    playBrowser(true)

    // Act
    const page = render(<NotFound />)

    // Assert
    const main = within(screen.getByRole('main'))
    expect(
      main.getByRole('link', { name: 'Sign out in Settings' }),
    ).toHaveAttribute('href', '/settings#account')
    expect(main.queryByRole('link', { name: 'Create account' })).toBeNull()
    page.unmount()

    // Act
    playBrowser(false)
    render(<NotFound />)

    // Assert
    const visitor = within(screen.getByRole('main'))
    expect(
      visitor.getByText('You are signed out in this browser.'),
    ).toBeVisible()
    expect(visitor.getByRole('link', { name: 'Start page' })).toBeVisible()
    expect(visitor.queryByRole('link', { name: 'Create account' })).toBeNull()
    expect(visitor.queryByRole('link', { name: /Settings/ })).toBeNull()
  },
)
