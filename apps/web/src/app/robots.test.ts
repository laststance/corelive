import { expect, test } from 'vitest'

import robots from './robots'
import sitemap from './sitemap'

test('search engines find the public pages and stay out of the pages with an account', () => {
  // Arrange / Act
  const { rules, sitemap: sitemapAddress } = robots()

  // Assert
  expect(sitemap().map((page) => page.url)).toEqual([
    'https://www.corelive.app/',
    'https://www.corelive.app/download',
    'https://www.corelive.app/privacy',
  ])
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
