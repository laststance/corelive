import type { ReactNode } from 'react'

import { OfflineNotice } from '@/components/OfflineNotice'
import { cn } from '@/lib/utils'

import { SiteFooter } from './SiteFooter'
import { SiteHeader } from './SiteHeader'
import { SITE_WIDTH_CLASS } from './siteWidth'
import { SkipLink } from './SkipLink'

/**
 * One message in the frame of the website: what happened, and what to press.
 *
 * An error page stands outside of every layout, so it brings the frame along. Then the way to the start
 * page, Help and the sign-in is where it always is, and the message itself needs one filled button only.
 * @param title - What happened, as the heading of the page.
 * @param children - One or two sentences, and what helps to find the right page.
 * @param actions - Buttons, the most useful one first.
 * @param note - Quiet text at the end, such as where to report it.
 * @param isSignedIn - Chooses the last link of the header.
 * @example
 * <SiteMessage title="This page could not open" actions={<Button>Try again</Button>}>
 *   <p>CoreLive made a mistake on this page.</p>
 * </SiteMessage>
 */
export function SiteMessage({
  title,
  children,
  actions,
  note,
  isSignedIn,
}: {
  title: string
  children: ReactNode
  actions?: ReactNode
  note?: ReactNode
  isSignedIn?: boolean
}) {
  return (
    <div className="group/page flex min-h-svh flex-col bg-background">
      <SkipLink target="content" />
      <SiteHeader isSignedIn={isSignedIn} />
      <main
        id="content"
        tabIndex={-1}
        className={cn(
          SITE_WIDTH_CLASS,
          'flex-1 pb-16 pt-12 outline-none sm:pt-[14svh]',
        )}
      >
        <div className="max-w-xl">
          <h1
            data-message-title
            tabIndex={-1}
            className="type-h1 text-balance leading-tight tracking-tight outline-none max-sm:text-[1.75rem]"
          >
            {title}
          </h1>
          <div className="type-lead mt-3 space-y-3 text-pretty text-muted-foreground">
            {children}
          </div>
          {actions ? <div className="mt-6">{actions}</div> : null}
          {note ? (
            <div className="type-small mt-10 border-t pt-4 text-muted-foreground">
              {note}
            </div>
          ) : null}
        </div>
      </main>
      <SiteFooter />
      <OfflineNotice />
    </div>
  )
}
