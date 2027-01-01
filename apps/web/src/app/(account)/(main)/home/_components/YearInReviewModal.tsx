'use client'

import { useUser } from '@clerk/nextjs'
import { exportYearAsImage } from '@corelive/live-editor/activity-card'
import { useSearchParams } from 'next/navigation'
import { useEffectEvent, useRef, type RefObject } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import type { HeatmapDay } from '@/hooks/useHeatmapData'
import {
  aggregateYearInReview,
  getReviewDay,
  parseForceDate,
  isYearReadyForReview,
  type YearInReview,
} from '@/lib/aggregate-year-in-review'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { getLocalTodayIsoDate } from '@/lib/getLocalTodayIsoDate'
import { log } from '@/lib/logger'
import { cn } from '@/lib/utils'

import { CategoryTotals } from './CategoryTotals'
import { describeDayCount } from './describeDayCount'
import { openDay } from './openDay'
import { SaveImageButton } from './SaveImageButton'
import { useReturnFocus } from './useReturnFocus'

/**
 * Keeps the year whose review a person has read, one entry for each account of this browser:
 * `${STORAGE_KEY_PREFIX}${clerkUserId}`. Until then, December says that the year is ready.
 */
const STORAGE_KEY_PREFIX = 'corelive.yir-shown-year.'

const MONTH_NAMES = Array.from({ length: 12 }, (_, month) =>
  new Date(2026, month, 1).toLocaleDateString('en-US', { month: 'long' }),
)

interface YearInReviewModalProps {
  /** Whether the dialog is showing; {@link Dashboard} owns it so its button can reopen the review. */
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Told in December, once there is a year to read that this person has not opened yet. */
  onReady?: () => void
  /** Heatmap data from `useHeatmapData()`. */
  dataByDate: Map<string, HeatmapDay>
  /** Loading sentinel; the modal stays closed while data is hydrating. */
  isLoading?: boolean
  /** Asks for the year again. Given only when it could not load. */
  onRetry?: () => void
  /** Tanstack-Query persister rehydration sentinel; same gate the streak hook uses. */
  isRestoring?: boolean
  /** Takes the focus when the review had opened by itself: the button that opens it again. */
  fallbackFocusRef?: RefObject<HTMLElement | null>
}

/**
 * Reads the year that was read last from localStorage. Returns `0` when
 * the key is missing, malformed, or fails the integer check — failing
 * open is preferable to silently suppressing a real milestone.
 *
 * @param storageKey - Fully namespaced localStorage key
 * @returns
 * - The stored year as a 4-digit integer, or `0` on miss / corruption
 * @example
 * readStoredYear('corelive.yir-shown-year.user_xyz') // => 2025
 */
function readStoredYear(storageKey: string): number {
  if (typeof window === 'undefined') return 0
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return 0
    const parsed = Number.parseInt(raw, 10)
    if (!Number.isFinite(parsed)) return 0
    // Defend against tampered or stale-schema values — only accept a
    // plausible 4-digit calendar year (matches what we write).
    if (parsed < 1970 || parsed > 9999) return 0
    return parsed
  } catch {
    return 0
  }
}

/**
 * Keeps the year that was read. Swallows storage errors so the
 * modal render path keeps working in restricted-storage environments.
 *
 * @param storageKey - Fully namespaced localStorage key
 * @param year - 4-digit calendar year that was opened
 * @example
 * writeStoredYear('corelive.yir-shown-year.user_xyz', 2026)
 */
function writeStoredYear(storageKey: string, year: number): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(storageKey, String(year))
  } catch (error) {
    log.warn('Failed to persist YIR year', error)
  }
}

/**
 * Year-in-Review modal mounted on the home route. It never opens by itself, because nothing may cover the
 * lines of today. In December, and in January for the year before, it says through `onReady` that there is a year to read, and {@link Dashboard}
 * puts a sentence beside the button.
 *
 * The `?force=YYYY-MM-DD` URL flag bypasses the December check so QA can
 * snapshot the modal mid-May — see {@link parseForceDate}. The flag is
 * intentionally NOT documented in the UI; it stays a debug affordance.
 *
 * Per-user dedupe via `corelive.yir-shown-year.${clerkUserId}` so two
 * accounts sharing one device/browser don't suppress each other's modal.
 *
 * It gives sums and never says what is missing.
 *
 * @example
 * <YearInReviewModal open={isOpen} onOpenChange={setIsOpen} dataByDate={heatmapByDate} />
 */
export const YearInReviewModal = function YearInReviewModal({
  open,
  onOpenChange,
  onReady,
  dataByDate,
  isLoading,
  onRetry,
  isRestoring,
  fallbackFocusRef,
}: YearInReviewModalProps) {
  const { user } = useUser()
  const userId = user?.id
  const searchParams = useSearchParams()
  const forceParam = searchParams.get('force')
  // Parse the `?force=` flag into a YYYY-MM-DD local-day key (or null).
  // `parseForceDate` now returns a value-stable string, so the memo mainly
  // documents intent: the effect's `forcedToday` dep stays stable across
  // re-renders for the same `?force=` value, so a background `dataByDate`
  // refetch can't re-fire the open after the QA user clicked Close.
  const forcedToday = parseForceDate(forceParam)

  // Dedupe force-mode opens by `forceParam` value. Without this, every
  // `dataByDate` refetch (TanStack Query background revalidation) or
  // persister rehydration re-runs the effect with the same truthy
  // `forcedToday` and calls `setOpen(true)` again — so the modal pops
  // back open immediately after the QA user clicks Close. The dedupe
  // key is intentionally the raw URL param string, not `forcedToday`'s
  // Date identity, so changing the URL to a new `?force=` value DOES
  // re-open (which is the desired QA flow).
  const lastShownForceParam = useRef<string | null>(null)

  const returnFocus = useReturnFocus(fallbackFocusRef)
  const titleRef = useRef<HTMLHeadingElement>(null)

  // Read the latest callbacks without letting their identity re-run the effect below.
  const openReview = useEffectEvent(() => onOpenChange(true))
  const reportReady = useEffectEvent(() => onReady?.())
  useCycleEffect(() => {
    // A review that was seen is read, and "New" does not come back. One that could not load was not seen.
    if (open && userId && !forcedToday && !isLoading && !onRetry)
      writeStoredYear(
        `${STORAGE_KEY_PREFIX}${userId}`,
        Number(getReviewDay(getLocalTodayIsoDate()).slice(0, 4)),
      )
  }, [open, userId, forcedToday, isLoading, onRetry])

  // A saved copy of the year can be older than what this account has read, so it waits for the real one.
  // `?force=YYYY-MM-DD` opens the review for QA in any month, once for each value.
  useCycleEffect(() => {
    if (isLoading) return
    if (isRestoring) return
    if (dataByDate.size === 0 && !forcedToday) return
    if (!userId) return

    // In January it is still about the year that just ended.
    const todayIso = forcedToday ?? getReviewDay(getLocalTodayIsoDate())
    const summary = aggregateYearInReview(dataByDate, todayIso)

    if (forcedToday) {
      // A later answer of the server must not open it again after it was closed.
      if (lastShownForceParam.current === forceParam) return
      lastShownForceParam.current = forceParam
      openReview()
      return
    }

    if (isReviewUnread(todayIso, summary, `${STORAGE_KEY_PREFIX}${userId}`))
      reportReady()
  }, [dataByDate, isLoading, isRestoring, userId, forcedToday, forceParam])

  if (!open) return null

  const summary = aggregateYearInReview(
    dataByDate,
    forcedToday ?? getReviewDay(getLocalTodayIsoDate()),
  )
  const { fullestDay, months } = summary
  const isYearOver =
    (forcedToday ?? getLocalTodayIsoDate()) >= `${summary.year}-12-31`
  const largestMonth = Math.max(...months, 1)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...returnFocus}
        onOpenAutoFocus={(event) => {
          returnFocus.onOpenAutoFocus()
          // It can open by itself, so it starts at its title and not at a control in the middle.
          event.preventDefault()
          titleRef.current?.focus()
        }}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle
            ref={titleRef}
            tabIndex={-1}
            className="type-h2 font-semibold outline-none"
          >
            Your year {summary.year}
          </DialogTitle>
          <DialogDescription>
            What you finished in {summary.year}
            {isYearOver ? '' : ' so far'}, added up.
          </DialogDescription>
        </DialogHeader>

        {onRetry ? (
          <div className="space-y-4">
            <p role="status">
              Your year could not load. Check your connection. Your finished
              lines are safe.
            </p>
            <Button type="button" variant="outline" onClick={onRetry}>
              Try again
            </Button>
          </div>
        ) : null}
        {/* A part of the year would look like all of it. */}
        <div className="space-y-6" hidden={onRetry !== undefined}>
          <dl className="flex flex-wrap gap-x-10 gap-y-3">
            <Stat
              label={`${summary.totalCompleted === 1 ? 'finished line' : 'finished lines'} in ${summary.year}`}
              value={summary.totalCompleted}
              isLoading={isLoading}
            />
            <Stat
              label={`${summary.activeDays === 1 ? 'day' : 'days'} with a finished line`}
              value={summary.activeDays}
              isLoading={isLoading}
            />
          </dl>

          <div className="space-y-2">
            <h3 className="text-sm font-medium">Month by month</h3>
            <ol className="flex h-32 items-stretch gap-1.5">
              {months.map((count, index) => {
                const month = MONTH_NAMES[index]
                return (
                  <li
                    key={month}
                    className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1 text-xs text-muted-foreground tabular-nums"
                  >
                    <span aria-hidden="true">{count > 0 ? count : ''}</span>
                    <span
                      aria-hidden="true"
                      className="w-full rounded-t-sm bg-muted-foreground"
                      // 80px is the room between the number and the name.
                      style={{ height: `${(count / largestMonth) * 80}px` }}
                    />
                    <span aria-hidden="true">
                      {month?.slice(0, 1)}
                      <span className="max-sm:hidden">
                        {month?.slice(1, 3)}
                      </span>
                    </span>
                    <span className="sr-only">
                      {`${month}: ${describeDayCount(count)}`}
                    </span>
                  </li>
                )
              })}
            </ol>
          </div>

          {fullestDay ? (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-4">
              <div>
                <h3 className="text-sm font-medium">Your fullest day</h3>
                <p className="text-sm text-muted-foreground">
                  {formatCalendarDay(fullestDay.date, 'longWithWeekday')},{' '}
                  {describeDayCount(fullestDay.count)}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  onOpenChange(false)
                  openDay(fullestDay.date)
                }}
              >
                Open that day
              </Button>
            </div>
          ) : null}

          {summary.topCategories.length > 0 && (
            <div className="space-y-2 border-t pt-4">
              <h3 className="text-sm font-medium">
                {summary.topCategories.length === 1
                  ? 'Your category'
                  : `Your ${summary.topCategories.length} largest categories`}
              </h3>
              <CategoryTotals
                categories={summary.topCategories}
                label={`Largest categories in ${summary.year}`}
              />
            </div>
          )}
          <div className="border-t pt-4">
            <SaveImageButton
              key={summary.year}
              filename={`corelive-${summary.year}.png`}
              createImage={
                isLoading ? null : async () => exportYearAsImage(summary)
              }
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * One number of the review with its label below.
 *
 * @example
 * <Stat label={`${summary.totalCompleted === 1 ? 'finished line' : 'finished lines'} in ${summary.year}`} value={412} isLoading={false} />
 */
const Stat = function Stat({
  label,
  value,
  isLoading,
}: {
  label: string
  value: number
  isLoading?: boolean
}) {
  return (
    <div className="flex flex-col-reverse gap-0.5">
      <dt className="type-small text-muted-foreground first-letter:uppercase">
        {label}
      </dt>
      <dd
        aria-label={isLoading ? `Loading ${label}` : `${value} ${label}`}
        className={cn(
          'font-mono text-3xl font-medium tabular-nums',
          isLoading && 'opacity-40',
        )}
      >
        {isLoading ? '—' : value}
      </dd>
    </div>
  )
}

/** Whether December has a year to offer that this account has not opened yet.
 * @param todayIso - Today's local date.
 * @param summary - Current year totals.
 * @param storageKey - Account-specific previously shown year key.
 * @example isReviewUnread('2026-12-15', summary, storageKey) // => true
 */
function isReviewUnread(
  todayIso: string,
  summary: YearInReview,
  storageKey: string,
): boolean {
  return (
    isYearReadyForReview(todayIso, summary) &&
    readStoredYear(storageKey) < summary.year
  )
}
