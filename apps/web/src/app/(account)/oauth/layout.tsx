import type { Metadata } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = { title: { absolute: 'Sign in | CoreLive' } }

/** Names the browser tab of the three pages that take a sign-in from the Mac app and back.
 * @example
 * // https://www.corelive.app/oauth/start
 */
export default function OAuthLayout({ children }: { children: ReactNode }) {
  return <>{children}</>
}
