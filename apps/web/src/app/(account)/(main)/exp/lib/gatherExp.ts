import { createCategoryHierarchy } from '@/lib/categoryHierarchy'
import type { CategoryWithCount } from '@/server/schemas/category'

/** A category with everything that counts in it. */
export interface ExpCategory {
  category: CategoryWithCount
  /** Its name with the one of the category above, such as "Work / Client site". */
  path: string
  /** All finished lines, with the ones of its subcategories. */
  total: number
  /** The ones from today, with the ones of its subcategories. */
  today: number
  subcategories: ExpCategory[]
}

/** How many of the lines from today stand directly in a category. */
type TodayInCategory = { id: number; count: number }

/**
 * Adds up what counts in each category, for the circles of EXP+.
 *
 * {@link useExpNumbers} calls it with the two answers of the server. A line counts in its category and in the one
 * above, like in the sidebar. The answers come one after the other, so today can have a line, or a category, that
 * the list does not have yet. Such a line counts after the next refresh, and today is never more than the total.
 * @param categories - The answer of `category.list`, whose numbers leave the subcategories out.
 * @param todayInCategories - The sums of `completed.dayDetail`, or nothing while they are not known.
 * @returns The top categories in the order of the sidebar, each with its subcategories.
 * @example gatherExp(categories, [{ id: 3, count: 2 }])[0] // => { path: 'Work', total: 362, today: 2, … }
 */
export function gatherExp(
  categories: readonly CategoryWithCount[],
  todayInCategories: readonly TodayInCategory[] = [],
): ExpCategory[] {
  const { ordered, byId, paths } = createCategoryHierarchy(categories)
  const todayById = new Map(
    todayInCategories.map(({ id, count }) => [id, count]),
  )
  const gather = (
    category: CategoryWithCount,
    subcategories: ExpCategory[],
  ): ExpCategory => ({
    category,
    path: paths.get(category.id) ?? category.name,
    total: subcategories.reduce(
      (sum, { total }) => sum + total,
      category.completionCount,
    ),
    today: subcategories.reduce(
      (sum, { today }) => sum + today,
      Math.min(todayById.get(category.id) ?? 0, category.completionCount),
    ),
    subcategories,
  })
  return ordered
    .filter(({ parentId }) => parentId === null || !byId.has(parentId))
    .map((category) =>
      gather(
        category,
        ordered
          .filter(({ parentId }) => parentId === category.id)
          .map((subcategory) => gather(subcategory, [])),
      ),
    )
}
