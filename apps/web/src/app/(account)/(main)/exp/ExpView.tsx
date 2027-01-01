'use client'

import { useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Plus } from 'lucide-react'
import Link from 'next/link'
import { useRef, useState, type MouseEvent } from 'react'
import { match } from 'ts-pattern'

import { CategoryManageDialog } from '@/app/(account)/(main)/home/_components/CategoryManageDialog'
import { DayDetailDialog } from '@/app/(account)/(main)/home/_components/DayDetailDialog'
import { describeDayCount } from '@/app/(account)/(main)/home/_components/describeDayCount'
import { Button } from '@/components/ui/button'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import { readCategoryNews, setCategoryNotice } from '@/lib/categoryNotice'
import { formatClockTime } from '@/lib/formatClockTime'

import { CategoryCircle } from './components/CategoryCircle'
import { CategoryGroups } from './components/CategoryGroups'
import { ColorKey } from './components/ColorKey'
import { DayLine, ExpFailure } from './components/DayLine'
import { ExpFrame, ExpPlaceholder } from './components/ExpFrame'
import type { ExpCategory } from './lib/gatherExp'
import { useExpNumbers } from './useExpNumbers'
import { useRetryFocus } from './useRetryFocus'

/** The window with the form of one category, or of a new one. It stays while it fades out. */
interface CategoryWindow {
  /** Counts the openings. Each one is a window of its own, so that its form starts afresh. */
  opening: number
  only: number | 'new'
  isOpen: boolean
  /** The last change before it opened, which tells whether a category was added in it. */
  stepBefore: object | undefined
}

/**
 * EXP+: the finished lines piled up in their categories, and what today added to each.
 *
 * {@link ExpPage} renders it after the sign-in check. Nobody sorts anything here: {@link useExpNumbers} reads
 * where each line counts.
 * @example <ExpView />
 */
export function ExpView() {
  const queryClient = useQueryClient()
  const numbers = useExpNumbers()
  const { categories, isRetrying, lastTry } = numbers
  const [openId, setOpenId] = useState<number | null>(null)
  /** The day whose lines the sum above the circles has opened. */
  const [openDay, setOpenDay] = useState<string | null>(null)
  const [editing, setEditing] = useState<CategoryWindow | null>(null)
  const opening = editing?.opening ?? 0
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const dayLineRef = useRef<HTMLParagraphElement>(null)
  /** Takes the focus after the window. It is looked up at that moment, because a category can be new or gone by then. */
  const returnTarget = {
    get current(): HTMLElement | null {
      if (!editing) return null
      if (editing.only !== 'new') return findRow(editing.only) ?? findNewsLine()
      const step = readCategoryNews(queryClient).steps.at(-1)
      const added =
        step?.undo.kind === 'create' && step !== editing.stepBefore
          ? findRow(step.undo.id)
          : null
      return added ?? addButtonRef.current
    },
  }

  const isOpenGone =
    openId !== null &&
    categories !== undefined &&
    !listIds(categories).includes(openId)
  useUpdateEffect(() => {
    if (!isOpenGone) return
    setOpenId(null)
    // Another tab or a Mac deleted it. Its lines are in another category now.
    setCategoryNotice(queryClient, {
      text: 'This category is no longer available.',
    })
    requestAnimationFrame(() => findNewsLine()?.focus())
  }, [isOpenGone])

  const openWindow = (only: CategoryWindow['only']): void => {
    setOpenId(null)
    setEditing((current) => ({
      opening: (current?.opening ?? 0) + 1,
      only,
      isOpen: true,
      stepBefore: readCategoryNews(queryClient).steps.at(-1),
    }))
  }
  const askAgain = useRetryFocus(
    dayLineRef,
    categories ? numbers.todayState : 'nothing loaded',
  )
  const retry = ({ currentTarget }: MouseEvent<HTMLButtonElement>): void => {
    if (!isRetrying) void askAgain(currentTarget, numbers.retry)
  }
  const retryAll = (
    <Button
      type="button"
      variant="outline"
      aria-disabled={isRetrying}
      onClick={retry}
    >
      {isRetrying ? 'Retrying…' : 'Retry EXP+'}
    </Button>
  )

  if (categories === undefined)
    return (
      <ExpFrame>
        {numbers.hasFailed ? (
          <ExpFailure
            isOffline={numbers.isOffline}
            isServerError={numbers.isServerError}
            lastTry={describeTry(lastTry)}
            action={retryAll}
          />
        ) : (
          <>
            <p role="status" className="sr-only">
              Loading EXP+…
            </p>
            <ExpPlaceholder />
          </>
        )}
      </ExpFrame>
    )

  return (
    <ExpFrame>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          {match(numbers)
            .with({ todayState: 'offline' }, () => (
              <DayLine isQuiet ref={dayLineRef}>
                You are offline. These are the last loaded numbers.
              </DayLine>
            ))
            .with({ todayState: 'failed' }, () => (
              <DayLine
                isQuiet
                ref={dayLineRef}
                action={
                  <Button
                    type="button"
                    variant="outline"
                    aria-disabled={isRetrying}
                    onClick={retry}
                  >
                    {isRetrying ? 'Retrying…' : 'Retry today'}
                  </Button>
                }
              >
                What today added could not load.
                {numbers.areTotalsCurrent ? ' The totals are right.' : ''}
                {describeTry(lastTry)}
              </DayLine>
            ))
            .with({ todayState: 'outdated' }, () => (
              <DayLine isQuiet ref={dayLineRef} action={retryAll}>
                EXP+ could not refresh. These are the last loaded numbers.
                {describeTry(lastTry)}
              </DayLine>
            ))
            .with({ todayState: 'new account' }, () => (
              <DayLine isQuiet ref={dayLineRef}>
                Nothing is finished yet. The{' '}
                <Link
                  href="/home"
                  className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Dashboard
                </Link>{' '}
                shows the three steps to your first line.
              </DayLine>
            ))
            .with({ todayState: 'loading' }, () => (
              <DayLine>{'\u00A0'}</DayLine>
            ))
            .with({ todayCount: 0 }, () => (
              <DayLine ref={dayLineRef}>
                No finished line from today yet.
              </DayLine>
            ))
            .otherwise(({ todayCount, day }) => (
              <DayLine ref={dayLineRef}>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  className="pointer-coarse:min-h-11 -mx-2 inline-flex min-h-9 cursor-pointer items-center rounded-md px-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => setOpenDay(day)}
                >
                  {describeDayCount(todayCount)} today
                  <ChevronRight
                    aria-hidden="true"
                    className="ml-1 size-4 text-muted-foreground"
                  />
                </button>
              </DayLine>
            ))}
          <Button
            ref={addButtonRef}
            type="button"
            variant="outline"
            onClick={() => openWindow('new')}
          >
            <Plus aria-hidden="true" />
            Add category
          </Button>
        </div>
        <CategoryGroups
          categories={categories}
          renderCategory={(exp, isTop) => (
            <CategoryCircle
              exp={exp}
              isTop={isTop}
              isOpen={exp.category.id === openId}
              onOpenChange={(isOpen) =>
                setOpenId((current) => {
                  if (isOpen) return exp.category.id
                  // A press on another category has opened that one already.
                  return current === exp.category.id ? null : current
                })
              }
              onEdit={() => openWindow(exp.category.id)}
            />
          )}
        />
      </div>
      <ColorKey />
      <DayDetailDialog
        date={openDay}
        knownCount={numbers.todayCount}
        fallbackFocusRef={dayLineRef}
        onOpenChange={(isOpen) => {
          if (!isOpen) setOpenDay(null)
        }}
      />
      {editing ? (
        <CategoryManageDialog
          key={opening}
          only={editing.only}
          open={editing.isOpen}
          openerRef={returnTarget}
          onOpenChange={(isOpen) =>
            // A late answer of a window that is gone must not close the one that is open now.
            setEditing((current) =>
              current?.opening === opening ? { ...current, isOpen } : current,
            )
          }
        />
      ) : null}
    </ExpFrame>
  )
}

/** Says when somebody tried last without success. The same words again would look as if the button did nothing.
 * @example describeTry(new Date(2027, 0, 1, 13, 5)) // => ' Last try: 1:05 PM.'
 */
function describeTry(lastTry: Date | null): string {
  return lastTry ? ` Last try: ${formatClockTime(lastTry)}.` : ''
}

/** Lists the numbers of all categories, subcategories included.
 * @example listIds([work]) // => [2, 3, 4]
 */
function listIds(categories: readonly ExpCategory[]): number[] {
  return categories.flatMap(({ category, subcategories }) => [
    category.id,
    ...listIds(subcategories),
  ])
}

/** Finds the row of a category, which takes the focus after its list or its form.
 * @example findRow(3)?.focus()
 */
function findRow(categoryId: number): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `[data-exp-category="${categoryId}"] button`,
  )
}

/** Finds the line with the news about categories that is in view: in the sidebar, or else at the end of the page.
 * @example findNewsLine()?.focus()
 */
function findNewsLine(): HTMLElement | null {
  const lines = document.querySelectorAll<HTMLElement>('[data-category-notice]')
  // The closed sidebar keeps its own, and nothing in there can take the focus.
  return [...lines].find((line) => !line.closest('[inert]')) ?? null
}
