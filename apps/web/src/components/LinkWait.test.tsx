import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { LinkWait } from './LinkWait'

const link = vi.hoisted(() => ({ pending: false }))
vi.mock('next/link', () => ({ useLinkStatus: () => link }))

// Value: protects=a pressed link never looks dead; fails_when=nothing turns while its page is on its way, or a screen reader hears the sign as a part of the name; no_claim=how long a page takes.
test('a pressed link shows that its page is on its way, and keeps its name', () => {
  // Arrange
  link.pending = false
  const { rerender, container } = render(
    <a href="/help">
      <LinkWait />
      Help
    </a>,
  )
  expect(container.querySelector('[data-link-wait]')).toBeNull()

  // Act
  link.pending = true
  rerender(
    <a href="/help">
      <LinkWait />
      Help
    </a>,
  )

  // Assert
  expect(container.querySelector('[data-link-wait]')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Help' })).toBeVisible()
})
