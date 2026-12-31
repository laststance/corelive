import type { MetadataRoute } from 'next'

/** Lets search engines read the public pages and keeps them out of pages that need an account. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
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
    },
    sitemap: 'https://www.corelive.app/sitemap.xml',
  }
}
