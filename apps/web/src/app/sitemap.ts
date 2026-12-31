import type { MetadataRoute } from 'next'

import { helpAddresses } from './(site)/help/_content'

/** Every page that a visitor can read without an account. */
const PUBLIC_PATHS = [
  '/',
  '/download',
  '/privacy',
  // Rows of a reference page are part of that page.
  ...helpAddresses().filter((address) => !address.includes('#')),
]

/** Lists the public pages for search engines. */
export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PATHS.map((path) => ({
    url: new URL(path, 'https://www.corelive.app').href,
  }))
}
