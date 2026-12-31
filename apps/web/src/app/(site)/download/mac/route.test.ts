import { afterEach, expect, test, vi } from 'vitest'

import { GET } from './route'

/** The real file of v0.32.1, shortened hashes aside. */
const UPDATE_FILE = `version: 0.32.1
files:
  - url: CoreLive-0.32.1-arm64-mac.zip
    sha512: SMUXb4rZ1PVO5Km4iMpLDi7Sus4TvCLC4d71Z4npvA7Myc9oOTEdULkZcjPdwqmzri==
    size: 121487829
  - url: CoreLive-0.32.1-arm64.dmg
    sha512: ydb7f8TGHMwa6tdg8kkBEjjnBKUmsaiOdNDexGiS0qAqghU0YBGMHXuqw1s987J5hz==
    size: 126421549
path: CoreLive-0.32.1-arm64-mac.zip
sha512: SMUXb4rZ1PVO5Km4iMpLDi7Sus4TvCLC4d71Z4npvA7Myc9oOTEdULkZcjPdwqmzri==
releaseDate: '2026-11-20T12:59:47.115Z'
`

const RELEASES_PAGE = 'https://github.com/laststance/corelive/releases'

afterEach(() => {
  vi.unstubAllGlobals()
})

test('gives the DMG of the newest release and not the update archive', async () => {
  // Arrange
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(UPDATE_FILE)),
  )

  // Act
  const response = await GET()

  // Assert
  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toBe(
    'https://github.com/laststance/corelive/releases/download/v0.32.1/CoreLive-0.32.1-arm64.dmg',
  )
  expect(response.headers.get('cache-control')).toBe('no-store')
})

test('gives a release that was published a moment ago, although an older answer is kept for the pages', async () => {
  // Arrange
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_address: string, options?: RequestInit) => {
      const isKeptAnswer = options?.cache !== 'no-store'
      return new Response(
        isKeptAnswer ? UPDATE_FILE : UPDATE_FILE.replaceAll('0.32.1', '0.33.0'),
      )
    }),
  )

  // Act
  const response = await GET()

  // Assert
  expect(response.headers.get('location')).toBe(
    'https://github.com/laststance/corelive/releases/download/v0.33.0/CoreLive-0.33.0-arm64.dmg',
  )
})

test('opens the releases page when GitHub does not answer', async () => {
  // Arrange
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('fetch failed')
    }),
  )

  // Act
  const response = await GET()

  // Assert
  expect(response.headers.get('location')).toBe(RELEASES_PAGE)
})

test.each([
  ['an error page', new Response('Not Found', { status: 404 })],
  ['a page in another form', new Response('<html>Sign in</html>')],
  [
    'a release without a DMG',
    new Response("version: 0.40.0\nreleaseDate: '2027-01-01T00:00:00.000Z'\n"),
  ],
  [
    'a file name that points somewhere else',
    new Response(UPDATE_FILE.replace('CoreLive-0.32.1-arm64.dmg', '../x.dmg')),
  ],
])(
  'opens the releases page instead of a broken file for %s',
  async (_name, answer) => {
    // Arrange
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answer),
    )

    // Act
    const response = await GET()

    // Assert
    expect(response.headers.get('location')).toBe(RELEASES_PAGE)
  },
)
