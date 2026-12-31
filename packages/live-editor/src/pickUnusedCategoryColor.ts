import {
  CATEGORY_COLORS,
  type Category,
  type CategoryColor,
} from '@corelive/desktop-contract/category'

/**
 * Suggests a color for a new main category, so two categories do not start out looking the same.
 * The forms of the Dashboard and of the Mac app call it until somebody picks a color.
 * @param categories - Current categories, subcategories included.
 * @returns The first color no category uses, or blue when all are taken.
 * @example pickUnusedCategoryColor([{ color: 'blue' }]) // => 'green'
 */
export function pickUnusedCategoryColor(
  categories: readonly Pick<Category, 'color'>[],
): CategoryColor {
  const usedColors = new Set(categories.map(({ color }) => color))
  return CATEGORY_COLORS.find((color) => !usedColors.has(color)) ?? 'blue'
}
