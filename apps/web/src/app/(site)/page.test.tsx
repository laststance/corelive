import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import StartPage from './page'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('the start page says what CoreLive is and offers the download without an account', async () => {
  // Arrange
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('', { status: 503 })),
  )

  // Act
  render(await StartPage())

  // Assert
  expect(
    screen.getByText(
      /CoreLive is a done notepad for Mac: write a line, press ⌘ Enter, and it stays with its day\./,
    ),
  ).toBeVisible()
  expect(screen.getByText(/you need no account/i)).toBeVisible()
  expect(screen.getByRole('heading', { level: 1 })).toBeVisible()
})
