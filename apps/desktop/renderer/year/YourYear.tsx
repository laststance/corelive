import type { FinishedDay } from '@corelive/desktop-contract/offline-editor-api'
import type {
  LocalCategory,
  OfflineEditorSnapshot,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { formatCalendarDay } from '@corelive/live-editor/formatCalendarDay'
import { shiftIsoDate } from '@corelive/live-editor/shiftIsoDate'
import { Button } from '@corelive/live-editor/ui/button'
import { CalendarSearch, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react'

import { lineClock } from '../clock'
import type {
  DurableEditorStore,
  UndoneLine,
} from '../editor/DurableEditorStore'
import { finishKeys } from '../editor/isApplePlatform'
import { FinishedLineRow } from '../FinishedLineRow'
import {
  ActionMessage,
  type ActionFeedback,
  type NextAfterResult,
} from '../NativeFooter'
import { RepairDialog } from '../RepairDialog'
import { useSingleClick } from '../useSingleClick'

import { useFinishedDay, useFinishedYear } from './useFinishedLines'
import { useLocalDay } from './useLocalDay'
import { countLines, YearGrid, YearLegend } from './YearGrid'
import { firstDayOfYear } from './yearLayout'

/** The width of an element, measured before the first paint and after each change.
 * @returns 0 until it is measured.
 * @example const width = useWidth(ref)
 */
function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width)
    })
    observer.observe(element)
    // The observer answers after the paint, and the grid has to be there with the first one.
    setWidth(element.clientWidth)
    return (): void => observer.disconnect()
  }, [ref])
  return width
}

type DayLine = FinishedDay['lines'][number]

/** Under this height the grid alone fills the window. */
const LOW_WINDOW_PX = 560

/**
 * Shows each day of the last 365 with the lines that were finished on this Mac, without an account.
 *
 * {@link NativeEditor} opens it over the note, from the header or from View ▸ Your Year. It reads the
 * finished lines from main only while it is open. Below the grid are the lines of the open day: today
 * at first, and after midnight the new day when today was open.
 * @param onClose - Leaves for the note or for the button that opened the view.
 * @param onWrite - Leaves for the note, to write the first line.
 * @param error - Why the last action failed, such as Undo in the header.
 * @param feedback - The result of the last action.
 * @example <YourYear store={store} main={main} onClose={close} onWrite={write} error={null} feedback={feedback} onDismiss={dismiss} onSelect={select} />
 */
export function YourYear({
  store,
  main,
  busy,
  onUndo,
  onClose,
  onWrite,
  error,
  feedback,
  onDismiss,
  onSelect,
  onFeedback,
}: {
  store: DurableEditorStore
  main: Extract<OfflineEditorSnapshot, { phase: 'ready' }>
  /** A command is running. */
  busy: boolean
  onUndo: (line: UndoneLine) => Promise<void>
  onFeedback: (text: string, next?: NextAfterResult) => void
  onClose: () => void
  onWrite: () => void
  error: string | null
  feedback: ActionFeedback | null
  onDismiss: () => void
  onSelect: (categoryId: string) => Promise<void>
}) {
  const { today, timezone } = useLocalDay()
  /** The line that gets another category. */
  const [moving, setMoving] = useState<DayLine | null>(null)
  /** The button that opened the dialog; its row can be gone when the dialog closes. */
  const moveButton = useRef<Element | null>(null)
  /** Null follows today, also over midnight. */
  const [chosenDay, setChosenDay] = useState<string | null>(null)
  const firstDay = firstDayOfYear(today)
  // A chosen day can leave the year at midnight, or lie ahead after a flight to the west.
  const openDay =
    chosenDay === null || chosenDay > today
      ? today
      : chosenDay < firstDay
        ? firstDay
        : chosenDay
  const source = {
    host: store.host,
    generation: main.generation,
    revision: main.workspace.revision,
    timezone,
  }
  const year = useFinishedYear(source, today)
  const day = useFinishedDay(source, openDay)

  const pane = useRef<HTMLDivElement>(null)
  /** Where the keyboard was last in this view. */
  const lastFocused = useRef<HTMLElement | null>(null)
  const daySection = useRef<HTMLElement>(null)
  /** The first line of the day has to come into sight when it is there: after a click on a cell, and in a
   * low window from the start, because the last weeks and their lines stand below its edge. */
  const isRevealing = useRef(window.innerHeight < LOW_WINDOW_PX)
  const content = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const dayTitle = useRef<HTMLHeadingElement>(null)
  const width = useWidth(content)
  useEffect(() => {
    title.current?.focus()
  }, [])
  // The lines of another day under this heading would tell a wrong story.
  const lines = day.value?.day === openDay ? day.value : null
  useLayoutEffect(() => {
    const last = lastFocused.current
    const active = document.activeElement
    if (!last || (active !== last && active !== document.body)) return
    const isGone = !last.isConnected || last.matches(':disabled')
    // The cell with the focus is the open day, also after midnight or when a new width moved it.
    if (last.dataset.day && (isGone || last.dataset.day !== openDay))
      pane.current
        ?.querySelector<HTMLElement>(`[data-day="${openDay}"]`)
        ?.focus({ preventScroll: true })
    // A pressed button that is off or gone drops the focus on the page, where Escape does nothing.
    else if (isGone)
      (dayTitle.current ?? title.current)?.focus({ preventScroll: true })
  })
  /** Scrolls only until the first line is seen, so the grid stays under the pointer for the next click. */
  const reveal = (): void =>
    daySection.current
      ?.querySelector('li, [data-empty]')
      ?.scrollIntoView({ block: 'nearest' })
  useLayoutEffect(() => {
    if (!lines || !isRevealing.current) return
    isRevealing.current = false
    reveal()
  }, [lines])

  // The first counts get new cells, so a year that opens does not fade in.
  const stage = year.value ? 'counted' : 'loading'
  const open = (next: string): void =>
    setChosenDay(next === today ? null : next)
  const readAgain = (): void => {
    year.readAgain()
    day.readAgain()
  }
  // A window can be seen for the first time with an answer that failed; both ask together.
  const hasFailed = year.hasFailed || day.hasFailed
  const isEmpty = year.value?.total === 0
  const isWithoutOlder = year.value?.isArchiveUnreadable === true

  return (
    <div
      ref={pane}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      onFocus={(event) => {
        lastFocused.current = event.target
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
    >
      <section
        id="your-year"
        aria-labelledby="your-year-title"
        // The room of a scroll bar stays reserved. A bar that comes and goes would change the width, and the cells with it, without end.
        className="min-h-12 min-w-0 flex-1 overflow-y-auto px-6 py-4 text-sm [scrollbar-gutter:stable]"
      >
        <div ref={content} className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            {/* The title stands as high as that of Details, whose row is as high as this button. */}
            <div className="space-y-0.5 pt-1">
              <h2
                id="your-year-title"
                ref={title}
                tabIndex={-1}
                className="w-fit rounded text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Your year
              </h2>
              {/* The room stays while the lines are counted, so the grid does not jump. */}
              {!isEmpty && (
                <p className="min-h-5 font-medium tabular-nums">
                  {year.value && countLines(year.value.total)}
                  {!year.value && !year.hasFailed && (
                    // Only a slow read says so; the usual one is done before anyone could read this.
                    <span
                      role="status"
                      className="animate-in fade-in fill-mode-both font-normal text-muted-foreground delay-300"
                    >
                      Loading your year…
                    </span>
                  )}
                </p>
              )}
              <p className="type-small text-muted-foreground">
                {describeRange(isEmpty, main.sync.state !== 'local-only')}
              </p>
            </div>
          </div>
          {(hasFailed || isWithoutOlder) && (
            <div role="alert" className="flex flex-wrap items-center gap-x-2">
              <p className="min-w-40 flex-1">
                {hasFailed
                  ? 'Could not read your finished lines. No file was changed.'
                  : 'Some older lines could not be read, so they are missing here. Their file is still on this Mac.'}
              </p>
              <Button variant="outline" size="sm" onClick={readAgain}>
                Try again
              </Button>
            </div>
          )}
          {width > 0 && (year.value || !year.hasFailed) && (
            <>
              <YearGrid
                key={stage}
                days={year.value?.days ?? null}
                isWithoutOlder={isWithoutOlder}
                today={today}
                openDay={openDay}
                width={width}
                onOpen={open}
                onReveal={(clicked) => {
                  if (lines && clicked === openDay) reveal()
                  else isRevealing.current = true
                }}
                onRead={() => dayTitle.current?.focus()}
              />
              <YearLegend />
            </>
          )}
          {isEmpty && !isWithoutOlder && (
            <div className="space-y-2 border-t border-border pt-3">
              <p>Write a line and press {finishKeys()}. It shows up here.</p>
              <Button size="sm" onClick={onWrite}>
                Write a line
              </Button>
            </div>
          )}
          {year.value && (!isEmpty || isWithoutOlder) && (
            <section
              ref={daySection}
              aria-labelledby="open-day-title"
              aria-busy={lines === null}
              className="space-y-1 border-t border-border pt-2"
            >
              <DayHeader
                titleRef={dayTitle}
                day={openDay}
                firstDay={firstDay}
                today={today}
                count={
                  year.value.days.find((each) => each.day === openDay)?.count ??
                  0
                }
                onOpen={open}
              />
              {/* Until the lines of this day are there, the list before keeps its room, so nothing moves under the pointer. */}
              {day.value && (
                <div className={lines ? undefined : 'invisible'}>
                  <DayLines
                    lines={day.value.lines}
                    timezone={timezone}
                    categories={main.workspace.categories}
                    busy={busy}
                    onUndo={onUndo}
                    onMove={(line) => {
                      moveButton.current = document.activeElement
                      setMoving(line)
                    }}
                    emptyText={
                      day.value.isArchiveUnreadable
                        ? 'No lines could be read for this day.'
                        : openDay === today
                          ? 'Lines you finish today show up here.'
                          : 'A rest day.'
                    }
                  />
                  {day.value.lines.length < day.value.total && (
                    <Button variant="outline" size="sm" onClick={day.showMore}>
                      Show more
                    </Button>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      </section>
      {moving?.title && (
        <RepairDialog
          repair={{
            kind: 'move',
            completion: {
              id: moving.id,
              title: moving.title,
              categoryId: moving.categoryId ?? '',
            },
          }}
          main={main}
          store={store}
          onClose={() => setMoving(null)}
          restoreFocus={() => {
            const opener = moveButton.current
            if (
              opener instanceof HTMLButtonElement &&
              opener.isConnected &&
              !opener.disabled
            )
              opener.focus()
            else (dayTitle.current ?? title.current)?.focus()
          }}
          onFeedback={onFeedback}
        />
      )}
      {(error || feedback) && (
        <div
          ref={(message) => {
            // The Undo button in the header goes away with its press. Without a focus Escape would do nothing.
            if (document.activeElement === document.body)
              message?.focus({ preventScroll: true })
          }}
          tabIndex={-1}
          className="shrink-0 border-t border-border outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <ActionMessage
            error={error}
            feedback={feedback}
            onDismiss={onDismiss}
            onSelect={onSelect}
          />
        </div>
      )}
    </div>
  )
}

/**
 * Names the open day and leads to another one: the day before, the day after, any day, or today.
 *
 * These buttons are the way to a day for someone who cannot hit a small cell of {@link YearGrid}.
 * @param titleRef - Takes the focus when the writer goes from the grid to the lines.
 * @example <DayHeader titleRef={ref} day="2026-12-30" firstDay={first} today={today} count={2} onOpen={open} />
 */
function DayHeader({
  titleRef,
  day,
  firstDay,
  today,
  count,
  onOpen,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>
  day: string
  firstDay: string
  today: string
  count: number
  onOpen: (day: string) => void
}) {
  const field = useRef<HTMLInputElement>(null)
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2">
      <div className="py-1">
        <h3
          id="open-day-title"
          ref={titleRef}
          tabIndex={-1}
          className="w-fit rounded font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {day === today
            ? `Today, ${formatCalendarDay(day)}`
            : formatCalendarDay(day, 'longWithWeekday')}
        </h3>
        {count > 0 && (
          <p className="type-small tabular-nums text-muted-foreground">
            {countLines(count)}
          </p>
        )}
      </div>
      <div className="-mr-2 ml-auto flex items-center">
        {day !== today && (
          <Button variant="ghost" size="sm" onClick={() => onOpen(today)}>
            Today
          </Button>
        )}
        <div className="relative">
          {/* Only its calendar is used: the button opens it, and its own text would repeat the heading. */}
          <input
            ref={field}
            type="date"
            tabIndex={-1}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-0"
            min={firstDay}
            max={today}
            value={day}
            onChange={({ target }) => {
              if (target.value && target.validity.valid) onOpen(target.value)
            }}
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label="Choose a day"
            title="Choose a day"
            onClick={() => field.current?.showPicker()}
          >
            <CalendarSearch aria-hidden="true" />
          </Button>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Previous day"
          title="Previous day"
          disabled={day === firstDay}
          onClick={() => onOpen(shiftIsoDate(day, -1))}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next day"
          title="Next day"
          disabled={day === today}
          onClick={() => onOpen(shiftIsoDate(day, 1))}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  )
}

/** Says which lines the grid has, below its title.
 * @example describeRange(false, false) // => 'In the last 365 days, on this Mac.'
 */
const describeRange = (isEmpty: boolean, hasAccount: boolean): string =>
  `${isEmpty ? 'No finished lines in' : 'In'} the last 365 days, on this Mac${hasAccount ? ' only. CoreLive Dashboard shows your whole account.' : '.'}`

/** Lists the lines of a day, with the buttons that {@link NativeDetails} has for each.
 * @param emptyText - What stands here on a day without lines.
 * @example <DayLines lines={lines} timezone="Asia/Tokyo" categories={categories} busy={false} onUndo={undo} onMove={move} emptyText="A rest day." />
 */
function DayLines({
  lines,
  timezone,
  emptyText,
  onUndo,
  ...rowProps
}: {
  lines: DayLine[]
  timezone: string
  categories: LocalCategory[]
  busy: boolean
  onUndo: (line: DayLine) => Promise<void>
  onMove: (line: DayLine) => void
  emptyText: string
}) {
  const onlyFirstClick = useSingleClick()
  if (lines.length === 0)
    return (
      <p data-empty className="pb-1 text-muted-foreground">
        {emptyText}
      </p>
    )
  const clock = lineClock(timezone)
  return (
    // The next line comes under the pointer when one goes away.
    <ul onClickCapture={onlyFirstClick}>
      {lines.map((line) => (
        <FinishedLineRow
          key={line.id}
          line={line}
          clock={clock}
          {...rowProps}
          onUndo={onUndo}
        />
      ))}
    </ul>
  )
}
