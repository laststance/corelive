import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

import { getColorDotClass } from '@/lib/category-colors'
import { cn } from '@/lib/utils'

/** Displays one category total consistently in weekly and Sunday summaries.
 * @param props - Category label, color, and total from the summary aggregation.
 * @returns A list item with a category dot and completion count.
 * @example <CategoryTotalChip category={category} />
 */
export function CategoryTotalChip({
  category,
  children,
  periodTotal,
  expanded = false,
  controls,
  onToggle,
}: {
  children?: ReactNode
  category: { name: string; color: string; count: number }
  periodTotal?: number
  expanded?: boolean
  controls?: string
  onToggle?: () => void
}) {
  const content = (
    <>
      <span
        aria-hidden
        className={cn(
          'inline-block size-2 shrink-0 rounded-full',
          getColorDotClass(category.color),
        )}
      />
      <span className="wrap-anywhere min-w-0 text-foreground">
        {category.name}
      </span>
      <span
        className={cn(
          'font-mono tabular-nums text-muted-foreground',
          periodTotal && 'ml-auto',
        )}
      >
        {category.count}
      </span>
      {onToggle ? (
        <ChevronDown
          aria-hidden
          className={cn('size-3.5 shrink-0', expanded && 'rotate-180')}
        />
      ) : null}
    </>
  )
  const chipClass = periodTotal
    ? 'pointer-coarse:min-h-11 flex min-h-8 w-full items-center gap-2 rounded-md text-left text-sm'
    : 'pointer-coarse:min-h-11 inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full border px-3 text-xs'
  return (
    <li className="min-w-0 max-w-full">
      {onToggle ? (
        <button
          type="button"
          className={cn(
            chipClass,
            'cursor-pointer hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
          aria-expanded={expanded}
          aria-controls={controls}
          aria-label={`${category.name}: ${category.count} finished line${category.count === 1 ? '' : 's'}, ${expanded ? 'hide' : 'show'} breakdown`}
          onClick={onToggle}
        >
          {content}
        </button>
      ) : (
        <span className={chipClass}>{content}</span>
      )}
      {periodTotal ? (
        // Neutral, so that only the days have warm color.
        <div
          aria-hidden="true"
          className="mb-1 h-1 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-muted-foreground"
            style={{ width: `${(category.count / periodTotal) * 100}%` }}
          />
        </div>
      ) : null}
      {children}
    </li>
  )
}
