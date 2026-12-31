'use client'

import { MessageCard } from '@/components/MessageCard'
import {
  PageFailureActions,
  PageFailureNote,
  PageFailureText,
  usePageFailure,
  type PageFailureProps,
} from '@/components/PageFailure'

/**
 * Stands in for a page outside the Dashboard that failed, such as sign-in.
 *
 * Next.js renders it. `(main)/error.tsx` does the same beside the sidebar, and `global-error.tsx`
 * catches a failure of the root layout. The way out is the start page, because the Dashboard would send
 * a person who is not signed in back to the page that failed.
 * @example
 * // Rendered by Next.js when a page throws.
 */
const RouteError = function RouteError(props: PageFailureProps) {
  const { titleRef, isConnectionLost, isTrying, hasFailedAgain, tryAgain } =
    usePageFailure(props)

  return (
    <div ref={titleRef}>
      <MessageCard
        title="This page could not open"
        actions={
          <PageFailureActions
            isTrying={isTrying}
            hasFailedAgain={hasFailedAgain}
            onTryAgain={tryAgain}
            exits={[
              { href: '/', label: 'Start page' },
              { href: '/home', label: 'Go to Dashboard' },
            ]}
          />
        }
        note={<PageFailureNote digest={props.error.digest} />}
      >
        <PageFailureText
          hasFailedAgain={hasFailedAgain}
          isConnectionLost={isConnectionLost}
        />
      </MessageCard>
    </div>
  )
}

export default RouteError
