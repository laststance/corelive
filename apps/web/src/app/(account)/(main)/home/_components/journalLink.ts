import { isCompletedJournalFilterSupported } from '@corelive/desktop-contract/journal-search'
import { match } from 'ts-pattern'

import type { CompletedPeriod } from '@/lib/utils/resolveCompletedJournalDateRange'
import {
  CompletedJournalSearchSchema,
  DayDetailInputSchema,
} from '@/server/schemas/completed'

import type { CompletedFilterCategory } from './CompletedTodosFilters'

/** Changes to the journal's part of the address; an empty value removes its name. */
type JournalLinkChanges = Partial<
  Record<
    'search' | 'category' | 'direct' | 'filter' | 'period' | 'from' | 'to',
    string
  >
>

// Category IDs are PostgreSQL serial values.
const MAX_CATEGORY_ID = 2_147_483_647

/**
 * Reads the period and its range from the address, so a reload, Back and a shared link keep them.
 * A name that is unknown, a missing day and a range that ends before it starts count as "All".
 * @example readJournalPeriod(new URLSearchParams('period=week')) // => { period: 'week' }
 */
export function readJournalPeriod(searchParams: Pick<URLSearchParams, 'get'>): {
  period: CompletedPeriod
  from?: string
  to?: string
} {
  return match(searchParams.get('period'))
    .with('week', 'month', 'year', 'last-30-days', (period) => ({ period }))
    .with('custom', () => {
      const [from, to] = ['from', 'to'].map(
        (name) =>
          DayDetailInputSchema.safeParse({ date: searchParams.get(name) }).data
            ?.date,
      )
      return from && to && from <= to
        ? { period: 'custom' as const, from, to }
        : { period: 'all' as const }
    })
    .otherwise(() => ({ period: 'all' }))
}

/**
 * Reads a journal link before the Dashboard requests or displays its results.
 * An invalid search stays editable, and a category can resolve while its catalog loads.
 * @example
 * readJournalLink(new URLSearchParams('search=planning'), [])
 */
export function readJournalLink(
  searchParams: Pick<URLSearchParams, 'get'>,
  categories: readonly CompletedFilterCategory[] | undefined,
) {
  const rawSearch = searchParams.get('search') ?? ''
  const parsedSearch = CompletedJournalSearchSchema.safeParse(rawSearch)
  const search = parsedSearch.success ? parsedSearch.data : rawSearch
  const taskFilter = searchParams.get('filter')
  const unsupportedFilter = !isCompletedJournalFilterSupported(taskFilter)
  const requestedCategory = searchParams.get('category')
  const requestedCategoryId = Number(requestedCategory)
  const isValidCategoryId =
    requestedCategoryId > 0 &&
    requestedCategoryId <= MAX_CATEGORY_ID &&
    Number.isInteger(requestedCategoryId) &&
    String(requestedCategoryId) === requestedCategory
  // Honor valid links before the catalog loads, then resolve against confirmed categories.
  const availableCategories = categories?.filter(({ id }) => id > 0) ?? []
  const categoryId = isValidCategoryId ? requestedCategoryId : null
  const unavailableCategory =
    requestedCategory !== null &&
    (categoryId === null ||
      (categories !== undefined &&
        !availableCategories.some(({ id }) => id === categoryId)))
  const canLoadJournal =
    parsedSearch.success && !unsupportedFilter && !unavailableCategory
  return {
    search,
    invalidSearch: !parsedSearch.success,
    taskFilter,
    unsupportedFilter,
    unavailableCategory,
    canLoadJournal,
    availableCategories,
    categoryId,
  }
}

/**
 * Writes the journal's filters into the address, as a new step for Back.
 * The names of other parts of the Dashboard, such as an open day, stay.
 * @param changes - Only the filters to change.
 * @param step - `replaceState` leaves no step behind, for an address that nobody should come back to.
 * @example updateJournalUrl({ search: 'milk' }) // => '/home?search=milk'
 */
export function updateJournalUrl(
  changes: JournalLinkChanges,
  step: 'pushState' | 'replaceState' = 'pushState',
): void {
  const url = new URL(window.location.href)
  // Apply only the given filters so other Dashboard state stays in the URL.
  for (const [filter, value] of Object.entries(changes)) {
    if (value) {
      url.searchParams.set(filter, value)
    } else {
      url.searchParams.delete(filter)
    }
  }
  if (url.href !== window.location.href) {
    window.history[step](null, '', url)
  }
}

/**
 * Goes from a category that is gone to the one that has its lines now, when the journal shows the first.
 *
 * {@link CategoryDeletion} calls it, because the address would go on asking for the category that is gone.
 * @returns The address that the page has now, for {@link returnToCategory}, or null when nothing was to do.
 * @example leaveCategory(7, 1) // => 'https://corelive.app/home?category=1'
 */
export function leaveCategory(fromId: number, toId: number): string | null {
  const shownId = new URLSearchParams(window.location.search).get('category')
  if (shownId !== String(fromId)) return null
  updateJournalUrl({ category: String(toId) }, 'replaceState')
  return window.location.href
}

/**
 * Goes back to a category that came back, unless the person has chosen something else since.
 * @param shownAt - What {@link leaveCategory} answered.
 * @example returnToCategory(7, 'https://corelive.app/home?category=1')
 */
export function returnToCategory(id: number, shownAt: string | null): void {
  if (window.location.href === shownAt)
    updateJournalUrl({ category: String(id) }, 'replaceState')
}
