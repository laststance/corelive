import { StageLabel } from '@corelive/live-editor/ui/StageLabel'
import Image from 'next/image'
import type { ReactNode } from 'react'

import appIcon from '@/app/(site)/_components/app-icon.png'

/**
 * One message on an otherwise empty page: what happened, what is still there, and what to press.
 *
 * The error pages, the page for a wrong address, and the browser pages of the Mac app's sign-in use it,
 * so that all of them look the same.
 * @param title - What happened, as the heading of the page.
 * @param children - One or two sentences.
 * @param actions - Buttons, the most useful one first.
 * @param note - Quiet text below the buttons, such as a code for a report.
 * @param product - What failed or waits: the website, or the Mac app that opened this page.
 * @example
 * <MessageCard title="There is no page here" actions={<Button>Go to Dashboard</Button>}>
 *   The address may have a typing mistake.
 * </MessageCard>
 */
export function MessageCard({
  title,
  children,
  actions,
  note,
  product = 'CoreLive Dashboard',
}: {
  title: string
  children: ReactNode
  actions?: ReactNode
  note?: ReactNode
  product?: 'CoreLive' | 'CoreLive Dashboard'
}) {
  return (
    // The top stays where it is when an answer below opens.
    <main className="flex min-h-svh items-start justify-center bg-background p-4 pt-[max(1rem,22svh)]">
      <div className="w-full max-w-md rounded-xl border bg-card p-6 text-card-foreground sm:p-8">
        <p className="type-small mb-4 flex items-center gap-2 font-medium text-muted-foreground">
          <Image
            src={appIcon}
            alt=""
            width={20}
            height={20}
            className="ring-foreground/10 rounded-[5px] ring-1"
          />
          <span>
            {product} <StageLabel />
          </span>
        </p>
        <h1
          data-message-title
          tabIndex={-1}
          className="type-h3 text-balance outline-none"
        >
          {title}
        </h1>
        <div className="type-body mt-2 space-y-2 text-pretty text-muted-foreground">
          {children}
        </div>
        {actions ? (
          <div className="mt-6 flex flex-wrap gap-2">{actions}</div>
        ) : null}
        {note ? (
          <div className="type-small mt-6 border-t pt-4 text-muted-foreground">
            {note}
          </div>
        ) : null}
      </div>
    </main>
  )
}
