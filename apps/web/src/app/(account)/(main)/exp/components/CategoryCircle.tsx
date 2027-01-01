import { ChevronRight } from 'lucide-react'

import { cn } from '@/lib/utils'

import { describeExp } from '../lib/describeExp'
import { getExpColor } from '../lib/expColor'
import type { ExpCategory } from '../lib/gatherExp'

import { CategoryLines } from './CategoryLines'

/**
 * One category of EXP+: a circle that gets warmer with its lines, its name, what today added, and the total.
 *
 * The whole row opens its finished lines. {@link ExpView} renders it into {@link CategoryGroups}.
 * @param isTop - Whether it stands at the top of its block, which makes it larger.
 * @param isOpen - Whether its lines are showing.
 * @param onEdit - Opens the form of this category.
 * @example <CategoryCircle exp={work} isTop isOpen={false} onOpenChange={setOpen} onEdit={edit} />
 */
export function CategoryCircle({
  exp,
  isTop,
  isOpen,
  onOpenChange,
  onEdit,
}: {
  exp: ExpCategory
  isTop: boolean
  isOpen: boolean
  onOpenChange: (isOpen: boolean) => void
  onEdit: () => void
}) {
  const { category, path, total, today } = exp
  const rowClass = cn(
    'flex min-h-10 w-full items-start gap-3 rounded-md px-2 text-left pointer-coarse:min-h-11',
    // The circle stays in the first line of a long name, where the branch meets it.
    isTop ? 'py-1 pointer-coarse:py-1.5' : 'py-2.5 pointer-coarse:py-3',
  )
  const circleAndName = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          'shrink-0 rounded-full border-2 border-foreground/60 contrast-more:border-foreground',
          isTop ? 'size-8' : 'mx-1 size-5',
          // The heatmap marks today in the same way.
          today > 0 && 'outline-2 outline-offset-1 outline-foreground',
        )}
        style={{ backgroundColor: getExpColor(total) }}
      />
      <span
        className={cn(
          'min-w-0 flex-1 wrap-anywhere',
          isTop ? 'mt-1 text-base font-medium' : 'text-sm',
        )}
      >
        {category.name}
      </span>
    </>
  )
  // Without the number of the server there are no lines to ask for, and nothing to change.
  if (category.id < 0)
    return (
      <div className={rowClass}>
        {circleAndName}
        <span
          className={cn(
            'shrink-0 type-small text-muted-foreground',
            isTop && 'mt-1.5',
          )}
        >
          Creating…
        </span>
      </div>
    )
  return (
    <div data-exp-category={category.id}>
      <CategoryLines
        exp={exp}
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        onEdit={onEdit}
      >
        <button
          type="button"
          aria-label={`${path}, ${describeExp(total, today)}`}
          className={cn(
            rowClass,
            // The bar with the news and the header of the page cover no row that has the focus.
            'cursor-pointer scroll-my-24 outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent motion-safe:transition-colors',
          )}
        >
          {circleAndName}
          <span
            aria-hidden="true"
            className={cn(
              // Side by side where the name keeps its room, and else the total above what today added.
              'flex shrink-0 items-baseline gap-3 @max-[20rem]:flex-col-reverse @max-[20rem]:items-end @max-[20rem]:gap-0',
              isTop && 'mt-1.5',
            )}
          >
            {today > 0 ? (
              <span className="text-sm leading-5 font-semibold tabular-nums">
                +{today.toLocaleString('en-US')} today
              </span>
            ) : null}
            <span
              className={cn(
                'font-mono text-sm leading-5 tabular-nums',
                total === 0 && 'text-muted-foreground',
              )}
            >
              {total.toLocaleString('en-US')}
            </span>
          </span>
          {/* Shows that the row opens. */}
          <ChevronRight
            aria-hidden="true"
            className={cn(
              'size-4 shrink-0 text-muted-foreground',
              isTop ? 'mt-2' : 'mt-0.5',
            )}
          />
        </button>
      </CategoryLines>
    </div>
  )
}
