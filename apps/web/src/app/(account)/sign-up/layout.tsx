import type { ReactNode } from 'react'

import { OfflineNotice } from '@/components/OfflineNotice'

/** The links between the two forms wait without a connection, like every link, so the notice stands here too.
 * @example
 * // Rendered by Next.js around `/sign-up`.
 */
export default function SignUpLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <OfflineNotice />
    </>
  )
}
