// @vitest-environment node
import {
  getRewrittenUrl,
  unstable_getResponseFromNextConfig,
} from 'next/experimental/testing/server'
import { describe, expect, it, test } from 'vitest'

import nextConfig from '../next.config.js'

import { GET } from './app/known-address/[name]/route'

describe('next.config redirects', () => {
  it.each(['/write', '/live-editor', '/braindump'])(
    'leaves the retired editor URL %s without a redirect',
    async (pathname) => {
      // Arrange
      const url = `https://corelive.app${pathname}`

      // Act
      const response = await unstable_getResponseFromNextConfig({
        url,
        nextConfig,
      })

      // Assert
      expect(response.headers.get('location')).toBeNull()
    },
  )

  it('redirects the old Electron sign-in window to the login shell', async () => {
    // Arrange
    const url = 'https://corelive.app/floating-navigator'

    // Act
    const response = await unstable_getResponseFromNextConfig({
      url,
      nextConfig,
    })

    // Assert
    expect(response.status).toBe(308)
    expect(response.headers.get('location')).toBe(
      'https://corelive.app/login-shell',
    )
  })

  it.each([
    ['/skill-tree', '/exp'],
    ['/skill-tree?a=b', '/exp?a=b'],
    ['/help/skill-tree', '/help/exp'],
  ])('leads %s to %s for good', async (from, to) => {
    // Arrange
    const url = `https://corelive.app${from}`

    // Act
    const response = await unstable_getResponseFromNextConfig({
      url,
      nextConfig,
    })

    // Assert
    expect(response.status).toBe(308)
    expect(response.headers.get('location')).toBe(`https://corelive.app${to}`)
  })
})

// Value: protects=an address whose meaning is known opens its page; fails_when=a known name ends on "There is no page at this address", or a part of a foreign address travels along; no_claim=that the pages themselves come first, which QA covers.
test.each([
  ['/signup', '/sign-up'],
  ['/signin', '/login'],
  ['/log-in', '/login'],
  ['/docs', '/help'],
  ['/support', '/help'],
  ['/changelog', '/download'],
  ['/journal', '/home#journal'],
  ['/exp+', '/exp'],
  ['/skills', '/exp'],
  ['/signin?redirect_url=https://example.com/', '/login'],
])('"%s" opens %s', async (address, page) => {
  // Arrange
  const url = `https://corelive.app${address}`

  // Act
  const found = getRewrittenUrl(
    await unstable_getResponseFromNextConfig({ url, nextConfig }),
  )
  const name = found?.split('?')[0]?.split('/known-address/')[1] ?? ''
  const answer = await GET(new Request(url), {
    params: Promise.resolve({ name }),
  })

  // Assert
  expect(answer.status).toBe(307)
  expect(answer.headers.get('location')).toBe(page)
})

// The server ignores capital letters in a rule (the guide to redirects of Next.js says so), and the helper above does not. So this begins at the route.
test.each([
  ['Download', '/download'],
  ['HELP', '/help'],
  ['Dashboard', '/home'],
  ['SignUp', '/sign-up'],
])('"/%s" opens %s, whatever its capital letters', async (name, page) => {
  // Act
  const answer = await GET(new Request(`https://corelive.app/${name}`), {
    params: Promise.resolve({ name }),
  })

  // Assert
  expect(answer.status).toBe(307)
  expect(answer.headers.get('location')).toBe(page)
})

test.each(['/skil-tree', '/expp', '/sign-out', '/signups', '/help/docs'])(
  '"%s" is no certain name, so the page of wrong addresses asks',
  async (address) => {
    // Act
    const answer = await unstable_getResponseFromNextConfig({
      url: `https://corelive.app${address}`,
      nextConfig,
    })

    // Assert
    expect(getRewrittenUrl(answer)).toBeNull()
    expect(answer.headers.get('location')).toBeNull()
  },
)
