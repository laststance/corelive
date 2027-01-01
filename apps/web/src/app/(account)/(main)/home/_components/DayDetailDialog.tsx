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
import { cn } from '@/lib/utils'
import type { DayDetailTask } from '@/server/schemas/completed'

import { CategoryTotals } from './CategoryTotals'
import { CopyLinesButton } from './CopyLinesButton'
import { describeDayCount } from './describeDayCount'
import { FinishedLineRow } from './FinishedLineRow'
import { describeActivityDay, getDayState } from './getDayState'
import { INLINE_BUTTON_CLASS } from './inlineButton'
import { SaveImageButton } from './SaveImageButton'
import type { ShownCategory } from './shownCategory'

interface DayDetailDialogProps {
  date: string | null
  /** Lines of the day as the heatmap knows them, so that the day has its color and name while its lines load. */
  knownCount?: number
  /** Day of the first finished line of the account; nobody rested before it. */
  startDay?: string | null
  /** The category that the page shows. The day then begins with the lines of this category. */
  category?: ShownCategory | null
  /** How many lines of the day the year counts in it. */
  knownCategoryCount?: number
  /** Shows every line all the same. */
  isWhole?: boolean
  /** Hears the button that shows the other lines, or hides them again. */
  onWholeChange?: (isWhole: boolean) => void
  onOpenChange: (open: boolean) => void
  /** Dashboard heading to focus when the opening control is unavailable. */
  fallbackFocusRef?: RefObject<HTMLElement | null>
  /**
   * Optional day navigation callback. When provided, `< >` icon buttons are
   * rendered inside DialogHeader. The handler receives a signed day offset
   * (`-1` for previous, `1` for next) and is expected to swap `date` for the
   * shifted YYYY-MM-DD on the parent. The buttons and the
   * keys of {@link useKeyboardNav} both call it.
   */
  onNavigate?: (dayOffset: -1 | 1) => void
}

/**
 * Shows one day: its color and name, its categories, and every line finished on it.
 *
 * {@link ContributionGraph} opens it for the day in the address, from a cell, from Today, from the
 * chart and from the journal. The arrow keys, J and K go to the day before and after, up to today.
 * @param date - YYYY-MM-DD day; null keeps the dialog closed.
 * @param category - Without it, and on a day that has no other line, the day is shown as it was.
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
  category = null,
  knownCategoryCount,
  isWhole = false,
  onWholeChange,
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
        // Bucket the cell's day by the browser's local zone so the
        // dialog's entries match the locally-rendered heatmap cell exactly.
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    }),
    enabled: isClerkQueryReady && date !== null,
  })

  const { tasks, count, dayCount, hasOthers, isNarrowed } = chooseLines(data, {
    category,
    isWhole,
    knownCount,
    knownCategoryCount,
  })
  const shareCard =
    date && !isPlaceholderData ? getActivityCardInput(date, data) : null
  const isOpen = date !== null
  const isToday = date === today
  const shownState = describeShownDay(count, {
    isToday,
    isLoaded: data !== undefined,
    categoryName: isNarrowed ? category?.name : undefined,
  })
  /** A day without lines that is no rest day: nobody had a line yet, or it is still to come. */
  const otherDay = describeOtherDay(date, {
    today,
    startDay,
    isEmpty: data?.count === 0,
  })
  const description = match({ isPaused, isError, hasDay: data !== undefined })
    .with(
      { isPaused: true, hasDay: true },
      () => 'Offline. Showing the last loaded lines.',
    )
    .with({ isPaused: true }, () => 'Connect to the internet to load this day.')
    .with(
      { isError: true, hasDay: true },
      () => 'Day details could not refresh. Showing the last loaded lines.',
    )
    .with({ isError: true }, () => 'Day details could not load.')
    // Not before the lines are there, or nobody would hear that they are on their way.
    .with({ hasDay: false }, () =>
      isClerkQueryReady ? 'Loading day details…' : 'Waiting for your session…',
    )
    .otherwise(() =>
      isNarrowed
        ? `${describeDayCount(dayCount)} on this day.`
        : (otherDay?.voice ?? getDayState(dayCount, isToday).voice),
    )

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

  const categoryTotals = getDayCategoryTotals(tasks)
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
            <DialogHeader className="sticky -top-6 z-10 -mx-6 -mt-6 min-w-0 bg-background px-6 pt-6 pb-1">
              <DialogTitle className="flex items-center gap-3 pr-8 type-h2 font-semibold first-letter:uppercase">
                <span
                  aria-hidden="true"
                  className="size-6 shrink-0 rounded-[5px] border bg-muted"
                  style={{ backgroundColor: shownState?.bandToken }}
                />
                <span className="min-w-0 wrap-anywhere first-letter:uppercase">
                  {otherDay?.name ?? shownState?.name ?? 'Day details'}
                </span>
              </DialogTitle>
              <div className="flex items-center gap-1">
                <p className="min-w-0 flex-1 type-body">
                  <time dateTime={date}>
                    {formatCalendarDay(date, 'longWithWeekday')}
                  </time>
                  {data && data.count > 0 && !isNarrowed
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
                      className="aria-disabled:cursor-default aria-disabled:text-muted-foreground/60 aria-disabled:hover:bg-background"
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
              <div className="flex min-h-6 items-baseline justify-between gap-3">
                <DialogDescription
                  aria-live="polite"
                  className="text-sm text-muted-foreground"
                >
                  {description}
                </DialogDescription>
                {hasOthers && category ? (
                  <OtherLinesButton
                    dayCount={dayCount}
                    categoryName={category.name}
                    isWhole={isWhole}
                    onWholeChange={onWholeChange}
                  />
                ) : null}
              </div>
              {/* Last, so that the keyboard starts at the days. */}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute top-2.5 right-2.5"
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
            {isLoading ? <ComingLines count={count} /> : null}
            {tasks.length > 0 && (
              <div className="space-y-3">
                {/* With one line each, the rows below say the same. Beside one category, the title does. */}
                {!isNarrowed &&
                categoryTotals.some(({ count }) => count > 1) ? (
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
                  {tasks.map((task) => (
                    <li key={`${task.source}-${task.id}`}>
                      <FinishedLineRow entry={task} />
                    </li>
                  ))}
                </ul>
                <CopyLinesButton
                  // "Copied." belongs to these lines; a new one can arrive meanwhile.
                  key={[date, tasks.length].join()}
                  tasks={tasks}
                />
              </div>
            )}
            {/* The picture is one of the whole day. */}
            {data?.count === 0 || isNarrowed ? null : (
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

/**
 * Chooses the lines that an open day shows: beside one category only its own, until somebody asks for the whole day.
 * {@link DayDetailDialog} calls it. What the year counted stands in until the lines are there.
 * @returns The shown lines and their number, the number of the whole day, whether it has lines beside those of the
 * category, and whether these are hidden now. Without any, nothing is hidden, and the day is shown like any other.
 * @example chooseLines(day, { category: reading, isWhole: false }) // => { count: 1, dayCount: 5, isNarrowed: true, … }
 */
function chooseLines(
  day: { count: number; tasks: DayDetailTask[] } | undefined,
  {
    category,
    isWhole,
    knownCount = 0,
    knownCategoryCount = 0,
  }: {
    category: ShownCategory | null
    isWhole: boolean
    knownCount?: number
    knownCategoryCount?: number
  },
) {
  const all = day?.tasks ?? []
  const dayCount = day?.count ?? knownCount
  if (category === null)
    return {
      tasks: all,
      count: dayCount,
      dayCount,
      hasOthers: false,
      isNarrowed: false,
    }
  const own = all.filter((task) => category.ids.has(task.category?.id ?? 0))
  const ownCount = day ? own.length : knownCategoryCount
  const hasOthers = ownCount < dayCount
  const isNarrowed = hasOthers && !isWhole
  return {
    tasks: isNarrowed ? own : all,
    count: isNarrowed ? ownCount : dayCount,
    dayCount,
    hasOthers,
    isNarrowed,
  }
}

/** Gives the open day its color and its name. Beside one category they are the ones of its square in Activity.
 * @param count - The shown lines.
 * @param isLoaded - Only an answer of the server can establish a rest day. Until then the number of the year counts. It
 * is wrong only for the moment after a line was undone.
 * @param categoryName - The category whose lines stand there alone.
 * @returns Nothing while nobody knows the day.
 * @example describeShownDay(1, { isToday: false, isLoaded: true, categoryName: 'Reading' })?.name // => '1 finished line in Reading'
 */
function describeShownDay(
  count: number,
  {
    isToday,
    isLoaded,
    categoryName,
  }: { isToday: boolean; isLoaded: boolean; categoryName?: string },
): Pick<ReturnType<typeof getDayState>, 'bandToken' | 'name'> | null {
  if (categoryName !== undefined)
    return {
      bandToken: getDayState(count).bandToken,
      name: describeActivityDay(count, { categoryName }),
    }
  return isLoaded || count > 0 ? getDayState(count, isToday) : null
}

/** Shows the other lines of a day, or only those of the category again. It is one button with two names, so that it
 * keeps the focus.
 * @example <OtherLinesButton dayCount={7} categoryName="Reading" isWhole={false} onWholeChange={setIsWhole} />
 */
function OtherLinesButton({
  dayCount,
  categoryName,
  isWhole,
  onWholeChange,
}: {
  dayCount: number
  categoryName: string
  isWhole: boolean
  onWholeChange?: (isWhole: boolean) => void
}) {
  return (
    <Button
      type="button"
      variant="link"
      className={cn(INLINE_BUTTON_CLASS, 'max-w-1/2 shrink-0 justify-end')}
      onClick={() => onWholeChange?.(!isWhole)}
    >
      <span className="truncate">
        {isWhole ? `Only ${categoryName}` : nameWholeDay(dayCount)}
      </span>
    </Button>
  )
}

/** Names the button that shows every line of a day.
 * @example nameWholeDay(7) // => 'Show all 7'
 */
function nameWholeDay(count: number): string {
  return count === 1 ? 'Show it' : `Show all ${count}`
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
