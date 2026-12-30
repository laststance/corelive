'use client'

import {
  exportDayAsImage,
  getActivityCardInput,
  getDayCategoryTotals,
} from '@corelive/live-editor/activity-card'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, ImageDown } from 'lucide-react'
import { type RefObject, useRef, useState } from 'react'
import { match } from 'ts-pattern'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { useKeyboardNav } from '@/hooks/useKeyboardNav'
import { getColorDotClass } from '@/lib/category-colors'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { formatClockTime } from '@/lib/formatClockTime'
import { getLocalTodayIsoDate } from '@/lib/getLocalTodayIsoDate'
import { log } from '@/lib/logger'
import { orpc } from '@/lib/orpc/client-query'
import { getCompletionCategoryPath } from '@/lib/rollupCategoryTotals'
import { cn } from '@/lib/utils'

import { CategoryTotals } from './CategoryTotals'
import { getDayState } from './getDayState'

interface DayDetailDialogProps {
  date: string | null
  onOpenChange: (open: boolean) => void
  /** Dashboard heading to focus when the opening control is unavailable. */
  fallbackFocusRef?: RefObject<HTMLElement | null>
  /**
   * Optional day navigation callback. When provided, `< >` icon buttons are
   * rendered inside DialogHeader. The handler receives a signed day offset
   * (`-1` for previous, `1` for next) and is expected to swap `date` for the
   * shifted YYYY-MM-DD on the parent. Co-designed with PR2's keyboard nav so
   * the same handler can be reused by `useKeyboardNav` without API churn.
   */
  onNavigate?: (dayOffset: -1 | 1) => void
}

/** Day actions stay 32px; on touch screens an invisible area makes each one 44px without overlapping its neighbor. */
const DAY_ACTION_CLASS =
  'pointer-coarse:size-8 relative size-8 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5'

/**
 * Day-detail dialog opened from {@link ContributionGraph} or recent activity. Renders the day's
 * level band (paper → terracotta), state name, voice line, and a
 * compact list of the day's completed tasks. The cathedral-lit halo (soft
 * `--primary`-tinted box-shadow ring) only appears on full days (intensity 4); today
 * gets a pulse-dot "still going" footer when the count is non-zero.
 *
 * @param date - YYYY-MM-DD date string; null collapses the dialog
 * @param onOpenChange - Forwarded to Radix Dialog to drive open state from the parent
 * @example
 * <DayDetailDialog date={selectedDate} onOpenChange={(open) => !open && setSelectedDate(null)} />
 */
export const DayDetailDialog = function DayDetailDialog({
  date,
  onOpenChange,
  onNavigate,
  fallbackFocusRef,
}: DayDetailDialogProps) {
  const isClerkQueryReady = useClerkQueryReady()
  const [isSaving, setIsSaving] = useState(false)
  const previousFocusRef = useRef<HTMLElement | SVGElement | null>(null)
  /** Day of the heatmap cell that opened the dialog, if it was one. */
  const previousDayRef = useRef<string | undefined>(undefined)
  const { data, isError, isFetching, isPaused, isPlaceholderData, refetch } =
    useQuery({
      ...orpc.completed.dayDetail.queryOptions({
        input: {
          date: date ?? '1970-01-01',
          // Bucket the cell's day by the browser's local zone (L3) so the
          // dialog's entries match the locally-rendered heatmap cell exactly.
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      }),
      enabled: isClerkQueryReady && date !== null,
    })

  const shareCard =
    date && !isPlaceholderData ? getActivityCardInput(date, data) : null
  const isOpen = date !== null
  // Only a response for the selected query key can establish a rest day.
  const state = data ? getDayState(data.count) : null
  const description = match({ isPaused, isError })
    .with({ isPaused: true }, () =>
      data
        ? 'Offline. Showing the last loaded entries.'
        : 'Connect to the internet to load this day.',
    )
    .with({ isError: true }, () =>
      data
        ? 'Day details could not refresh. Showing the last loaded entries.'
        : 'Day details could not load.',
    )
    .otherwise(
      () =>
        state?.voice ??
        (isClerkQueryReady
          ? 'Loading day details…'
          : 'Waiting for your session…'),
    )
  const isToday = date !== null && date === getLocalTodayIsoDate()

  /**
   * Captures the day's stats as a PNG via html-to-image and triggers a
   * browser download. The button stays disabled while a previous capture
   * is in flight so a double-click doesn't spawn parallel toPng calls
   * (each of which would append its own off-screen card).
   */
  const handleShare = async (): Promise<void> => {
    if (!shareCard || isSaving) return
    setIsSaving(true)
    try {
      const dataUrl = await exportDayAsImage(shareCard)
      const anchor = document.createElement('a')
      anchor.href = dataUrl
      anchor.download = `corelive-${date}.png`
      anchor.click()
    } catch (error) {
      // log.warn keeps the error visible without bubbling a toast — the
      // button re-enables in the finally so the user can simply retry.
      log.warn('Failed to export day as image', error)
    } finally {
      setIsSaving(false)
    }
  }

  const handlePreviousDay = (): void => {
    onNavigate?.(-1)
  }

  const handleNextDay = (): void => {
    onNavigate?.(1)
  }

  // j/k keyboard nav reuses the same `onNavigate` contract as the `< >`
  // buttons, so the dialog has a single source of truth for day-stepping.
  // Esc dismiss is delegated to Radix Dialog natively (don't double-handle).
  useKeyboardNav({
    isOpen,
    onPrev: handlePreviousDay,
    onNext: handleNextDay,
  })

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent
        onOpenAutoFocus={() => {
          // The controlled day dialog can open from either chart or a direct URL.
          const previous = document.activeElement
          // Heatmap cells are SVG elements, so both element types can take focus back.
          previousFocusRef.current =
            (previous instanceof HTMLElement ||
              previous instanceof SVGElement) &&
            previous !== document.body
              ? previous
              : null
          previousDayRef.current = previousFocusRef.current?.dataset.day
        }}
        onCloseAutoFocus={(event) => {
          // The grid can move by a week at midnight and reuse its cells, so find the day again.
          const previous =
            previousDayRef.current === undefined
              ? previousFocusRef.current
              : document.querySelector<SVGElement>(
                  `[data-day="${previousDayRef.current}"]`,
                )
          // Direct links and removed controls return to the Activity section.
          const target = previous?.isConnected
            ? previous
            : fallbackFocusRef?.current
          if (!target) return
          event.preventDefault()
          target.focus({ preventScroll: true })
          // Reveal only as far as needed, including inside the scrolling Dashboard.
          target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        }}
        className={cn(
          'max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md',
          state?.isCathedralLit && 'cathedral-lit',
        )}
      >
        {date && (
          <>
            <DialogHeader>
              {/* A phone is too narrow for the title beside the day actions, so it starts below them. */}
              <div className="flex items-center gap-3 pt-6 sm:pt-0">
                <span
                  aria-hidden
                  className="size-9 rounded-md border border-border bg-muted"
                  style={{ backgroundColor: state?.bandToken }}
                />

                <div className="flex flex-col items-start gap-0.5">
                  <DialogTitle className="type-h2 font-semibold first-letter:uppercase">
                    {state?.name ?? 'Day details'}
                  </DialogTitle>
                  <p className="type-small text-muted-foreground">
                    {formatCalendarDay(date)}
                  </p>
                </div>
                {/* Sits left of the Dialog's close X (top-4 right-4, 16px) on the same center line. */}
                <div className="pointer-coarse:right-13 pointer-coarse:gap-3 absolute right-10 top-2 flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className={DAY_ACTION_CLASS}
                    onClick={handleShare}
                    disabled={isSaving || !shareCard}
                    aria-label="Save as image"
                  >
                    <ImageDown />
                  </Button>
                  {onNavigate && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon"
                        className={DAY_ACTION_CLASS}
                        onClick={handlePreviousDay}
                        aria-label="Previous day"
                      >
                        <ChevronLeft />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className={DAY_ACTION_CLASS}
                        onClick={handleNextDay}
                        aria-label="Next day"
                      >
                        <ChevronRight />
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <DialogDescription
                aria-live="polite"
                className="pt-1 text-sm text-muted-foreground"
              >
                {description}
              </DialogDescription>
            </DialogHeader>

            {isError && !isPaused && (
              <Button
                variant="outline"
                size="sm"
                className="justify-self-start"
                disabled={!isClerkQueryReady || isFetching}
                onClick={() => void refetch()}
              >
                {isFetching ? 'Retrying…' : 'Retry day details'}
              </Button>
            )}
            {data?.count === 0 && (
              <p className="text-sm text-muted-foreground">
                {isToday
                  ? 'Today is still open — there is no shape to it yet.'
                  : 'No tasks landed on this day. Rest is a choice, not a void.'}
              </p>
            )}
            {data && data.count > 0 && (
              <div className="space-y-3">
                <CategoryTotals
                  key={date}
                  categories={getDayCategoryTotals(data.tasks)}
                  label="Categories on this day"
                />
                <ul className="divide-y border-t">
                  {data.tasks.map((task) => (
                    <li
                      key={`${task.source}-${task.id}`}
                      className="flex items-center gap-2 py-2.5"
                    >
                      <span
                        aria-hidden
                        className={cn(
                          'inline-block size-2 shrink-0 rounded-full',
                          getColorDotClass(task.category?.color),
                        )}
                      />

                      <div className="min-w-0 flex-1">
                        <span className="break-words text-sm text-foreground">
                          {task.title}
                        </span>
                        {task.category ? (
                          <p className="break-words text-xs text-muted-foreground">
                            {getCompletionCategoryPath(task.category)}
                          </p>
                        ) : null}
                      </div>
                      <span className="ml-auto font-mono text-xs text-muted-foreground">
                        {formatClockTime(task.completedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {isToday && data && data.count > 0 && (
              <p className="type-small flex items-center gap-2 text-muted-foreground">
                <span
                  aria-hidden
                  className="inline-block size-1.5 rounded-full bg-primary motion-safe:animate-pulse"
                />
                Still going ·{' '}
                <span className="font-mono tabular-nums">
                  {formatClockTime(new Date())}
                </span>
              </p>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
