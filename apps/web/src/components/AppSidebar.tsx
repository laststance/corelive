'use client'

import { useUser } from '@clerk/nextjs'
import { StageLabel } from '@corelive/live-editor/ui/StageLabel'
import {
  BookOpen,
  ChevronDown,
  Download,
  LayoutDashboard,
  Settings,
  Sparkles,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Suspense, useRef, useState, type MouseEventHandler } from 'react'
import { flushSync } from 'react-dom'

import { Category } from '@/app/(account)/(main)/home/_components/Category'
import { CategoryManageDialog } from '@/app/(account)/(main)/home/_components/CategoryManageDialog'
import { CategoryNoticeLine } from '@/app/(account)/(main)/home/_components/CategoryNoticeLine'
import { LogoutButton } from '@/app/(account)/(main)/home/_components/LogoutButton'
import { useIsElectron } from '@/components/auth/ElectronLoginForm'
import { MacDownloadLink } from '@/components/MacDownloadLink'
import { ThemeSelectorMenuItem } from '@/components/ThemeSelectorMenuItem'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import { useCategorySync } from '@/hooks/useCategorySync'
import { useIsJournalInView } from '@/hooks/useIsJournalInView'
import { isPlainLinkClick } from '@/lib/isPlainLinkClick'
import { showJournal } from '@/lib/showJournal'

/**
 * Displays the Journal menu item during prerender and after its URL is available.
 * @example <JournalMenuLink isActive={isJournalActive} onClick={handleJournalClick} />
 */
function JournalMenuLink({
  href = '/home#journal',
  isActive,
  onClick,
}: {
  href?: string
  isActive: boolean
  onClick: MouseEventHandler<HTMLAnchorElement>
}) {
  return (
    <SidebarMenuButton asChild isActive={isActive}>
      <Link
        href={href}
        aria-current={isActive ? 'location' : undefined}
        onClick={onClick}
      >
        <BookOpen className="size-4" />
        <span>Journal</span>
      </Link>
    </SidebarMenuButton>
  )
}

/**
 * Preserves journal filters from the current Dashboard URL once the router is ready.
 * @example <FilteredJournalMenuLink isActive={isJournalActive} onClick={handleJournalClick} />
 */
function FilteredJournalMenuLink({
  isActive,
  onClick,
}: {
  isActive: boolean
  onClick: MouseEventHandler<HTMLAnchorElement>
}) {
  const searchParams = useSearchParams()
  const journalParams = new URLSearchParams()
  // Opening the journal closes day detail while retaining its search and category.
  for (const key of [
    'search',
    'category',
    'direct',
    'filter',
    'period',
    'from',
    'to',
  ]) {
    const value = searchParams.get(key)
    if (value !== null) journalParams.set(key, value)
  }
  const query = journalParams.toString()
  return (
    <JournalMenuLink
      href={query ? `/home?${query}#journal` : undefined}
      isActive={isActive}
      onClick={onClick}
    />
  )
}

/**
 * Provides account actions, navigation and category management for Dashboard.
 * The shared signed-in layout renders it beside the current page.
 * @example <AppSidebar />
 */
export const AppSidebar = function AppSidebar() {
  const { user } = useUser()
  const isElectron = useIsElectron()
  const pathname = usePathname()
  const { setOpenMobile, state } = useSidebar()
  // Here and not in the list of categories, because a closed sidebar of a phone has no list, and the page still
  // has to hear what another tab changes.
  useCategorySync()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [manageDialogOpen, setManageDialogOpen] = useState(false)
  const manageButtonRef = useRef<HTMLButtonElement>(null)
  const email = user?.emailAddresses?.[0]?.emailAddress
  const displayName = user?.firstName || email || 'Account'

  // The button that was pressed left the page header, so its counterpart takes the focus.
  useUpdateEffect(() => {
    if (state === 'expanded' && document.activeElement === document.body)
      triggerRef.current?.focus()
  }, [state])

  // Home holds the activity cards and the journal; exactly one of their links is current.
  const isJournalActive = useIsJournalInView() && pathname === '/home'
  const isDashboardActive = pathname === '/home' && !isJournalActive

  const closeMobileSidebar: MouseEventHandler<HTMLAnchorElement> = (event) => {
    if (!isPlainLinkClick(event)) return
    setOpenMobile(false)
  }
  const handleJournalClick: MouseEventHandler<HTMLAnchorElement> = (event) => {
    if (!isPlainLinkClick(event)) return
    // The open mobile menu traps focus, so it has to close before the journal can take it.
    flushSync(() => setOpenMobile(false))
    showJournal()
  }
  const handleOpenCategoryManager = (): void => {
    setManageDialogOpen(true)
  }

  return (
    <>
      <Sidebar className="border-r">
        {/* Shares the 64px page header height, so the account row lines up with the page title. */}
        <SidebarHeader className="h-16 flex-row items-center gap-1 px-4 py-0">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className="h-auto min-w-0 flex-1 justify-start gap-2 p-2 hover:bg-sidebar-accent"
              >
                <Avatar aria-hidden="true" className="size-6">
                  <AvatarImage src={user?.imageUrl} alt="" />
                  <AvatarFallback className="bg-primary text-xs text-primary-foreground">
                    {displayName.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <span className="flex-1 truncate text-left text-sm font-medium">
                  {displayName}
                </span>
                <ChevronDown className="size-4 opacity-50" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-64" align="start">
              {email && (
                <>
                  <DropdownMenuLabel className="break-all">
                    {email}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                </>
              )}
              <ThemeSelectorMenuItem />
              <LogoutButton />
              {!isElectron && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <MacDownloadLink>
                      <Download />
                    </MacDownloadLink>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {/* The page header has its own while the sidebar is closed. */}
          <SidebarTrigger
            ref={triggerRef}
            title="Hide the sidebar (⌘B)"
            className="size-9 shrink-0 text-sidebar-foreground/70 hover:bg-sidebar-accent pointer-coarse:size-11"
          />
        </SidebarHeader>

        <SidebarContent className="px-2">
          <SidebarGroup>
            <SidebarGroupContent>
              <nav aria-label="Dashboard">
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton asChild isActive={isDashboardActive}>
                      <Link
                        href="/home"
                        aria-current={isDashboardActive ? 'page' : undefined}
                        onClick={closeMobileSidebar}
                      >
                        <LayoutDashboard className="size-4" />
                        <span>Dashboard</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <Suspense
                      fallback={
                        <JournalMenuLink
                          isActive={isJournalActive}
                          onClick={handleJournalClick}
                        />
                      }
                    >
                      {pathname === '/home' ? (
                        <FilteredJournalMenuLink
                          isActive={isJournalActive}
                          onClick={handleJournalClick}
                        />
                      ) : (
                        <JournalMenuLink
                          isActive={false}
                          onClick={closeMobileSidebar}
                        />
                      )}
                    </Suspense>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton asChild isActive={pathname === '/exp'}>
                      <Link
                        href="/exp"
                        // The name says nothing to somebody new.
                        title="Your lines by category, and what today added"
                        aria-current={pathname === '/exp' ? 'page' : undefined}
                        onClick={closeMobileSidebar}
                      >
                        <Sparkles className="size-4" />
                        <span>EXP+</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </nav>
            </SidebarGroupContent>
          </SidebarGroup>

          <SidebarSeparator />
          <Category
            manageButtonRef={manageButtonRef}
            onOpenManageAction={handleOpenCategoryManager}
          />
        </SidebarContent>

        <SidebarFooter className="border-t px-4">
          {/* Outside of what scrolls, so the way back is in view with any number of categories. */}
          {/* EXP+ has it below its circles, near the change. */}
          {pathname === '/exp' ? null : (
            <CategoryNoticeLine className="px-2 py-1" />
          )}
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild isActive={pathname === '/settings'}>
                <Link
                  href="/settings"
                  aria-current={pathname === '/settings' ? 'page' : undefined}
                  onClick={closeMobileSidebar}
                >
                  <Settings className="size-4" />
                  <span>Settings</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          {/* The head belongs to the account, so the name has its place here. */}
          <p className="px-2 pb-1 type-small font-medium text-muted-foreground">
            CoreLive <StageLabel />
          </p>
        </SidebarFooter>
      </Sidebar>
      <CategoryManageDialog
        open={manageDialogOpen}
        onOpenChange={setManageDialogOpen}
        openerRef={manageButtonRef}
      />
    </>
  )
}
