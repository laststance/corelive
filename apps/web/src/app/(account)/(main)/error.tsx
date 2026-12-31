'use client'

import { usePathname } from 'next/navigation'

import {
  PageFailureActions,
  PageFailureNote,
  PageFailureText,
  usePageFailure,
  type PageFailureProps,
} from '@/components/PageFailure'
import { cn } from '@/lib/utils'

import { PageHeader } from './_components/PageHeader'
import { PAGE_WIDTH_CLASS } from './_components/pageWidth'

/** The pages beside the sidebar, by their address. */
const PAGE_TITLES: Record<string, string> = {
  '/home': 'Dashboard',
  '/skill-tree': 'Skill Tree',
  '/settings': 'Settings',
}

/**
 * Stands in for one page of the Dashboard that failed, while the sidebar and the other pages keep working.
 * Next.js renders it inside the layout.
 * @example
 * // Rendered by Next.js when Skill Tree throws.
 */
export default function MainError(props: PageFailureProps) {
  const pathname = usePathname()
  const {
    titleRef,
    isConnectionLost,
    isServerError,
    isTrying,
    hasFailedAgain,
    tryAgain,
  } = usePageFailure(props)

  return (
    <div ref={titleRef}>
      <PageHeader title={PAGE_TITLES[pathname] ?? 'CoreLive Dashboard'} />
      <div className={cn(PAGE_WIDTH_CLASS, 'space-y-6 py-8')}>
        <div className="type-body max-w-prose space-y-2">
          <h2 data-message-title tabIndex={-1} className="type-h3 outline-none">
            This page could not open
          </h2>
          <PageFailureText
            hasFailedAgain={hasFailedAgain}
            isConnectionLost={isConnectionLost}
            isServerError={isServerError}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <PageFailureActions
            isTrying={isTrying}
            hasFailedAgain={hasFailedAgain}
            onTryAgain={tryAgain}
            exits={[
              { href: '/home', label: 'Go to Dashboard' },
              { href: '/skill-tree', label: 'Go to Skill Tree' },
            ]}
          />
        </div>
        <div className="type-small text-muted-foreground">
          <PageFailureNote digest={props.error.digest} />
        </div>
      </div>
    </div>
  )
}
