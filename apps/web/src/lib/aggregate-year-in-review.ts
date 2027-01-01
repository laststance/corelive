import type { HeatmapCategory, HeatmapDay } from '@/hooks/useHeatmapData'

import {
  rollupCategoryTotals,
  type RootCategoryTotal,
} from './rollupCategoryTotals'

/**
 * Minimum distinct active UTC days a user must have within the trailing
 * 365-day window to qualify for an automatic Year-in-Review banner.
 *
 * Picked to be generous toward casual users (DESIGN.md voice: additive,
 * never KPI guilt) while still excluding the "I opened the app twice in
 * 2026" edge case where YIR copy would read sarcastic instead of warm.
 */
export const YIR_MIN_ACTIVE_DAYS = 30

/**
 * Output of {@link aggregateYearInReview}. Everything is derived from
 * the same `dataByDate` Map the heatmap already uses — no new oRPC
 * call needed.
 *
 * @example
 * {
 *   totalCompleted: 412,
 *   activeDays: 178,
 *   topCategories: [
 *     { id: 1, name: 'writing', color: 'blue', count: 92 },
 *     { id: 2, name: 'reading', color: 'green', count: 71 },
 *     { id: 3, name: 'exercise', color: 'rose', count: 54 },
 *   ],
 *   months: [31, 28, 40, 35, 36, 30, 33, 29, 41, 38, 37, 34],
 *   fullestDay: { date: '2026-09-03', count: 11, categories: [] },
 *   year: 2026,
 *   eligible: true,
 * }
 */
export type YearInReview = {
  totalCompleted: number
  activeDays: number
  topCategories: RootCategoryTotal[]
  /** Finished lines of each month, January first. */
  months: number[]
  /** The day with the most finished lines, the first one on a tie, or null without any. */
  fullestDay: HeatmapDay | null
  /** Calendar year the review is anchored on (year of the local `todayIso`). */
  year: number
  /**
   * Whether the user has enough distinct active days for the modal to
   * auto-open. The modal STILL surfaces totals when `eligible` is false
   * — the field is a gate on auto-open, not on render.
   */
  eligible: boolean
}

/**
 * Maximum categories surfaced in the modal's "top categories" block.
 * Three keeps the modal scannable on a phone without scrolling and
 * mirrors the WeeklySummaryCard's chip cap.
 */
const TOP_CATEGORIES_COUNT = 3

/**
 * Aggregates the calendar year the supplied `today` falls in. Walks
 * every entry in `dataByDate` once, summing per-category counts and
 * counting distinct active days. Pure client-side math — same Map the
 * heatmap already fetched.
 *
 * The function is intentionally tolerant of `dataByDate` carrying
 * entries outside the anchor year (e.g. a 365-day window crossing
 * year boundaries): only entries whose ISO key starts with `${year}-`
 * are counted, so the rollup stays year-pure.
 *
 * @param dataByDate - Per-day heatmap entries from `useHeatmapData()`
 * @param todayIso - "Today" as a YYYY-MM-DD local-day key — production callers
 *   pass `getLocalTodayIsoDate()`
 * @returns
 * - `YearInReview` summary for `todayIso`'s calendar year
 * @example
 * aggregateYearInReview(new Map(), '2026-12-15')
 * // => { totalCompleted: 0, activeDays: 0, topCategories: [], months: [0, …], fullestDay: null, year: 2026, eligible: false }
 */
export function aggregateYearInReview(
  dataByDate: Map<string, HeatmapDay>,
  todayIso: string,
): YearInReview {
  const year = Number(todayIso.slice(0, 4))
  const yearPrefix = `${year}-`

  let totalCompleted = 0
  let activeDays = 0
  let fullestDay: HeatmapDay | null = null
  const months = Array.from({ length: 12 }, () => 0)
  const categoryTotals: HeatmapCategory[] = []

  for (const [isoDate, day] of dataByDate) {
    if (!isoDate.startsWith(yearPrefix)) continue
    if (day.count > 0) {
      activeDays++
      totalCompleted += day.count
      months[Number(isoDate.slice(5, 7)) - 1]! += day.count
      if (
        !fullestDay ||
        day.count > fullestDay.count ||
        (day.count === fullestDay.count && isoDate < fullestDay.date)
      )
        fullestDay = day
    }
    categoryTotals.push(...day.categories)
  }

  const topCategories = rollupCategoryTotals(categoryTotals).slice(
    0,
    TOP_CATEGORIES_COUNT,
  )

  return {
    totalCompleted,
    activeDays,
    topCategories,
    months,
    fullestDay,
    year,
    eligible: activeDays >= YIR_MIN_ACTIVE_DAYS,
  }
}

/**
 * Decides whether the Dashboard says that there is a year to read, for the
 * supplied date + summary. It does when:
 *
 * 1. The anchor date is in December (local month 12), AND
 * 2. The user has crossed {@link YIR_MIN_ACTIVE_DAYS} active days for
 *    the year.
 *
 * Why December: a year-end retrospective is a calmer prompt than a
 * mid-year banner — see DESIGN.md "Year-in-Review" §, which calls for
 * the modal to feel like a fireside recap, not a quarterly KPI.
 *
 * The `?force=YYYY-12-31` URL flag bypasses this gate for QA so we can
 * snapshot the modal mid-May without time-warping the system clock —
 * see {@link parseForceDate}.
 *
 * @param todayIso - Anchor day as a YYYY-MM-DD local-day key
 * @param summary - Aggregated review for that date's year
 * @returns
 * - `true` when the year is ready, `false` otherwise
 * @example
 * isYearReadyForReview('2026-12-15', eligibleSummary) // => true
 * isYearReadyForReview('2026-05-12', eligibleSummary) // => false
 * isYearReadyForReview('2026-12-15', notEligibleSummary) // => false
 */
export function isYearReadyForReview(
  todayIso: string,
  summary: Pick<YearInReview, 'eligible'>,
): boolean {
  const isDecember = todayIso.slice(5, 7) === '12'
  return isDecember && summary.eligible
}

/**
 * Picks the day whose year the review is about. In January that is still the year that just ended.
 * @param todayIso - Today's local date.
 * @returns Today, or December 31 of the last year during January.
 * @example getReviewDay('2027-01-02') // => '2026-12-31'
 */
export function getReviewDay(todayIso: string): string {
  return todayIso.slice(5, 7) === '01'
    ? `${Number(todayIso.slice(0, 4)) - 1}-12-31`
    : todayIso
}

/**
 * Counts the days of the year that a day belongs to, for a window that holds the whole year.
 * @example getDaysInYear('2028-12-31') // => 366
 */
export function getDaysInYear(isoDate: string): number {
  const year = Number(isoDate.slice(0, 4))
  return (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000
}

/**
 * Decides whether the Activity section offers the "Year in review" button.
 *
 * Unlike the automatic opening, one day with a line is enough: the visitor asked for it.
 * @param dataByDate - Heatmap days keyed by local date.
 * @param todayIso - Today's local date.
 * @param firstDay - Day of the oldest line; in January the loaded days have already lost the first ones of the year.
 * @returns True in December and in January when the reviewed year has any finished line.
 * @example canReopenYearInReview(dataByDate, '2026-12-15') // => true
 */
export function canReopenYearInReview(
  dataByDate: ReadonlyMap<string, HeatmapDay>,
  todayIso: string,
  firstDay: string | null = null,
): boolean {
  if (!['12', '01'].includes(todayIso.slice(5, 7))) return false
  const year = getReviewDay(todayIso).slice(0, 4)
  if (firstDay?.startsWith(year)) return true
  return [...dataByDate].some(
    ([date, { count }]) => date.startsWith(year) && count > 0,
  )
}

/**
 * Parses a `?force=YYYY-MM-DD` URL search param into a validated YYYY-MM-DD
 * local-day key. Returns `null` for missing, malformed, or non-calendar
 * values so the caller can fall back to `getLocalTodayIsoDate()` without
 * throwing.
 *
 * The flag is strictly opt-in (QA-only) and never exposed in the UI —
 * users who land on a URL carrying `?force=` see the same modal a real
 * December user would, which is the whole point of the flag.
 *
 * @param raw - Raw `?force=` value or `null` from `URLSearchParams.get`
 * @returns
 * - The validated YYYY-MM-DD string when `raw` is a real calendar date
 * - `null` when missing or malformed
 * @example
 * parseForceDate('2026-12-31')  // => '2026-12-31'
 * parseForceDate('2026-02-30')  // => null (not a real calendar date)
 * parseForceDate('bogus')       // => null
 * parseForceDate(null)          // => null
 */
export function parseForceDate(raw: string | null): string | null {
  if (!raw) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null
  const candidate = new Date(`${raw}T00:00:00.000Z`)
  if (Number.isNaN(candidate.getTime())) return null
  // Round-trip check rejects day-rollover inputs like `2026-02-30` (which
  // JS Date silently rolls to `2026-03-02`). Without this, the URL surface
  // says one date but the modal renders a different year.
  if (candidate.toISOString().slice(0, 10) !== raw) return null
  return raw
}
