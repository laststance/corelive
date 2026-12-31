import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { WrongAddress } from './WrongAddress'

const address = vi.hoisted(() => ({ pathname: '/' }))
vi.mock('next/navigation', () => ({ usePathname: () => address.pathname }))
vi.mock('@/lib/cameFromThisSite', () => ({ cameFromThisSite: () => true }))

// Value: protects=nothing that somebody pasted into the address bar ends in a public report; fails_when=a name, a token or a finished line is written into the link to GitHub; no_claim=what a person adds to the report.
test.each([
  ['/hana@example.com', 'not shown here, because it can be private'],
  ['/call-the-doctor', 'not shown here, because it can be private'],
  ['/journ@l', 'not shown here, because it can be private\nNear to: /home'],
  [
    '/skil-tree',
    'not shown here, because it can be private\nNear to: /skill-tree',
  ],
  ['/home/Call%20the%20doctor', '/home/…'],
])('the report about "%s" says: %s', (pathname, written) => {
  // Arrange
  address.pathname = pathname

  // Act
  render(<WrongAddress />)

  // Assert
  const report = new URL(
    screen
      .getByRole('link', { name: /Report it on GitHub/ })
      .getAttribute('href') ?? '',
  )
  expect(report.searchParams.get('body')).toBe(
    `Address: ${written}\n\nWhat I did before:`,
  )
})
