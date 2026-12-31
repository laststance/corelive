import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import SiteLayout from '../layout'

import DownloadPage from './page'

const UPDATE_FILE = `version: 0.33.0
files:
  - url: CoreLive-0.33.0-arm64-mac.zip
    sha512: abc==
    size: 123057706
  - url: CoreLive-0.33.0-arm64.dmg
    sha512: def==
    size: 128018571
releaseDate: '2026-12-31T10:40:12.000Z'
`

/** Opens the page on a Mac while GitHub gives the answer. */
async function visitDownloadPage(answer: Response): Promise<void> {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => answer),
  )
  render(<SiteLayout>{await DownloadPage()}</SiteLayout>)
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('a visitor reads the version, the size and the Mac it needs before the download', async () => {
  // Arrange / Act
  await visitDownloadPage(new Response(UPDATE_FILE))

  // Assert
  expect(
    screen.getByText(
      /Needs an M1 chip or later and macOS 13 or later, not an Intel Mac\./,
    ),
  ).toBeVisible()
  expect(screen.getByText('Version 0.33.0, 128 MB')).toBeVisible()
  expect(
    screen.getByRole('link', { name: 'Which Mac do I have?' }),
  ).toHaveAttribute('href', '/download#which-mac')
  expect(screen.getByText('CoreLive-0.33.0-arm64.dmg')).toBeVisible()
  expect(
    screen.getByText(/0\.33\.0, released on December 31, 2026\./),
  ).toBeVisible()
})

test('the three steps lead from the file to the first line, in this order', async () => {
  // Arrange / Act
  await visitDownloadPage(new Response(UPDATE_FILE))

  // Assert
  expect(
    screen
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent?.replace(/\u00A0/g, ' ')),
  ).toEqual([
    '1. Open the file',
    '2. Drag CoreLive to Applications',
    '3. Write a line and press ⌘ Enter',
  ])
})

test('without an answer of GitHub the page says so, and shows no invented version', async () => {
  // Arrange / Act
  await visitDownloadPage(new Response('', { status: 503 }))

  // Assert
  expect(
    screen.getByText(/The newest version could not be looked up just now\./),
  ).toBeVisible()
  expect(screen.queryByText(/^Version|arm64\.dmg/)).toBeNull()
  expect(screen.getByText(/Needs an M1 chip or later/)).toBeVisible()
})

test('the way back, the sign-in and the older versions are on every public page', async () => {
  // Arrange / Act
  await visitDownloadPage(new Response(UPDATE_FILE))

  // Assert
  expect(screen.getByRole('link', { name: 'CoreLive' })).toHaveAttribute(
    'href',
    '/',
  )
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/login',
  )
  expect(screen.getAllByRole('link', { name: 'All versions' })).toHaveLength(2)
})
