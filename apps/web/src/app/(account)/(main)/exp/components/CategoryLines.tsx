'use client'

import { X } from 'lucide-react'
import Link from 'next/link'
import {
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { match } from 'ts-pattern'

import { FinishedLineRow } from '@/app/(account)/(main)/home/_components/FinishedLineRow'
import { groupEntriesByDay } from '@/app/(account)/(main)/home/_components/groupEntriesByDay'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { getColorDotClass } from '@/lib/category-colors'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { isFocusFree } from '@/lib/isFocusFree'
import { cn } from '@/lib/utils'
import type { DayDetailTask } from '@/server/schemas/completed'

import { describeExp } from '../lib/describeExp'
import type { ExpCategory } from '../lib/gatherExp'
import { getLineKey, useCategoryLines } from '../useCategoryLines'
import { useRetryFocus } from '../useRetryFocus'

/**
 * Opens the finished lines of a category, newest first, with the ways to change it and to search in it.
 *
 * {@link CategoryCircle} wraps its button with it. They open beside the row, and in a dialog where a window is
 * too narrow or too low for that. The lines are only read while they are open.
 * @param onEdit - Opens the form of the category; the list closes for it.
 * @param children - The button of the category; the focus returns to it.
 * @example <CategoryLines exp={work} isOpen onOpenChange={setOpen} onEdit={edit}><button>Work</button></CategoryLines>
 */
export function CategoryLines({
  exp: { category, path, total, today },
  isOpen,
  onOpenChange,
  onEdit,
  children,
}: {
  exp: ExpCategory
  isOpen: boolean
  onOpenChange: (isOpen: boolean) => void
  onEdit: () => void
  children: ReactNode
}) {
  const headingId = useId()
  const listRef = useRef<HTMLDivElement>(null)
  /** The lines are what somebody opens it for, and there the arrow keys scroll. */
  const startAtLines = (event: Event): void => {
    event.preventDefault()
    listRef.current?.focus()
  }
  // With the sidebar open, a narrower window has no room beside a category.
  const hasRoomBeside = useMediaQuery(
    '(min-width: 1024px) and (min-height: 540px)',
  )
  const heading = (
    <h2
      id={headingId}
      className="wrap-anywhere flex items-baseline gap-2 pr-9 text-base font-medium leading-6"
    >
      <span
        aria-hidden="true"
        className={cn(
          'relative -top-px size-2 shrink-0 rounded-full',
          getColorDotClass(category.color),
        )}
      />
      {path}
    </h2>
  )
  const numbers = (
    <p className="type-small text-muted-foreground">
      {describeExp(total, today)}
    </p>
  )
  const actionsAndLines = (
    <>
      <div className="flex shrink-0 flex-wrap gap-2 px-4 pb-4">
        <Button asChild variant="outline" size="sm">
          {/* The same lines, with the search and the periods. */}
          <Link href={`/home?category=${category.id}#journal`}>
            Open in Journal
          </Link>
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onEdit}>
          Edit category
        </Button>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="pointer-coarse:size-11 absolute right-2 top-2 size-8 text-muted-foreground"
        aria-label={`Close ${path}`}
        onClick={() => onOpenChange(false)}
      >
        <X />
      </Button>
      <LinesByDay
        listRef={listRef}
        categoryId={category.id}
        path={path}
        expectedCount={total}
      />
    </>
  )
  if (!hasRoomBeside)
    return (
      <Dialog open={isOpen} onOpenChange={onOpenChange}>
        <DialogTrigger asChild>{children}</DialogTrigger>
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={startAtLines}
          className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
        >
          <div className="shrink-0 px-4 pb-3 pt-4">
            <DialogTitle
              asChild
              id={headingId}
              className="text-base font-medium leading-6"
            >
              {heading}
            </DialogTitle>
            <DialogDescription asChild className="type-small">
              {numbers}
            </DialogDescription>
          </div>
          {actionsAndLines}
        </DialogContent>
      </Dialog>
    )
  return (
    <Popover open={isOpen} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        aria-labelledby={headingId}
        onOpenAutoFocus={startAtLines}
        onCloseAutoFocus={(event) => {
          // Another category was pressed, and its lines have the focus already.
          if (document.activeElement !== document.body) event.preventDefault()
        }}
        align="start"
        side="right"
        sideOffset={8}
        collisionPadding={16}
        className="flex max-h-[min(40rem,var(--radix-popover-content-available-height))] w-96 flex-col overflow-hidden p-0"
      >
        <div className="shrink-0 px-4 pb-3 pt-4">
          {heading}
          {numbers}
        </div>
        {actionsAndLines}
      </PopoverContent>
    </Popover>
  )
}

/**
 * The lines of an open category under their days, and what stands there while there are none.
 *
 * {@link CategoryLines} shows it. The box stays the same from loading to the last line, so it keeps the focus.
 * @param listRef - Receives the box, which takes the focus when the list opens.
 * @param expectedCount - How many lines the category has. The place for them is there before they are.
 * @example <LinesByDay listRef={listRef} categoryId={3} path="Work" expectedCount={362} />
 */
function LinesByDay({
  listRef,
  categoryId,
  path,
  expectedCount,
}: {
  listRef: RefObject<HTMLDivElement | null>
  categoryId: number
  path: string
  expectedCount: number
}) {
  const { query, lines, total, count, showMore } = useCategoryLines(categoryId)
  const today = useLocalDayKey()
  /** The button that asked for more, and the lines above it; the first line after them then takes the focus. */
  const asked = useRef<{
    button: HTMLButtonElement
    shown: ReadonlySet<string>
  } | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [hasMoreFailed, setHasMoreFailed] = useState(false)

  useUpdateEffect(() => {
    if (!asked.current) return
    const { button, shown } = asked.current
    asked.current = null
    // Somebody who has gone on meanwhile keeps their place.
    if (!isFocusFree(button)) return
    const next = lines.findLastIndex((line) => shown.has(getLineKey(line))) + 1
    listRef.current?.querySelectorAll<HTMLElement>('[data-line]')[next]?.focus()
  }, [count])

  // It stays failed while it is asked again, so the message does not blink.
  const hasFailed = query.data === undefined && query.errorUpdateCount > 0
  const askAgain = useRetryFocus(listRef, hasFailed || query.isRefetchError)
  const retry = async ({
    currentTarget: button,
  }: MouseEvent<HTMLButtonElement>): Promise<void> => {
    if (isBusy) return
    setIsBusy(true)
    await askAgain(button, async () => !(await query.refetch()).isError)
    setIsBusy(false)
  }
  const askForMore = async ({
    currentTarget: button,
  }: MouseEvent<HTMLButtonElement>): Promise<void> => {
    if (isBusy) return
    asked.current = { button, shown: new Set(lines.map(getLineKey)) }
    setIsBusy(true)
    const hasWorked = await showMore()
    if (!hasWorked) asked.current = null
    setHasMoreFailed(!hasWorked)
    setIsBusy(false)
  }
  const retryButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-disabled={isBusy}
      onClick={(event) => void retry(event)}
    >
      {isBusy ? 'Retrying…' : 'Retry'}
    </Button>
  )

  return (
    <div
      ref={listRef}
      role="region"
      aria-label={`Finished lines in ${path}`}
      aria-busy={query.data === undefined && query.isFetching}
      // Safari gives the focus to no box that scrolls, and then the arrow keys do nothing.
      tabIndex={0}
      className="min-h-0 overflow-y-auto overscroll-contain border-t px-4 pb-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {match({
        isKnown: query.data !== undefined,
        isOffline: query.isPaused,
        hasFailed,
        isOutdated: query.isRefetchError,
        isEmpty: lines.length === 0,
      })
        .with({ isKnown: false, isOffline: true }, () => (
          <p role="status" className="pt-4 text-sm">
            You are offline. The lines show up when you are back online.
          </p>
        ))
        .with({ hasFailed: true }, () => (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-4">
            <p role="alert" className="text-sm">
              The lines could not load.
            </p>
            {retryButton}
          </div>
        ))
        .with({ isKnown: false }, () => (
          <div role="status" className="pt-4">
            <span className="sr-only">Loading finished lines…</span>
            {/* As many as will come, so the box does not grow under the pointer. */}
            {Array.from({ length: Math.min(expectedCount, 14) }, (_, index) => (
              <div key={index} className="flex h-9 items-center gap-3">
                <Skeleton className="size-4" />
                <Skeleton
                  className={cn('h-4', index % 2 === 0 ? 'w-4/5' : 'w-3/5')}
                />
              </div>
            ))}
          </div>
        ))
        .with({ isOutdated: true }, () => (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-4">
            <p role="alert" className="text-sm">
              The lines could not refresh. These are the last loaded ones.
            </p>
            {retryButton}
          </div>
        ))
        .with({ isEmpty: true }, () => (
          <p className="pt-4 text-sm text-muted-foreground">
            No finished line in this category yet.
          </p>
        ))
        .otherwise(() => null)}
      {groupEntriesByDay(lines).map(([day, entries]) => (
        <section key={day} aria-labelledby={`exp-day-${day}`}>
          <h3
            id={`exp-day-${day}`}
            // It covers the lines below it, so it has the color of the box or of the dialog.
            className="type-small in-data-[slot=dialog-content]:bg-background sticky top-0 bg-popover pb-1 pt-3 font-medium text-muted-foreground"
          >
            {day === today
              ? 'Today'
              : formatCalendarDay(day, 'longWithWeekday')}
          </h3>
          <div className="divide-y">
            {entries.map((entry) => {
              const name = getLineKey(entry)
              return (
                <FinishedLineRow
                  key={name}
                  data-line
                  tabIndex={-1}
                  isNarrow
                  entry={nameOnlySubcategory(entry, categoryId)}
                  // The heading of the day stays above the line that the focus goes to.
                  className="scroll-mt-10 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              )
            })}
          </div>
        </section>
      ))}
      {lines.length < total ? (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 pt-3">
          <p
            role={hasMoreFailed ? 'alert' : undefined}
            className="type-small tabular-nums text-muted-foreground"
          >
            {hasMoreFailed
              ? 'Older lines could not load.'
              : `${lines.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')}`}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-disabled={isBusy}
            onClick={(event) => void askForMore(event)}
          >
            {isBusy ? 'Loading…' : 'Show more'}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/** Leaves the category out of a line that stands directly in the open one, because the heading names it.
 * @example nameOnlySubcategory(line, 3).category?.name // => 'Client site'
 */
function nameOnlySubcategory(
  entry: DayDetailTask,
  categoryId: number,
): DayDetailTask {
  if (!entry.category || entry.category.id === categoryId)
    return { ...entry, category: null }
  return { ...entry, category: { ...entry.category, parent: null } }
}
