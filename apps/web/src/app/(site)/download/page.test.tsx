import { cleanup, render, screen, within } from '@testing-library/react'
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
async function visitDownloadPage(
  answer: Response,
  userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0 Safari/537.36',
): Promise<void> {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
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
  // One button stands at the top and one behind the answers. Each says it for a Mac and, below the address, for a phone.
  const needs = screen.getAllByText(
    /Needs Apple silicon \(M1 or later\) and macOS 13 or later, not an Intel Mac\./,
  )
  expect(needs).toHaveLength(4)
  expect(needs[0]).toBeVisible()
  expect(screen.getAllByText('Version 0.33.0 Alpha, 128 MB')[0]).toBeVisible()
  expect(
    screen
      .getAllByRole('link', { name: 'Which Mac do I need?' })
      .map((link) => link.getAttribute('href')),
  ).toEqual(Array(4).fill('/download#which-mac'))
  expect(screen.getByText('CoreLive-0.33.0-arm64.dmg')).toBeVisible()
  expect(
    screen.getByText(/0\.33\.0 Alpha, released on December 31, 2026\./),
  ).toBeVisible()
})

test.each([
  [
    'Chrome',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0 Safari/537.36',
    [
      '1. Open the file',
      '2. Open CoreLive',
      '3. Write a line and press ⌘ Enter',
    ],
    /Double-click CoreLive in that window\. It works at once, and later it moves to Applications with one press\./,
  ],
  [
    'Safari',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    [
      '1. Allow the download',
      '2. Open CoreLive',
      '3. Write a line and press ⌘ Enter',
    ],
    /Click Downloads in the Dock, and then CoreLive/,
  ],
])(
  'the three steps say what really happens in %s, in this order',
  async (_name, userAgent, titles, secondStep) => {
    // Arrange / Act
    await visitDownloadPage(new Response(UPDATE_FILE), userAgent)

    // Assert
    const [steps] = screen.getAllByRole('list')
    expect(
      within(steps!)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent?.replace(/\u00A0/g, ' ')),
    ).toEqual(titles)
    expect(within(steps!).getByText(secondStep)).toBeVisible()
  },
)

test('without an answer of GitHub the page says so, and shows no invented version', async () => {
  // Arrange / Act
  await visitDownloadPage(new Response('', { status: 503 }))

  // Assert
  expect(
    screen.getByText(/The newest version could not be looked up just now\./),
  ).toBeVisible()
  expect(screen.queryByText(/^Version \d|arm64\.dmg/)).toBeNull()
  // Both buttons still say which Mac they are for, on a Mac and on a phone.
  const needs = screen.getAllByText(/Needs Apple silicon \(M1 or later\)/)
  expect(needs).toHaveLength(4)
  expect(needs[0]).toBeVisible()
})

test('before the download, a visitor reads that CoreLive is an alpha and what that means', async () => {
  // Arrange / Act
  await visitDownloadPage(new Response(UPDATE_FILE))

  // Assert
  expect(
    screen.getByText(
      /^CoreLive is in alpha: it changes often, and a new version can work differently\. Your notes stay in a file on your Mac\./,
    ),
  ).toBeVisible()
  expect(
    screen.getByRole('link', { name: 'What does Alpha mean?' }),
  ).toHaveAttribute('href', '/help/alpha')
})

test('the price stands beside the button, for whoever comes from a search', async () => {
  // Arrange / Act
  await visitDownloadPage(new Response(UPDATE_FILE))

  // Assert
  expect(screen.getByText(/without an account\. It is free\./)).toBeVisible()
})

test('the way back, the sign-in and the older versions are on every public page', async () => {
  // Arrange / Act
  await visitDownloadPage(new Response(UPDATE_FILE))

  // Assert
  expect(screen.getByRole('link', { name: 'CoreLive Alpha' })).toHaveAttribute(
    'href',
    '/',
  )
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/login',
  )
  expect(screen.getAllByRole('link', { name: 'All versions' })).toHaveLength(2)
})
