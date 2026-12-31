import {
  HEATMAP_LEVEL_TOKENS,
  type Intensity,
} from '@corelive/live-editor/heatmap-intensity'

import { makeYear, WEEK_DAYS, YEAR_WEEKS } from './madeUpYear'

const CELL = 19
const STEP = 22
const WIDTH = YEAR_WEEKS * STEP - (STEP - CELL)
const HEIGHT = WEEK_DAYS * STEP - (STEP - CELL)

/** The days before today never change while the page is open. */
const EARLIER_DAYS = makeYear()

/**
 * A year as CoreLive draws it, with made-up days. The last square is today and follows the note.
 *
 * It is a picture and no control: the days are invented, so there is nothing to open. A narrow
 * screen shows the end of the year, because today stands there.
 * @param todayLevel - Level of the last square.
 * @example <YearPicture todayLevel={2} />
 */
export function YearPicture({ todayLevel }: { todayLevel: Intensity }) {
  return (
    <svg
      role="img"
      aria-label="A made-up year in CoreLive: one square for each day, warmer with more finished lines. The last square is today."
      // One more unit on each side keeps the outline of today whole.
      viewBox={`-1 -1 ${WIDTH + 2} ${HEIGHT + 2}`}
      preserveAspectRatio="xMaxYMid slice"
      className="h-24 w-full [forced-color-adjust:none] [mask-image:linear-gradient(to_right,transparent,black_2rem)] md:h-auto md:[mask-image:none]"
    >
      {[...EARLIER_DAYS, todayLevel].map((level, day) => {
        const isToday = day === EARLIER_DAYS.length
        return (
          <rect
            key={day}
            x={Math.floor(day / WEEK_DAYS) * STEP}
            y={(day % WEEK_DAYS) * STEP}
            width={CELL}
            height={CELL}
            rx={3}
            style={{ fill: HEATMAP_LEVEL_TOKENS[level] }}
            className={
              isToday
                ? 'stroke-foreground [stroke-width:1.5px] motion-safe:transition-[fill] motion-safe:duration-[400ms] motion-safe:ease-out'
                : undefined
            }
          />
        )
      })}
    </svg>
  )
}
