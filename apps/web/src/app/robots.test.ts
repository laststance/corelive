import { expect, test } from 'vitest'

import robots from './robots'
import sitemap from './sitemap'

test('search engines find the public pages and stay out of the pages with an account', () => {
  // Arrange / Act
  const { rules, sitemap: sitemapAddress } = robots()

  // Assert
  const addresses = sitemap().map((page) => page.url)
  expect(addresses.filter((address) => !address.includes('/help'))).toEqual([
    'https://www.corelive.app/',
    'https://www.corelive.app/download',
    'https://www.corelive.app/privacy',
  ])
  expect(addresses).toContain('https://www.corelive.app/help')
  expect(addresses).toContain('https://www.corelive.app/help/undo')
  expect(addresses).toContain(
    'https://www.corelive.app/help/reference/agent-tools',
  )
  // A row is part of its page and no page of its own.
  expect(addresses.filter((address) => address.includes('#'))).toEqual([])
  expect(sitemapAddress).toBe('https://www.corelive.app/sitemap.xml')
  expect(rules).toEqual({
    userAgent: '*',
    allow: '/',
    disallow: [
      '/api/',
      '/desktop-auth',
      '/home',
      '/login-shell',
      '/oauth/',
      '/settings',
      '/skill-tree',
    ],
  })
})
