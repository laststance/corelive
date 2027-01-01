import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import type { ExpCategory } from '../lib/gatherExp'

/**
 * Draws the categories as circles: one block for each top category, with its subcategories on a branch.
 *
 * {@link ExpView} renders it. The blocks fill the width they get, one beside the other on a wide screen and one
 * below the other on a phone, so every category is in view and none stands beside the page.
 * @param categories - The top categories.
 * @param renderCategory - Draws one; the page knows what is open.
 * @example <CategoryGroups categories={gatherExp(list)} renderCategory={(exp) => <CategoryCircle exp={exp} />} />
 */
export function CategoryGroups({
  categories,
  renderCategory,
}: {
  categories: readonly ExpCategory[]
  renderCategory: (exp: ExpCategory, isTop: boolean) => ReactNode
}) {
  return (
    <ul
      aria-label="Categories"
      // The rows have 8px around them for the pointer, and the circles stand below the heading.
      className="-mx-2 grid [grid-template-columns:repeat(auto-fill,minmax(min(100%,20rem),1fr))] items-start gap-x-6 gap-y-8"
    >
      {categories.map((exp) => (
        // The rows inside it change with its width, and not with the one of the window.
        <li key={exp.category.id} className="@container min-w-0">
          <div className="relative">
            {renderCategory(exp, true)}
            {exp.subcategories.length > 0 ? (
              // A long name makes the row higher; the line then still starts at the circle.
              <span
                aria-hidden="true"
                className="absolute top-[2.375rem] bottom-0 left-6 border-l border-muted-foreground pointer-coarse:top-10"
              />
            ) : null}
          </div>
          {exp.subcategories.length > 0 ? (
            // The middle of the circle above: 8px of padding and half of its 32px.
            <ul className="ml-6">
              {exp.subcategories.map((subcategory, index) => (
                <li key={subcategory.category.id} className="relative pl-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute top-0 left-0 border-l border-muted-foreground',
                      // The last line ends where its branch turns off.
                      index === exp.subcategories.length - 1
                        ? 'h-5 pointer-coarse:h-[1.375rem]'
                        : 'h-full',
                    )}
                  />
                  <span
                    aria-hidden="true"
                    className="absolute top-5 left-0 w-4 border-t border-muted-foreground pointer-coarse:top-[1.375rem]"
                  />
                  {renderCategory(subcategory, false)}
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
