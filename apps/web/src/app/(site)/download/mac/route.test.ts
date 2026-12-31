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

/** What a browser sends when somebody presses the button. */
const FROM_BROWSER = new Request('https://www.corelive.app/download/mac', {
  headers: { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
})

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
  const response = await GET(FROM_BROWSER)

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
  const response = await GET(FROM_BROWSER)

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
  const response = await GET(FROM_BROWSER)

  // Assert
  expect(response.headers.get('location')).toBe(RELEASES_PAGE)
})

test.each([
  ['an error page', new Response('Not Found', { status: 404 })],
  ['a page in another form', new Response('<html>Sign in</html>')],
  [
    'a release without files',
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
    const response = await GET(FROM_BROWSER)

    // Assert
    expect(response.headers.get('location')).toBe(RELEASES_PAGE)
  },
)

test('a script gets an error and never a page that it would save as a DMG', async () => {
  // Arrange
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('', { status: 503 })),
  )
  const fromCurl = new Request('https://www.corelive.app/download/mac', {
    headers: { accept: '*/*' },
  })

  // Act
  const response = await GET(fromCurl)

  // Assert
  expect(response.status).toBe(503)
  expect(response.headers.get('location')).toBeNull()
  expect(await response.text()).toBe(
    'The newest file is unknown just now. All files: https://github.com/laststance/corelive/releases\n',
  )
})

test('a script gets the newest file when it is known', async () => {
  // Arrange
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(UPDATE_FILE)),
  )
  const fromCurl = new Request('https://www.corelive.app/download/mac', {
    headers: { accept: '*/*' },
  })

  // Act
  const response = await GET(fromCurl)

  // Assert
  expect(response.headers.get('location')).toBe(
    'https://github.com/laststance/corelive/releases/download/v0.32.1/CoreLive-0.32.1-arm64.dmg',
  )
})

/** What Safari 26 on a Mac sends when somebody presses the button. */
const SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'

test.each([
  [
    'Safari gets the ZIP, which it unpacks by itself',
    '',
    SAFARI,
    'CoreLive-0.32.1-arm64-mac.zip',
  ],
  [
    'Safari gets the disk image when somebody asks for it',
    '?file=dmg',
    SAFARI,
    'CoreLive-0.32.1-arm64.dmg',
  ],
  [
    'Chrome gets the disk image',
    '',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0 Safari/537.36',
    'CoreLive-0.32.1-arm64.dmg',
  ],
  [
    'an iPhone, which sends the address to a Mac, gets the disk image',
    '',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
    'CoreLive-0.32.1-arm64.dmg',
  ],
])('%s', async (_name, query, userAgent, fileName) => {
  // Arrange
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(UPDATE_FILE)),
  )

  // Act
  const response = await GET(
    new Request(`https://www.corelive.app/download/mac${query}`, {
      headers: { accept: 'text/html,*/*;q=0.8', 'user-agent': userAgent },
    }),
  )

  // Assert
  expect(response.headers.get('location')).toBe(
    `https://github.com/laststance/corelive/releases/download/v0.32.1/${fileName}`,
  )
})

test('Safari gets the disk image of a release without a ZIP', async () => {
  // Arrange
  const withoutZip = UPDATE_FILE.replace(
    /  - url: \S+\.zip\n    sha512: \S+\n    size: \d+\n/,
    '',
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(withoutZip)),
  )

  // Act
  const response = await GET(
    new Request('https://www.corelive.app/download/mac', {
      headers: {
        accept: 'text/html',
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Safari/605.1.15',
      },
    }),
  )

  // Assert
  expect(response.headers.get('location')).toBe(
    'https://github.com/laststance/corelive/releases/download/v0.32.1/CoreLive-0.32.1-arm64.dmg',
  )
})
