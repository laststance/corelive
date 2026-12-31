import {
  dehydrate,
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { markAccountDeleted } from '@/lib/deletedAccountMark'

import { AccountHydration } from './AccountHydration'

/** What Clerk says about the browser's session. */
const clerk = vi.hoisted((): { isLoaded: boolean; userId?: string | null } => ({
  isLoaded: true,
}))
vi.mock('@clerk/nextjs', () => ({ useAuth: () => clerk }))
afterEach(cleanup)

/** Shows what the cache holds. */
function Journal() {
  return <p>{useQueryClient().getQueryData<string>(['journal']) ?? 'Empty'}</p>
}

// Value: protects=the Home of one person on a shared computer; fails_when=a page that the server made for one account fills the cache of another one; no_claim=when Clerk notices a new account.
test.each([
  { who: 'the same account', isLoaded: true, userId: 'user_1', shown: 'Plan' },
  { who: 'another account', isLoaded: true, userId: 'user_2', shown: 'Empty' },
  { who: 'nobody', isLoaded: true, userId: null, shown: 'Empty' },
  { who: 'nobody yet', isLoaded: false, userId: undefined, shown: 'Empty' },
])(
  'a page made for one account shows "$shown" when $who is signed in',
  ({ isLoaded, userId, shown }) => {
    // Arrange
    Object.assign(clerk, { isLoaded, userId })
    const server = new QueryClient()
    server.setQueryData(['journal'], 'Plan')

    // Act
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AccountHydration accountId="user_1" state={dehydrate(server)}>
          <Journal />
        </AccountHydration>
      </QueryClientProvider>,
    )

    // Assert
    expect(screen.getByText(shown)).toBeVisible()
  },
)

// Value: protects=the lines of a deleted account while Clerk still knows its sign-in; fails_when=a page that the server made before the deletion arrives later, or comes back with the Back button, and shows them; no_claim=how such a page arrives.
test.each([
  { browser: 'a browser', userId: 'user_3', takesCookies: true },
  {
    browser: 'a browser that refuses the mark',
    userId: 'user_4',
    takesCookies: false,
  },
])(
  'a page of a deleted account shows none of its lines in $browser',
  ({ userId, takesCookies }) => {
    // Arrange
    Object.assign(clerk, { isLoaded: true, userId })
    if (!takesCookies)
      vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {})
    markAccountDeleted(userId)
    const server = new QueryClient()
    server.setQueryData(['journal'], 'Plan')

    // Act
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AccountHydration accountId={userId} state={dehydrate(server)}>
          <Journal />
        </AccountHydration>
      </QueryClientProvider>,
    )

    // Assert
    expect(screen.getByText('Empty')).toBeVisible()
    vi.restoreAllMocks()
  },
)
