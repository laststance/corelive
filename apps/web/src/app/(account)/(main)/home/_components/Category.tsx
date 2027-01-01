'use client'

import {
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query'
import { ChevronRight, Plus, Tags } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import {
  Suspense,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'

import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  useSidebar,
} from '@/components/ui/sidebar'
import { Skeleton } from '@/components/ui/skeleton'
import { useMounted } from '@/hooks/use-mounted'
import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import {
  useAutoSelectDefaultCategory,
  useSelectedCategory,
} from '@/hooks/useSelectedCategory'
import { getColorDotClass } from '@/lib/category-colors'
import { createCategoryHierarchy } from '@/lib/categoryHierarchy'
import { forgetPlainNotice, useCategoryDraft } from '@/lib/categoryNotice'
import { isPlainLinkClick } from '@/lib/isPlainLinkClick'
import { orpc } from '@/lib/orpc/client-query'
import { showJournal } from '@/lib/showJournal'
import { cn } from '@/lib/utils'
import { readWaitingPress } from '@/lib/waitingPress'
import type { CategoryWithCount } from '@/server/schemas/category'

import { CategoryCreationForm } from './CategoryCreationForm'
import { describeDayCount } from './describeDayCount'
import { useUnfoldedOnExp } from './useUnfoldedOnExp'

interface CategoryProps {
  onOpenManageAction: () => void
  /** Receives the button "Manage categories", which takes the focus back from the dialog. */
  manageButtonRef?: RefObject<HTMLButtonElement | null>
}

/**
 * Category section for the app Sidebar.
 * The shared Dashboard sidebar uses it to open filtered journals and manage categories.
 *
 * @param props - The callback that opens category management from the sidebar.
 *
 * @example
 * <Category onOpenManageAction={() => setManageOpen(true)} />
 */
export function Category(props: CategoryProps) {
  return (
    <Suspense>
      <CategoryContent {...props} />
    </Suspense>
  )
}

function CategoryContent({
  onOpenManageAction,
  manageButtonRef,
}: CategoryProps) {
  const { setOpenMobile, isMobile } = useSidebar()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const activeCategory =
    pathname === '/home' ? searchParams.get('category') : null
  const [selectedCategoryId, setSelectedCategoryId] = useSelectedCategory()
  const isClerkQueryReady = useClerkQueryReady()

  // EXP+ shows the same names and totals in the page, so the list beside it waits behind its heading.
  const isOnExp = pathname === '/exp'
  const [isUnfolded, setUnfolded] = useUnfoldedOnExp()
  const isFolded = isOnExp && !isUnfolded
  const listId = useId()

  const [addOpen, setAddOpen] = useState(false)
  const draftRef = useCategoryDraft()
  const queryClient = useQueryClient()
  const formRef = useRef<HTMLDivElement>(null)
  const addButtonRef = useRef<HTMLButtonElement>(null)

  const query = useQuery({
    ...orpc.category.list.queryOptions({}),
    enabled: isClerkQueryReady,
  })
  const { data } = query
  // The server HTML has no categories, but saved ones can already be here on the first client
  // render. Waiting for mount keeps the two renders identical.
  const isMounted = useMounted()
  const categories: CategoryWithCount[] = isMounted
    ? (data?.categories ?? [])
    : []
  const hierarchy = createCategoryHierarchy(categories)
  const roots = hierarchy.ordered.filter(
    (category) => (category.parentId ?? null) === null,
  )

  // Keep the stored writing preference separate from the explicit journal filter.
  useAutoSelectDefaultCategory(
    selectedCategoryId,
    setSelectedCategoryId,
    categories,
  )

  const handleSelect = (
    event: MouseEvent<HTMLAnchorElement>,
    categoryId: number,
  ): void => {
    // Leave the current view alone when the link opens in another tab or window.
    if (!isPlainLinkClick(event)) return

    setSelectedCategoryId(categoryId)
    forgetPlainNotice(queryClient)
    // The open mobile menu traps focus, so it has to close before the journal can take it.
    if (isMobile) flushSync(() => setOpenMobile(false))
    // While the press waits for the connection, the journal still shows the lines from before.
    if (pathname === '/home' && readWaitingPress() === null) showJournal()
  }

  const heading = (
    <>
      Categories{' '}
      {/* It is about the numbers below. Activity beside them counts 365 days, so the sums differ. */}
      {isFolded ? null : (
        <span className="ml-1 font-normal text-muted-foreground">
          all years
        </span>
      )}
    </>
  )
  return (
    <SidebarGroup>
      {isOnExp ? (
        <SidebarGroupLabel asChild>
          <button
            type="button"
            aria-expanded={isUnfolded}
            aria-controls={listId}
            className="cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-foreground pointer-coarse:h-11"
            onClick={() => setUnfolded(!isUnfolded)}
          >
            {heading}
            <ChevronRight
              aria-hidden="true"
              className={cn(
                'ml-1 transition-transform motion-reduce:transition-none',
                isUnfolded && 'rotate-90',
              )}
            />
          </button>
        </SidebarGroupLabel>
      ) : (
        <SidebarGroupLabel>{heading}</SidebarGroupLabel>
      )}
      {isFolded ? null : (
        <Popover open={addOpen} onOpenChange={setAddOpen}>
          <PopoverTrigger asChild>
            <SidebarGroupAction
              ref={addButtonRef}
              className="text-sidebar-foreground/70 hover:text-sidebar-foreground pointer-coarse:after:-inset-3 md:pointer-coarse:after:block"
              aria-label="Add category"
              title="Add category"
            >
              <Plus />
            </SidebarGroupAction>
          </PopoverTrigger>
          <PopoverContent
            ref={formRef}
            aria-labelledby="new-category-title"
            className="w-72"
            side="bottom"
            align="start"
            // A press beside it keeps it open with its name. Escape and "+" close it, and the name waits for
            // the next time.
            onInteractOutside={(event) => {
              const name = formRef.current?.querySelector('input')?.value
              if (name?.trim()) event.preventDefault()
            }}
          >
            <h2
              id="new-category-title"
              className="mb-3 type-body font-semibold"
            >
              New category
            </h2>
            <CategoryCreationForm
              categories={categories}
              autoFocus
              draftRef={draftRef}
              onCreated={() => setAddOpen(false)}
              onCancel={() => {
                draftRef.current = null
                setAddOpen(false)
              }}
            />
          </PopoverContent>
        </Popover>
      )}
      <SidebarGroupContent id={listId} hidden={isFolded}>
        {isMounted && !data ? (
          <CategoryListStatus
            query={query}
            onLoaded={() => addButtonRef.current?.focus()}
          />
        ) : null}
        <SidebarMenu>
          {/* Keep subcategories visible so every journal filter is one click away. */}
          {roots.map((category) => {
            const children = hierarchy.ordered.filter(
              (child) => child.parentId === category.id,
            )
            return (
              <SidebarMenuItem key={category.id}>
                <CategorySidebarRow
                  category={category}
                  activeCategory={activeCategory}
                  searchParams={searchParams}
                  onSelect={handleSelect}
                  path={hierarchy.paths.get(category.id) ?? category.name}
                  // The journal includes subcategories, so the number has to as well.
                  completionCount={children.reduce(
                    (total, child) => total + child.completionCount,
                    category.completionCount,
                  )}
                />
                {children.length > 0 ? (
                  <SidebarMenuSub
                    // The numbers of both levels end at one edge.
                    className="mr-0 pr-0"
                    aria-label={`${category.name} subcategories`}
                  >
                    {children.map((child) => (
                      <SidebarMenuItem key={child.id}>
                        <CategorySidebarRow
                          category={child}
                          activeCategory={activeCategory}
                          searchParams={searchParams}
                          onSelect={handleSelect}
                          path={hierarchy.paths.get(child.id) ?? child.name}
                          completionCount={child.completionCount}
                        />
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenuSub>
                ) : null}
              </SidebarMenuItem>
            )
          })}

          {/* Manage */}
          {categories.length > 0 && (
            <SidebarMenuItem>
              <SidebarMenuButton
                ref={manageButtonRef}
                className="text-sidebar-foreground/70"
                onClick={onOpenManageAction}
              >
                <Tags />
                <span>Manage categories</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

/** What stands in place of the categories: pale rows while they load, or why they are missing.
 * {@link CategoryContent} shows it until the first list is here.
 * @example <CategoryListStatus query={query} onLoaded={focusAddButton} />
 */
function CategoryListStatus({
  query: { isError, isPaused, isFetching, refetch },
  onLoaded,
}: {
  onLoaded: () => void
  query: Pick<UseQueryResult, 'isError' | 'isPaused' | 'isFetching' | 'refetch'>
}) {
  if (isPaused)
    return (
      <p role="status" className="px-2 py-1 text-sm text-sidebar-foreground/70">
        Categories show up when you are back online.
      </p>
    )
  if (isError)
    return (
      <div className="space-y-2 px-2 py-1 text-sm">
        <p role="status" className="text-sidebar-foreground/70">
          Categories could not load.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-disabled={isFetching}
          onClick={() => {
            if (isFetching) return
            // The button is gone with the failure; the keyboard goes on at "+".
            void refetch().then(({ isSuccess }) => {
              if (isSuccess) onLoaded()
            })
          }}
        >
          {isFetching ? 'Retrying…' : 'Retry categories'}
        </Button>
      </div>
    )
  return (
    <div role="status">
      <span className="sr-only">Loading categories…</span>
      {['w-24', 'w-32', 'w-20', 'w-28'].map((width) => (
        <div key={width} className="flex h-9 items-center gap-3 px-3">
          <Skeleton className="size-2 rounded-full" />
          <Skeleton className={`h-3.5 ${width}`} />
        </div>
      ))}
    </div>
  )
}

/**
 * Links an available category to its journal view at either level of the sidebar.
 * @param path - Full accessible name distinguishes same-named subcategories.
 * @param completionCount - All-time completions the link opens, subcategories included.
 * @example
 * <CategorySidebarRow category={category} activeCategory="2" searchParams={searchParams} onSelect={handleSelect} path="Work / CoreLive" completionCount={12} />
 */
function CategorySidebarRow({
  category,
  activeCategory,
  searchParams,
  onSelect,
  path,
  completionCount,
}: {
  category: CategoryWithCount
  activeCategory: string | null
  searchParams: URLSearchParams
  onSelect: (event: MouseEvent<HTMLAnchorElement>, id: number) => void
  path: string
  completionCount: number
}) {
  const isConfirmed = category.id > 0
  const isActive = isConfirmed && activeCategory === String(category.id)
  const params = new URLSearchParams(searchParams)
  params.delete('date')
  params.delete('filter')
  // The link opens the lines that its number counts, so no older choice and no word may cut them.
  for (const name of ['period', 'from', 'to', 'direct', 'search'])
    params.delete(name)
  params.set('category', String(category.id))
  const content = (
    <>
      {/* The 16px slot matches the navigation icons, so every sidebar label starts at one edge. */}
      <span
        aria-hidden
        className="flex size-4 shrink-0 items-center justify-center"
      >
        <span
          className={`size-2 rounded-full ${getColorDotClass(category.color)}`}
        />
      </span>
      <span className="truncate">{category.name}</span>
    </>
  )

  return (
    <>
      <SidebarMenuButton
        asChild={isConfirmed}
        isActive={isActive}
        // Keeps a long name from running under its number.
        className={completionCount > 0 ? 'pr-12' : undefined}
        aria-label={path}
        title={`${path}: ${describeDayCount(completionCount)} in all`}
        disabled={isConfirmed ? undefined : true}
      >
        {isConfirmed ? (
          <Link
            href={`/home?${params.toString()}#journal`}
            aria-current={isActive ? 'location' : undefined}
            onClick={(event) => onSelect(event, category.id)}
          >
            {content}
          </Link>
        ) : (
          content
        )}
      </SidebarMenuButton>
      {completionCount > 0 ? (
        <SidebarMenuBadge className="font-mono">
          {completionCount.toLocaleString('en-US')}
          <span className="sr-only"> finished lines</span>
        </SidebarMenuBadge>
      ) : null}
    </>
  )
}
