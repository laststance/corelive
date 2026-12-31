'use client'

import { useUser } from '@clerk/nextjs'
import { exportYearAsImage } from '@corelive/live-editor/activity-card'
import { useSearchParams } from 'next/navigation'
import { useEffectEvent, useRef, useState, type RefObject } from 'react'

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
  shouldAutoOpenYir,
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
 * localStorage key *prefix* recording the year for which we have already
 * auto-opened the Year-in-Review modal. The full key is
 * `${STORAGE_KEY_PREFIX}${clerkUserId}`. Once a user dismisses the modal
 * in any given year, the auto-open trigger stays suppressed until next
 * year. The "Year in review" button in the Activity card reopens it.
 *
 * Per-user namespacing mirrors the streak-notification key so two
 * accounts sharing one browser do not suppress each other's modal.
 */
/** Every dialog and sheet of the page. */
const OPEN_DIALOG = '[role="dialog"], [role="alertdialog"]'

const STORAGE_KEY_PREFIX = 'corelive.yir-shown-year.'

const MONTH_NAMES = Array.from({ length: 12 }, (_, month) =>
  new Date(2026, month, 1).toLocaleDateString('en-US', { month: 'long' }),
)

interface YearInReviewModalProps {
  /** Whether the dialog is showing; {@link Dashboard} owns it so its button can reopen the review. */
  open: boolean
  /** Reports the yearly automatic opening and every close. */
  onOpenChange: (open: boolean) => void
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
 * Reads the auto-open dedupe value from localStorage. Returns `0` when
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
 * Persists the auto-open dedupe value. Swallows storage errors so the
 * modal render path keeps working in restricted-storage environments.
 *
 * @param storageKey - Fully namespaced localStorage key
 * @param year - 4-digit calendar year just shown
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
 * Year-in-Review modal mounted on the home route. Auto-opens once per
 * calendar year for eligible users when "today" is in December.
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
  // A link to the journal or to one day has asked for something else; the review waits for the next visit.
  const [waitsForNextVisit] = useState(
    () =>
      typeof window !== 'undefined' &&
      (window.location.hash === '#journal' ||
        ['date', 'search', 'category', 'filter'].some((name) =>
          new URLSearchParams(window.location.search).has(name),
        )),
  )
  const titleRef = useRef<HTMLHeadingElement>(null)

  // Read the latest callback without letting its identity re-run the auto-open effect.
  const openReview = useEffectEvent(() => onOpenChange(true))
  const isReviewOpen = useEffectEvent(() => open)

  // Auto-open evaluation:
  // 1. Wait for the heatmap data + persister rehydration before reading.
  //    A stale persisted snapshot must not auto-fire a modal for a year
  //    the user has actually already dismissed.
  // 2. Require a Clerk userId for per-account dedupe. When signed out,
  //    skip silently — the home route only renders for signed-in users
  //    so this is a defensive guard, not a happy path.
  // 3. `?force=YYYY-MM-DD` flag bypasses the December calendar gate.
  //    The dedupe key is also bypassed so QA can re-open repeatedly.
  // 4. Otherwise apply the real-clock + activity-days check.
  //
  // The eslint-disable below is intentional: the effect's job is to read
  // and write the localStorage dedupe key — that's an external store
  // side effect, not "adjusting state from a prop change". The lint
  // heuristic mis-fires here.

  useCycleEffect(() => {
    if (isLoading) return
    if (isRestoring) return
    if (dataByDate.size === 0 && !forcedToday) return
    if (!userId) return

    const todayIso = forcedToday ?? getLocalTodayIsoDate()
    const summary = aggregateYearInReview(dataByDate, todayIso)

    if (forcedToday) {
      // QA override: open unconditionally; do NOT write the dedupe key
      // so the next normal December auto-open still happens. The ref
      // gates the open so a `dataByDate` refetch / persister rehydrate
      // doesn't re-fire `setOpen(true)` after the user closed it.
      if (lastShownForceParam.current === forceParam) return
      lastShownForceParam.current = forceParam
      openReview()
      return
    }

    const storageKey = `${STORAGE_KEY_PREFIX}${userId}`
    if (waitsForNextVisit) return
    if (!canShowAutomaticReview(todayIso, summary, storageKey)) return
    // Something else is open right now, such as a day; it must not disappear below the review. A review
    // that the person opened counts as the one of this year.
    if (!isReviewOpen() && document.querySelector(OPEN_DIALOG)) return

    openReview()
    writeStoredYear(storageKey, summary.year)
  }, [
    dataByDate,
    isLoading,
    isRestoring,
    userId,
    forcedToday,
    forceParam,
    waitsForNextVisit,
  ])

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
                    className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1 text-xs tabular-nums text-muted-foreground"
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

/** Applies the calendar/activity and per-account dismissal gates for {@link YearInReviewModal}.
 * @param todayIso - Today's local date.
 * @param summary - Current year totals.
 * @param storageKey - Account-specific previously shown year key.
 * @returns Whether a normal automatic opening is still due.
 * @example canShowAutomaticReview('2026-12-15', summary, storageKey)
 */
function canShowAutomaticReview(
  todayIso: string,
  summary: YearInReview,
  storageKey: string,
): boolean {
  return (
    shouldAutoOpenYir(todayIso, summary) &&
    readStoredYear(storageKey) < summary.year
  )
}
