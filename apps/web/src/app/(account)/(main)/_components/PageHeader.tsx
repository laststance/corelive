'use client'

import { useRef, type ComponentProps, type ReactNode } from 'react'

import { SidebarTrigger, useSidebar } from '@/components/ui/sidebar'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import { cn } from '@/lib/utils'

import { PageHelp, type HelpSubject } from './PageHelp'
import { PAGE_WIDTH_CLASS } from './pageWidth'

interface PageHeaderProps {
  title: string
  /** Controls of this page, left of "Help". */
  actions?: ReactNode
  /** The page uses the whole window, like the Skill Tree, and not the 1180px column. */
  isWide?: boolean
  /** The one thing to do from this page. It stands at the end, after Help. */
  mainAction?: ReactNode
  /** Questions about this page, which Help answers first. */
  help?: ReactNode
  /** More of them, under a title of their own. */
  helpGroup?: ComponentProps<typeof PageHelp>['group']
  /** What the page shows, so Help explains its colors and keys and not the ones of the heatmap. */
  helpAbout?: HelpSubject
}

/**
 * Top bar with the page's `<h1>`, its actions and Help.
 *
 * Dashboard, Skill Tree and Settings render it, so the title keeps one size and place between pages.
 * The sidebar button is here only while the sidebar is closed; the open sidebar has its own.
 * @param title - Page name shown as the heading.
 * @example
 * <PageHeader title="Dashboard" actions={<JournalSearchButton />} />
 */
export function PageHeader({
  title,
  actions,
  mainAction,
  isWide,
  help,
  helpGroup,
  helpAbout,
}: PageHeaderProps) {
  const { isMobile, state } = useSidebar()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const isSidebarClosed = isMobile || state === 'collapsed'

  // The button that was pressed went away with the sidebar, so its counterpart takes the focus.
  useUpdateEffect(() => {
    const { activeElement } = document
    // The closed sidebar is inert, but the browser takes the focus out of it only later.
    if (
      state === 'collapsed' &&
      (activeElement === document.body || activeElement?.closest('[inert]'))
    )
      triggerRef.current?.focus()
  }, [state])

  return (
    <header className="window-drag-region sticky top-0 z-20 h-16 shrink-0 border-b bg-background">
      <div
        className={cn(
          'flex h-full items-center gap-2',
          isWide ? 'px-4 sm:px-6' : PAGE_WIDTH_CLASS,
        )}
      >
        {isSidebarClosed ? (
          <SidebarTrigger
            ref={triggerRef}
            className="no-drag pointer-coarse:size-11 -ml-2 size-9"
          />
        ) : null}
        <h1 className="type-h2 min-w-0 truncate font-semibold max-[360px]:text-lg">
          {title}
        </h1>
        <div
          className={cn(
            'no-drag ml-auto flex shrink-0 items-center gap-1 max-[360px]:gap-0',
            // A button without a border ends where its word ends.
            !mainAction && 'sm:-mr-2',
          )}
        >
          {actions}
          <PageHelp about={helpAbout} group={helpGroup}>
            {help}
          </PageHelp>
          {mainAction}
        </div>
      </div>
    </header>
  )
}
