'use client'

import type { ReactNode } from 'react'

import { AuthFrame } from './AuthFrame'
import { useTabTitle } from './useTabTitle'

/**
 * One message in the frame of the sign-in: what happens or happened, and what to press.
 *
 * The browser pages of the Mac app's sign-in show it before and after the form, so somebody who comes from the
 * window of the app stays on one page that changes its words.
 * @param title - What happens or happened, as the heading of the page and the name of the tab.
 * @param children - One or two sentences.
 * @param actions - Buttons, the most useful one first.
 * @param note - Help, folded.
 * @example
 * <AuthNotice title="You are signed in" actions={<Button>Open CoreLive</Button>}>
 *   <p>CoreLive should be open now.</p>
 * </AuthNotice>
 */
export function AuthNotice({
  title,
  children,
  actions,
  note,
}: {
  title: string
  children: ReactNode
  actions?: ReactNode
  note?: ReactNode
}) {
  useTabTitle(title)
  return (
    <AuthFrame>
      <h1 className="type-h2 text-balance font-semibold">{title}</h1>
      <div className="type-body mt-2 space-y-3 text-pretty text-muted-foreground">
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
    </AuthFrame>
  )
}
