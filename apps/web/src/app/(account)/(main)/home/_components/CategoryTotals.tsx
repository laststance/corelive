import Link from 'next/link'
import { useId, useState } from 'react'

import { getColorDotClass } from '@/lib/category-colors'
import type { RootCategoryTotal } from '@/lib/rollupCategoryTotals'
import { cn } from '@/lib/utils'

import { CategoryTotalChip } from './CategoryTotalChip'
import { UNASSIGNED_CATEGORY_ID } from './recentActivity'

/**
 * Presents root totals with one collapsed child breakdown per retrospective region.
 *
 * Called by weekly, Sunday, annual and day summaries after period aggregation.
 * @param categories - Root totals with matching-period direct and child counts.
 * @param label - Accessible description of the summary's period.
 * @param getHref - Where the lines of a category are; without it the names are no links.
 * @example
 * <CategoryTotals categories={stats.topCategories} label="Top categories this week" />
 */
export function CategoryTotals({
  categories,
  label,
  periodTotal,
  getHref,
}: {
  categories: readonly RootCategoryTotal[]
  label: string
  periodTotal?: number
  getHref?: (categoryId: number) => string
}) {
  const [openCategoryId, setOpenCategoryId] = useState<number | null>(null)
  const regionId = useId()
  const opened = categories.find(
    (category) => category.id === openCategoryId && category.children?.length,
  )
  const renderBreakdown = (category: RootCategoryTotal) =>
    category.children?.length ? (
      <div
        key={category.id}
        id={`${regionId}-${category.id}`}
        hidden={opened?.id !== category.id}
        role="region"
        aria-label={`${category.name} breakdown`}
        className={cn(
          'border-l border-border pl-3 text-xs',
          periodTotal && 'mt-2',
        )}
      >
        <ul className="space-y-2">
          {(category.directCount ?? 0) > 0 ? (
            <li className="flex items-center justify-between gap-3">
              <span className="min-w-0 wrap-anywhere text-muted-foreground">
                Directly in {category.name}
              </span>
              <span className="font-mono tabular-nums">
                {category.directCount}
              </span>
            </li>
          ) : null}
          {category.children.map((child) => (
            <li
              key={child.id}
              className="flex items-center justify-between gap-3"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden
                  className={cn(
                    'size-2 shrink-0 rounded-full',
                    getColorDotClass(child.color),
                  )}
                />
                <CategoryName category={child} getHref={getHref} />
              </span>
              <span className="font-mono tabular-nums">{child.count}</span>
            </li>
          ))}
        </ul>
      </div>
    ) : null
  return (
    <div className="space-y-2">
      <ul
        aria-label={label}
        className={
          periodTotal
            ? 'grid grid-cols-1 gap-1.5'
            : 'flex flex-wrap items-start gap-1.5'
        }
      >
        {categories.map((category) => (
          <CategoryTotalChip
            key={category.id}
            category={category}
            periodTotal={periodTotal}
            hasArrowRoom={Boolean(
              getHref && categories.some(({ children }) => children?.length),
            )}
            name={
              getHref ? (
                <CategoryName category={category} getHref={getHref} />
              ) : undefined
            }
            expanded={opened?.id === category.id}
            controls={`${regionId}-${category.id}`}
            onToggle={
              category.children?.length
                ? (): void =>
                    setOpenCategoryId(
                      opened?.id === category.id ? null : category.id,
                    )
                : undefined
            }
          >
            {periodTotal ? renderBreakdown(category) : null}
          </CategoryTotalChip>
        ))}
      </ul>
      {!periodTotal && categories.map(renderBreakdown)}
    </div>
  )
}

/** The name of a category, as a link to its lines where there are some to show.
 * @example <CategoryName category={work} getHref={getHref} />
 */
function CategoryName({
  category: { id, name },
  getHref,
}: {
  category: { id: number; name: string }
  getHref?: (categoryId: number) => string
}) {
  // Lines without a category have no list of their own.
  if (!getHref || id === UNASSIGNED_CATEGORY_ID)
    return <span className="min-w-0 wrap-anywhere">{name}</span>
  return (
    <Link
      href={getHref(id)}
      title="Show these lines in the Journal"
      className="min-w-0 flex-1 rounded-sm wrap-anywhere underline decoration-muted-foreground/40 underline-offset-4 outline-none hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-w-11 pointer-coarse:py-3"
    >
      {name}
    </Link>
  )
}
