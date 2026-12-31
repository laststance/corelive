import type { FinishedYear } from '@corelive/desktop-contract/offline-editor-api'
import { calcMonthlyMaxDates } from '@corelive/live-editor/calcMonthlyMaxDates'
import { cn } from '@corelive/live-editor/cn'
import { formatCalendarDay } from '@corelive/live-editor/formatCalendarDay'
import {
  getHeatmapIntensityFromCount,
  HEATMAP_LEVEL_TOKENS,
} from '@corelive/live-editor/heatmap-intensity'
import {
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type SyntheticEvent,
} from 'react'

import { CELL_GAP_PX, dayForKey, isNarrow, layoutYear } from './yearLayout'

/** Rows 1 for the month names, 2 to 8 for Sunday to Saturday. */
const FIRST_DAY_ROW = 2
const WEEKDAYS = [
  { row: FIRST_DAY_ROW + 1, name: 'Mon' },
  { row: FIRST_DAY_ROW + 3, name: 'Wed' },
  { row: FIRST_DAY_ROW + 5, name: 'Fri' },
]
/** What each color stands for, in the order of {@link HEATMAP_LEVEL_TOKENS}. */
const LEVEL_NUMBERS = ['0', '1', '2–3', '4–6', '7+']

/** Says how many lines a day or a year has.
 * @example countLines(1) // => '1 finished line'
 */
export function countLines(count: number): string {
  return `${count.toLocaleString('en-US')} finished ${count === 1 ? 'line' : 'lines'}`
}

/** The day whose label is shown, and the middle of its cell. */
interface PointedDay {
  day: string
  left: number
  top: number
}

/**
 * Draws the year as one cell for each day, wrapped to the width of the pane.
 *
 * {@link YourYear} shows it above the lines of the open day. It is one Tab stop: the arrow keys move
 * by day and by week, and moving opens the day.
 * @param days - The days with finished lines, or null while they are read; then no cell says anything.
 * @param isWithoutOlder - Lines are missing, so a day without lines may have had some.
 * @param onOpen - Gets a day that was clicked or reached with a key.
 * @param onReveal - The lines of a clicked day have to be seen.
 * @param onRead - The writer goes from the grid to the lines, with Enter or the space bar.
 * @example <YearGrid days={year.days} isWithoutOlder={false} today={today} openDay={day} width={430} onOpen={open} onReveal={reveal} onRead={read} />
 */
export function YearGrid({
  days,
  isWithoutOlder,
  today,
  openDay,
  width,
  onOpen,
  onReveal,
  onRead,
}: {
  days: FinishedYear['days'] | null
  isWithoutOlder: boolean
  today: string
  openDay: string
  width: number
  onOpen: (day: string) => void
  onReveal: (day: string) => void
  onRead: () => void
}) {
  const [pointed, setPointed] = useState<PointedDay | null>(null)
  const counts = new Map(days?.map(({ day, count }) => [day, { count }]))
  const bestDays = calcMonthlyMaxDates(counts)
  const { cellPx, weekdayPx, bands } = layoutYear(today, width)
  const gridPx =
    weekdayPx + bands[0]!.weeks.length * (cellPx + CELL_GAP_PX) - CELL_GAP_PX
  const describe = (day: string): string => {
    const count = counts.get(day)?.count ?? 0
    if (count > 0) return countLines(count)
    return isWithoutOlder ? 'no lines could be read' : 'rest day'
  }

  const move = (event: KeyboardEvent<HTMLDivElement>): void => {
    // Keys with a modifier belong to the Mac and to the menu.
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onRead()
      return
    }
    const next = dayForKey(event.key, openDay, today)
    if (next === null) return
    event.preventDefault()
    onOpen(next)
    event.currentTarget
      .querySelector<HTMLElement>(`[data-day="${next}"]`)
      ?.focus()
  }
  const point = (event: SyntheticEvent<HTMLDivElement>): void => {
    const cell = event.target instanceof HTMLElement ? event.target : null
    const day = cell?.dataset.day
    setPointed(
      cell && day
        ? {
            day,
            left: cell.offsetLeft + cell.offsetWidth / 2,
            top: cell.offsetTop,
          }
        : null,
    )
  }

  return (
    <div
      role="group"
      aria-label="Finished lines by day. Arrow keys move between days."
      aria-busy={days === null}
      className="relative w-fit space-y-2 rounded-sm outline-offset-4 outline-ring has-[:focus-visible]:outline-2"
      style={{ '--cell': `${cellPx}px` } as CSSProperties}
      onKeyDown={move}
      onPointerOver={point}
      onPointerLeave={() => setPointed(null)}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) point(event)
      }}
      onBlur={() => setPointed(null)}
    >
      {bands.map(({ weeks, months }, band) => (
        <div
          key={band}
          className="grid text-xs text-muted-foreground"
          style={{
            gap: CELL_GAP_PX,
            // The gap after the names is part of their column.
            gridTemplateColumns: `${weekdayPx - CELL_GAP_PX}px repeat(${weeks.length}, var(--cell))`,
            gridTemplateRows: 'auto repeat(7, var(--cell))',
          }}
        >
          {months.map(({ week, name }) => (
            <span
              key={week}
              aria-hidden="true"
              className="whitespace-nowrap leading-4"
              style={{ gridRow: 1, gridColumn: `${week + 2} / -1` }}
            >
              {name}
            </span>
          ))}
          {WEEKDAYS.map(({ row, name }) => (
            <span
              key={name}
              aria-hidden="true"
              // As high as a cell, so the text of a small cell stands in its middle.
              className="flex h-[var(--cell)] items-center leading-none"
              style={{ gridRow: row, gridColumn: 1 }}
            >
              {isNarrow(width) ? name[0] : name}
            </span>
          ))}
          {weeks.map((week, column) =>
            week.map((day, weekday) => {
              if (day === null) return null
              const level = getHeatmapIntensityFromCount(
                counts.get(day)?.count ?? 0,
              )
              return (
                <button
                  key={day}
                  type="button"
                  data-day={day}
                  tabIndex={day === openDay ? 0 : -1}
                  disabled={days === null}
                  aria-label={
                    days
                      ? `${formatCalendarDay(day)}, ${describe(day)}`
                      : undefined
                  }
                  aria-pressed={days ? day === openDay : undefined}
                  className={cn(
                    'relative size-[var(--cell)] rounded-[2px] transition-colors duration-200 motion-reduce:transition-none',
                    // Rest days and days that are still read have an edge, or they would not be seen.
                    level === 0 && 'border border-border',
                    // The keyboard is always on the open day, and the ring around the grid shows that it is there.
                    days !== null && day === openDay
                      ? 'outline-solid outline-2 outline-foreground'
                      : 'outline-none',
                  )}
                  style={{
                    gridRow: weekday + FIRST_DAY_ROW,
                    gridColumn: column + 2,
                    backgroundColor: days
                      ? HEATMAP_LEVEL_TOKENS[level]
                      : undefined,
                  }}
                  onClick={() => {
                    onOpen(day)
                    onReveal(day)
                  }}
                >
                  {bestDays.has(day) && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'pointer-events-none absolute inset-1/4 rounded-full border',
                        level === 4 ? 'border-background' : 'border-foreground',
                      )}
                    />
                  )}
                </button>
              )
            }),
          )}
        </div>
      ))}
      {pointed && days && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute z-10 -mt-1.5 w-max max-w-full rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md"
          style={{
            left: pointed.left,
            top: pointed.top,
            // As far to the left as its cell is to the right, so the label always ends inside the grid.
            translate: `${(-100 * pointed.left) / gridPx}% -100%`,
          }}
        >
          {formatCalendarDay(pointed.day)} · {describe(pointed.day)}
        </span>
      )}
    </div>
  )
}

/** Says which number of lines each color stands for, and what the ring means.
 * @example <YearLegend />
 */
export function YearLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span className="sr-only">Finished lines on a day:</span>
      {HEATMAP_LEVEL_TOKENS.map((color, level) => (
        <span key={color} className="flex items-center gap-1 tabular-nums">
          <span
            aria-hidden="true"
            className={cn(
              'size-3 rounded-[2px]',
              level === 0 && 'border border-border',
            )}
            style={{ backgroundColor: color }}
          />
          {LEVEL_NUMBERS[level]}
        </span>
      ))}
      <span className="flex items-center gap-1">
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full border border-foreground"
        />
        Fullest day of the month
      </span>
    </div>
  )
}
