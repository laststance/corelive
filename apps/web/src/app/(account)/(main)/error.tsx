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
import { cn } from '@/lib/utils'

import { PageHeader } from './_components/PageHeader'
import { HelpTopic } from './_components/PageHelp'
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
  const { pageRef, failure } = usePageFailure(props)

  return (
    <div ref={pageRef}>
      <PageHeader
        title={PAGE_TITLES[pathname] ?? 'CoreLive Dashboard'}
        helpAbout="failure"
        help={
          <>
            <HelpTopic question="What can I do when a page does not open?">
              Press Try again. If it fails again, open another page from the
              menu of the Dashboard. Each page is on its own, so the others
              usually still work.
            </HelpTopic>
            <HelpTopic question="Are my finished lines safe?">
              A failed page does not delete them. If you just changed something,
              check it when the page is back.
            </HelpTopic>
          </>
        }
      />
      <div className={cn(PAGE_WIDTH_CLASS, 'py-8')}>
        {/* One width for all parts, whatever the size of their text. */}
        <div className="max-w-xl">
          <h2 data-message-title tabIndex={-1} className="type-h3 outline-none">
            {PAGE_FAILURE_TITLE}
          </h2>
          <div className="type-body mb-6 mt-2 text-pretty text-muted-foreground">
            <PageFailureText failure={failure} />
          </div>
          <PageFailureActions
            failure={failure}
            exits={[
              { href: '/home', label: 'Go to Dashboard' },
              { href: '/skill-tree', label: 'Go to Skill Tree' },
            ]}
          />
          <div className="type-small mt-6 border-t pt-4 text-muted-foreground">
            <PageFailureNote
              digest={props.error.digest}
              isOffline={failure.recovery.state !== 'failed'}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
