import type { MetadataRoute } from 'next'

/** Every page that a visitor can read without an account. */
const PUBLIC_PATHS = ['/', '/download', '/privacy'] as const

/** Lists the public pages for search engines. */
export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PATHS.map((path) => ({
    url: new URL(path, 'https://www.corelive.app').href,
  }))
}
