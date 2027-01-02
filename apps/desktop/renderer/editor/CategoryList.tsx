import type { CategoryColor } from '@corelive/desktop-contract/category'
import {
  createCategoryHierarchy,
  searchCategoryHierarchy,
} from '@corelive/live-editor/categoryHierarchy'
import { cn } from '@corelive/live-editor/cn'
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from '@corelive/live-editor/ui/command'
import { Check } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { ColorDot } from './ColorDot'
import { focusOnMount } from './focusOnMount'

/** A category as the menus show it. */
export interface PickerCategory {
  id: string
  name: string
  parentId?: string | null
  color?: CategoryColor
  isDefault?: boolean
  notesOnly?: boolean
  createdAt?: Date | string
  removed?: boolean
}

/** Brings the current category into sight in a list that is longer than its menu.
 * @example <CommandItem ref={showCurrent} />
 */
const showCurrent = (item: HTMLElement | null): void =>
  item?.scrollIntoView({ block: 'nearest' })

/**
 * A search field with the categories below it, where the current one is checked and highlighted first.
 *
 * {@link SharedCategoryPicker} chooses the note with it, and `CategoryMenu` the category of a finished line.
 * Return without a search so changes nothing.
 * Both give it a new `key` each time their menu opens. A menu that opens again while it still fades out keeps what is
 * in it, so the field would have its old word and get no focus, and the letters would go into the note or nowhere.
 * @param currentLabel - What the check means, for a screen reader.
 * @param children - What can be done besides, with the searched text; it stays in sight while the list scrolls.
 * @example <CategoryList categories={categories} currentId={id} currentLabel="Current category" onChoose={choose} />
 */
export function CategoryList({
  categories,
  currentId,
  currentLabel,
  onChoose,
  notice,
  status,
  children,
}: {
  categories: readonly PickerCategory[]
  currentId: string | null
  currentLabel: string
  onChoose: (categoryId: string) => void
  /** Stands above the search field, such as what became of a deleted category. */
  notice?: ReactNode
  /** Stands in the place of the list while there is none. */
  status?: ReactNode
  children?: (query: string) => ReactNode
}) {
  const [query, setQuery] = useState('')
  const isSearching = query.trim() !== ''
  const { paths } = createCategoryHierarchy(categories)
  const matching = searchCategoryHierarchy(categories, query)
  return (
    <Command
      label="Search categories"
      shouldFilter={false}
      defaultValue={currentId === null ? '' : `category:${currentId}`}
      className="h-auto max-h-[min(24rem,var(--radix-popover-content-available-height))] min-h-0"
    >
      {notice && <div className="px-3 pt-3 text-xs">{notice}</div>}
      <CommandInput
        // Also after a form, whose button went away with it.
        ref={focusOnMount}
        placeholder="Search categories…"
        aria-label="Search categories"
        value={query}
        onValueChange={setQuery}
      />
      <CommandList
        className="flex max-h-none min-h-0 flex-1 flex-col overflow-hidden [&_[cmdk-list-sizer]]:flex [&_[cmdk-list-sizer]]:min-h-0 [&_[cmdk-list-sizer]]:flex-1 [&_[cmdk-list-sizer]]:flex-col" // Keep category actions visible while the category list scrolls.
      >
        <div className="min-h-0 flex-1 overflow-y-auto">
          {status}
          {!status && matching.length === 0 && (
            <p className="p-3 text-sm text-muted-foreground">
              {isSearching ? 'No matching categories.' : 'No categories yet.'}
            </p>
          )}
          {matching.map((category) => {
            const isCurrent = category.id === currentId
            return (
              <CommandItem
                key={category.id}
                ref={isCurrent && !isSearching ? showCurrent : undefined}
                value={`category:${category.id}`}
                aria-label={paths.get(category.id)}
                aria-description={isCurrent ? currentLabel : undefined}
                className={cn(
                  'min-h-9 break-words pointer-coarse:min-h-11',
                  !isSearching && category.parentId ? 'pl-6' : '',
                )}
                // The focus stays in the search field until the note takes it. When no field for text has it in between,
                // macOS loses the first letters of a Japanese word that follows (#481).
                onMouseDown={(event) => event.preventDefault()}
                onSelect={() => onChoose(category.id)}
              >
                <ColorDot color={category.color} />
                <span className="min-w-0 flex-1 whitespace-normal">
                  {isSearching ? paths.get(category.id) : category.name}
                  {category.removed && ' (deleted)'}
                </span>
                {isCurrent && (
                  <>
                    <Check className="size-4 shrink-0" />
                    <span className="sr-only">{currentLabel}</span>
                  </>
                )}
              </CommandItem>
            )
          })}
        </div>
        {children?.(query)}
      </CommandList>
    </Command>
  )
}
