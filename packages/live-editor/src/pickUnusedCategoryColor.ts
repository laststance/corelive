import {
  CATEGORY_COLORS,
  type Category,
  type CategoryColor,
} from '@corelive/desktop-contract/category'

/**
 * Suggests a color for a new main category, so two categories do not start out looking the same.
 * The forms of the Dashboard and of the Mac app call it until somebody picks a color.
 * @param categories - Current categories, subcategories included.
 * @returns The color that the fewest categories use; the first of them when several are as rare.
 * @example pickUnusedCategoryColor([{ color: 'blue' }]) // => 'green'
 */
export function pickUnusedCategoryColor(
  categories: readonly Pick<Category, 'color'>[],
): CategoryColor {
  const countUses = (color: CategoryColor): number =>
    categories.filter((category) => category.color === color).length
  return CATEGORY_COLORS.reduce((rarest, color) =>
    countUses(color) < countUses(rarest) ? color : rarest,
  )
}
