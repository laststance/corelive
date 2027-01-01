'use client'

import {
  CARD_LINES,
  exportDayAsImage,
  getActivityCardInput,
  getDayCategoryTotals,
} from '@corelive/live-editor/activity-card'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { type RefObject, useRef } from 'react'
import { match } from 'ts-pattern'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { useKeyboardNav } from '@/hooks/useKeyboardNav'
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { orpc } from '@/lib/orpc/client-query'
import { useSingleKeysOn } from '@/lib/singleKeys'

import { CategoryTotals } from './CategoryTotals'
import { CopyLinesButton } from './CopyLinesButton'
import { describeDayCount } from './describeDayCount'
import { FinishedLineRow } from './FinishedLineRow'
import { getDayState } from './getDayState'
import { SaveImageButton } from './SaveImageButton'

interface DayDetailDialogProps {
  date: string | null
  /** Lines of the day as the heatmap knows them, so that the day has its color and name while its lines load. */
  knownCount?: number
  /** Day of the first finished line of the account; nobody rested before it. */
  startDay?: string | null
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

/**
 * Shows one day: its color and name, its categories, and every line finished on it.
 *
 * {@link ContributionGraph} opens it for the day in the address, from a cell, from Today, from the
 * chart and from the journal. The arrow keys, J and K go to the day before and after, up to today.
 * @param date - YYYY-MM-DD day; null keeps the dialog closed.
 * @param onOpenChange - Reports a close.
 * @param onNavigate - Moves by one day; without it there are no day buttons and no keys for them.
 * @param fallbackFocusRef - Takes the focus when the opener is gone.
 * @example
 * <DayDetailDialog date={selectedDate} onOpenChange={(open) => !open && setSelectedDate(null)} />
 */
export const DayDetailDialog = function DayDetailDialog({
  date,
  knownCount,
  startDay = null,
  onOpenChange,
  onNavigate,
  fallbackFocusRef,
}: DayDetailDialogProps) {
  const isClerkQueryReady = useClerkQueryReady()
  const areSingleKeysOn = useSingleKeysOn()
  const today = useLocalDayKey()
  const previousFocusRef = useRef<HTMLElement | SVGElement | null>(null)
  /** Day of the heatmap cell that opened the dialog, if it was one. */
  const previousDayRef = useRef<string | undefined>(undefined)
  const {
    data,
    isError,
    isFetching,
    isLoading,
    isPaused,
    isPlaceholderData,
    refetch,
  } = useQuery({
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
  const state = data ? getDayState(data.count, date === today) : null
  // It is wrong only for the moment after a line was undone, until the lines are there.
  const shownState =
    state ?? (knownCount ? getDayState(knownCount, date === today) : null)
  /** A day without lines that is no rest day: nobody had a line yet, or it is still to come. */
  const otherDay = describeOtherDay(date, {
    today,
    startDay,
    isEmpty: data?.count === 0,
  })
  const description = match({ isPaused, isError })
    .with({ isPaused: true }, () =>
      data
        ? 'Offline. Showing the last loaded lines.'
        : 'Connect to the internet to load this day.',
    )
    .with({ isError: true }, () =>
      data
        ? 'Day details could not refresh. Showing the last loaded lines.'
        : 'Day details could not load.',
    )
    .otherwise(
      () =>
        otherDay?.voice ??
        state?.voice ??
        (isClerkQueryReady
          ? 'Loading day details…'
          : 'Waiting for your session…'),
    )
  const isToday = date === today

  // Nobody can have finished a line tomorrow.
  const hasNextDay = date !== null && date < today

  const handlePreviousDay = (): void => {
    onNavigate?.(-1)
  }

  const handleNextDay = (): void => {
    if (!hasNextDay) return
    onNavigate?.(1)
  }

  // The keys share the handlers of the two buttons, so both stop at today.
  // Esc dismiss is delegated to Radix Dialog natively (don't double-handle).
  useKeyboardNav({
    isOpen: isOpen && onNavigate !== undefined,
    onPrev: handlePreviousDay,
    onNext: handleNextDay,
    // Dictated text would press J and K; the arrow keys stay.
    hasLetters: areSingleKeysOn,
  })

  const categoryTotals = getDayCategoryTotals(data?.tasks ?? [])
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
        // The top edge stays, so the buttons for the days do not move away from the pointer.
        showCloseButton={false}
        className="top-4 max-h-[calc(100dvh-2rem)] translate-y-0 overflow-y-auto sm:top-[max(1rem,12dvh)] sm:max-h-[calc(100dvh-1rem-max(1rem,12dvh))] sm:max-w-xl"
      >
        {date && (
          <>
            {/* Close and the days beside this one stay in view at the end of a long day. The box scrolls inside
                its padding, so the edge that it stands at is as far up as its own margin. */}
            <DialogHeader className="sticky -top-6 z-10 -mx-6 -mt-6 bg-background px-6 pb-1 pt-6">
              <DialogTitle className="type-h2 flex items-center gap-3 pr-8 font-semibold first-letter:uppercase">
                <span
                  aria-hidden="true"
                  className="size-6 shrink-0 rounded-[5px] border bg-muted"
                  style={{ backgroundColor: shownState?.bandToken }}
                />
                <span className="first-letter:uppercase">
                  {otherDay?.name ?? shownState?.name ?? 'Day details'}
                </span>
              </DialogTitle>
              <div className="flex items-center gap-1">
                <p className="type-body min-w-0 flex-1">
                  <time dateTime={date}>
                    {formatCalendarDay(date, 'longWithWeekday')}
                  </time>
                  {data && data.count > 0
                    ? ` · ${describeDayCount(data.count)}`
                    : null}
                </p>
                {onNavigate ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={handlePreviousDay}
                      title="Previous day (← or K)"
                      aria-label="Previous day"
                    >
                      <ChevronLeft />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      // Stays focusable, so the keyboard keeps its place on the last day.
                      aria-disabled={!hasNextDay}
                      className="aria-disabled:text-muted-foreground/60 aria-disabled:cursor-default aria-disabled:hover:bg-background"
                      onClick={handleNextDay}
                      title={
                        hasNextDay
                          ? 'Next day (→ or J)'
                          : 'Today is the last day'
                      }
                      aria-label="Next day"
                    >
                      <ChevronRight />
                    </Button>
                  </>
                ) : null}
              </div>
              <DialogDescription
                aria-live="polite"
                className="text-sm text-muted-foreground"
              >
                {description}
              </DialogDescription>
              {/* Last, so that the keyboard starts at the days. */}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-2.5 top-2.5"
                aria-label="Close"
                title="Close (Esc)"
                onClick={() => onOpenChange(false)}
              >
                <X />
              </Button>
            </DialogHeader>

            {isError && !isPaused && (
              <Button
                variant="outline"
                type="button"
                className="justify-self-start"
                disabled={!isClerkQueryReady || isFetching}
                onClick={() => void refetch()}
              >
                {isFetching ? 'Retrying…' : 'Retry day details'}
              </Button>
            )}
            {/* A rest day has said everything above. */}
            {data?.count === 0 && isToday ? (
              <p className="text-sm text-muted-foreground">
                Lines from your Mac show up here by themselves.
              </p>
            ) : null}
            {isLoading ? <ComingLines count={knownCount ?? 0} /> : null}
            {data && data.count > 0 && (
              <div className="space-y-3">
                {/* With one line each, the rows below say the same. */}
                {categoryTotals.some(({ count }) => count > 1) ? (
                  <CategoryTotals
                    key={date}
                    categories={categoryTotals}
                    label="Categories on this day"
                  />
                ) : null}
                <ul
                  aria-label="Finished lines of this day"
                  className="divide-y border-t"
                >
                  {data.tasks.map((task) => (
                    <li key={`${task.source}-${task.id}`}>
                      <FinishedLineRow entry={task} />
                    </li>
                  ))}
                </ul>
                <CopyLinesButton
                  // "Copied." belongs to these lines; a new one can arrive meanwhile.
                  key={[date, data.count].join()}
                  tasks={data.tasks}
                />
              </div>
            )}
            {data?.count === 0 ? null : (
              <SaveImageButton
                key={date}
                detailLabel={nameImageLines(data?.count ?? 0)}
                filename={`corelive-${date}.png`}
                createImage={
                  shareCard &&
                  (async (withLines) =>
                    exportDayAsImage(
                      withLines
                        ? {
                            ...shareCard,
                            lines: data?.tasks.map(({ title }) => title),
                          }
                        : shareCard,
                    ))
                }
              />
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Names the choice that puts the lines on the picture; it has room for the first ones only.
 * @example nameImageLines(9) // => 'Show the first 6 lines in the image'
 */
function nameImageLines(count: number): string {
  return count > CARD_LINES
    ? `Show the first ${CARD_LINES} lines in the image`
    : 'Show the lines in the image'
}

/** Names a day without lines that nobody rested on.
 * @returns Nothing for a real rest day, for today, and for a day with lines.
 * @example describeOtherDay('2030-01-01', { today: '2027-01-01', startDay: null, isEmpty: true })?.name // => 'still to come'
 */
function describeOtherDay(
  date: string | null,
  {
    today,
    startDay,
    isEmpty,
  }: { today: string; startDay: string | null; isEmpty: boolean },
): { name: string; voice: string } | null {
  if (date === null || !isEmpty) return null
  if (date > today)
    return { name: 'still to come', voice: 'This day is still to come.' }
  return startDay !== null && date < startDay
    ? {
        name: 'before your first line',
        voice: 'You had no finished line yet.',
      }
    : null
}

/** Keeps the room of the lines while they load, so the window does not grow under the pointer.
 * @param count - How many lines come; the year knows it already. Nothing shows for 0.
 * @example <ComingLines count={5} />
 */
function ComingLines({ count }: { count: number }) {
  return (
    <ul aria-hidden="true" className="divide-y border-t empty:hidden">
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="py-2.5">
          <Skeleton className="h-[22px] w-2/3" />
        </li>
      ))}
    </ul>
  )
}
