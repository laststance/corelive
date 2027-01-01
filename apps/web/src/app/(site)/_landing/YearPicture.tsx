import {
  HEATMAP_LEVEL_TOKENS,
  type Intensity,
} from '@corelive/live-editor/heatmap-intensity'

import { makeYear, WEEK_DAYS, YEAR_WEEKS } from './madeUpYear'

const CELL = 19
const STEP = 22
const RADIUS = 3
const WIDTH = YEAR_WEEKS * STEP - (STEP - CELL)
const HEIGHT = WEEK_DAYS * STEP - (STEP - CELL)

/** Place of a day in the picture: weeks go to the right, weekdays down. */
function placeOfDay(day: number): { x: number; y: number } {
  return {
    x: Math.floor(day / WEEK_DAYS) * STEP,
    y: (day % WEEK_DAYS) * STEP,
  }
}

/** The days before today never change while the page is open. */
const EARLIER_DAYS = makeYear()

/**
 * One path for all days of a level. A shape for each day made the page 29 KB larger and its first
 * paint later. The path draws the inner square, and its round outline makes the soft corners.
 */
const PATHS = HEATMAP_LEVEL_TOKENS.map((_, level) =>
  EARLIER_DAYS.flatMap((dayLevel, day) => {
    if (dayLevel !== level) return []
    const { x, y } = placeOfDay(day)
    const inner = CELL - 2 * RADIUS
    return `M${x + RADIUS} ${y + RADIUS}h${inner}v${inner}h-${inner}z`
  }).join(''),
)

const TODAY = placeOfDay(EARLIER_DAYS.length)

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
      className="h-24 w-full [mask-image:linear-gradient(to_right,transparent,black_2rem)] [forced-color-adjust:none] md:h-auto md:[mask-image:none]"
    >
      {PATHS.map((path, level) => (
        <path
          key={level}
          d={path}
          strokeWidth={2 * RADIUS}
          strokeLinejoin="round"
          style={{
            fill: HEATMAP_LEVEL_TOKENS[level],
            stroke: HEATMAP_LEVEL_TOKENS[level],
          }}
        />
      ))}
      <rect
        {...TODAY}
        width={CELL}
        height={CELL}
        rx={RADIUS}
        style={{ fill: HEATMAP_LEVEL_TOKENS[todayLevel] }}
        className="stroke-foreground [stroke-width:1.5px] motion-safe:transition-[fill] motion-safe:duration-[400ms] motion-safe:ease-out"
      />
    </svg>
  )
}
