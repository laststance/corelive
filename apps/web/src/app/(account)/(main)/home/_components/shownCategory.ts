import type { HeatmapDay } from '@/hooks/useHeatmapData'

import type { CompletedFilterCategory } from './CompletedTodosFilters'
import { readJournalLink } from './journalLink'

/** The category that the page shows, with everything inside it. */
export interface ShownCategory {
  name: string
  /** Its own number and the ones of its subcategories. */
  ids: ReadonlySet<number>
}

/**
 * Reads which category the page shows, so that Activity has the same lines as the Journal.
 * {@link ContributionGraph} calls it with the address.
 * @returns Nothing without a category, and for one that is not there any more.
 * @example readShownCategory(new URLSearchParams('category=2'), categories) // => { name: 'Work', ids: Set { 2, 7 } }
 */
export function readShownCategory(
  searchParams: Pick<URLSearchParams, 'get'>,
  categories: readonly CompletedFilterCategory[] | undefined,
): ShownCategory | null {
  const { categoryId, availableCategories } = readJournalLink(
    searchParams,
    categories,
  )
  const category = availableCategories.find(({ id }) => id === categoryId)
  if (!category) return null
  const inside =
    searchParams.get('direct') === null
      ? availableCategories.filter(({ parentId }) => parentId === category.id)
      : []
  return {
    name: category.name,
    ids: new Set([category, ...inside].map(({ id }) => id)),
  }
}

/** Keeps only the lines of some categories in the days of a year.
 * @returns Days with at least one such line, with their numbers.
 * @example narrowDays(dataByDate, work).get('2026-12-31')?.count // => 2
 */
export function narrowDays(
  dataByDate: ReadonlyMap<string, HeatmapDay>,
  { ids }: ShownCategory,
): Map<string, HeatmapDay> {
  const days = new Map<string, HeatmapDay>()
  for (const [date, day] of dataByDate) {
    const categories = day.categories.filter(({ id }) => ids.has(id))
    const count = categories.reduce((sum, category) => sum + category.count, 0)
    if (count > 0) days.set(date, { date, count, categories })
  }
  return days
}
