import './layout.css'

import type * as React from 'react'

import { AppSidebar } from '@/components/AppSidebar'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'

/** Target of the skip link; the page content starts here. */
const MAIN_CONTENT_ID = 'main-content'

/**
 * Shared layout for all routes under the `(main)` Route Group.
 * Wraps children with the SidebarProvider and renders the AppSidebar.
 * Route Group parentheses mean this layout applies to `/home`, `/skill-tree` and
 * `/settings` without adding segments to the URL.
 */
export default function MainLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <SidebarProvider>
      {/* First Tab stop: jumps past the sidebar links. Visible only while focused. */}
      <a
        href={`#${MAIN_CONTENT_ID}`}
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      <AppSidebar />
      <SidebarInset id={MAIN_CONTENT_ID} tabIndex={-1} className="outline-none">
        {children}
      </SidebarInset>
    </SidebarProvider>
  )
}
