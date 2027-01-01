import './layout.css'

import type * as React from 'react'

import { OfflineNoticeWithViews } from '@/app/(account)/(main)/_components/OfflineNoticeWithViews'
import { AppSidebar } from '@/components/AppSidebar'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { DashboardAppearanceProvider } from '@/providers/DashboardAppearanceProvider'

/** Target of the skip link; the page content starts here. */
const MAIN_CONTENT_ID = 'main-content'

/**
 * Shared layout for all routes under the `(main)` Route Group.
 * Wraps children with the SidebarProvider and renders the AppSidebar.
 * The account's theme is applied here and not for every route: a desktop sign-in window has a
 * separate browser store, and only a dashboard screen may import a legacy theme from it.
 * Route Group parentheses mean this layout applies to `/home`, `/exp` and
 * `/settings` without adding segments to the URL.
 */
export default function MainLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <DashboardAppearanceProvider>
      <SidebarProvider>
        {/* First Tab stop: jumps past the sidebar links. Visible only while focused. */}
        <a
          href={`#${MAIN_CONTENT_ID}`}
          className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:px-4 focus:py-2"
        >
          Skip to content
        </a>
        <AppSidebar />
        {/* min-w-0: wide content, such as a long address in a line, scrolls inside instead of widening the page. */}
        <SidebarInset
          id={MAIN_CONTENT_ID}
          tabIndex={-1}
          className="group/page min-w-0 outline-none"
        >
          {children}
          <OfflineNoticeWithViews />
        </SidebarInset>
      </SidebarProvider>
    </DashboardAppearanceProvider>
  )
}
