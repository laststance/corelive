'use client'

import { usePathname } from 'next/navigation'

import { PAGE_FAILURE_TITLE } from '@/components/failureTitles'
import {
  PageFailureActions,
  PageFailureNote,
  PageFailureText,
  usePageFailure,
  type PageFailureProps,
} from '@/components/PageFailure'
import { useMounted } from '@/hooks/use-mounted'
import { mayBeSignedIn } from '@/lib/mayBeSignedIn'

import { SiteMessage } from './(site)/_components/SiteMessage'

/**
 * Stands in for a page outside the Dashboard that failed, such as sign-in, in the frame of the website.
 *
 * Next.js renders it. `(main)/error.tsx` does the same beside the sidebar, and `global-error.tsx`
 * catches a failure of the root layout.
 * @example
 * // Rendered by Next.js when a page throws.
 */
const RouteError = function RouteError(props: PageFailureProps) {
  const { pageRef, failure } = usePageFailure(props, 'CoreLive')
  // Without a page there is no address either, for example in a test.
  const pathname = usePathname() ?? ''
  const isMounted = useMounted()
  const isSignedIn = isMounted && mayBeSignedIn(document.cookie)
  /** The frame of the signed-in pages can fail too, and then this page stands in for them. */
  const isDashboard = /^\/(?:home|settings|skill-tree)\b/.test(pathname)

  return (
    <div ref={pageRef}>
      <SiteMessage
        title={PAGE_FAILURE_TITLE}
        isSignedIn={isSignedIn}
        actions={
          <PageFailureActions
            failure={failure}
            // The Dashboard would lead back to the page that failed when its own frame did.
            exits={
              isSignedIn && !isDashboard
                ? [{ href: '/home', label: 'Go to Dashboard' }]
                : [
                    { href: '/', label: 'Start page' },
                    { href: '/help', label: 'Help' },
                  ]
            }
          />
        }
        note={
          <PageFailureNote
            digest={props.error.digest}
            isOffline={failure.recovery.state !== 'failed'}
          />
        }
      >
        {/* Without a sidebar, nothing else says which page it was. */}
        <p className="wrap-anywhere font-mono text-base text-foreground">
          {pathname}
        </p>
        <PageFailureText failure={failure} hasLines={isDashboard} />
      </SiteMessage>
    </div>
  )
}

export default RouteError
