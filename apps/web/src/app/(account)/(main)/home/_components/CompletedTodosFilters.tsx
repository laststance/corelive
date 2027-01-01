'use client'

import { startOfDay, subYears } from 'date-fns'
import { Check, ChevronDown, RotateCcw } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import type { DateRange } from 'react-day-picker'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useIsMobile } from '@/hooks/use-mobile'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import { getColorDotClass } from '@/lib/category-colors'
import { createCategoryHierarchy } from '@/lib/categoryHierarchy'
import { DECIMAL_RADIX } from '@/lib/constants/completed'
import { LOCAL_DAY_QUERY_ANCHOR_TIME } from '@/lib/constants/date'
import { cn } from '@/lib/utils'
import type { CompletedPeriod } from '@/lib/utils/resolveCompletedJournalDateRange'
import type { CategoryWithCount } from '@/server/schemas/category'

import { CompletedDateRangePicker } from './CompletedDateRangePicker'
import { describePeriod, PERIOD_LABELS } from './describePeriod'

export type CompletedFilterCategory = Pick<
  CategoryWithCount,
  'id' | 'name' | 'color'
> &
  Partial<Pick<CategoryWithCount, 'parentId' | 'createdAt'>>

interface CompletedTodosFiltersProps {
  categories: readonly CompletedFilterCategory[]
  period: CompletedPeriod
  categoryId: number | null
  includeSubcategories?: boolean
  hasSearch?: boolean
  onIncludeSubcategoriesChange?: (include: boolean) => void
  customDateRange?: DateRange
  onPeriodChange: (period: CompletedPeriod) => void
  onCategoryChange: (categoryId: number | null) => void
  onCustomDateRangeChange: (dateRange: DateRange) => void
  onClear: () => void
  /** Day of the oldest line; the calendar begins there. */
  firstDay?: string | null
}

const ALL_CATEGORIES_VALUE = 'all'
/** How far back the calendar goes while the day of the oldest line is not known. */
const YEARS_TO_CHOOSE = 20
const POPOVER_COLLISION_PADDING_PX = 8
const PERIOD_OPTIONS = [
  'all',
  'week',
  'month',
  'last-30-days',
  'year',
  'custom',
] as const satisfies readonly CompletedPeriod[]
const EMPTY_CUSTOM_DATE_RANGE = { from: undefined } satisfies DateRange

/**
 * The two choices that narrow the journal, a period and a category, and the way back to everything.
 * {@link CompletedTodos} puts them beside the search.
 * @param props - Controlled filter values, available categories, and change callbacks owned by CompletedTodos.
 * @example
 * <CompletedTodosFilters categories={categories} period="all" categoryId={null} onPeriodChange={setPeriod} onCategoryChange={setCategoryId} onCustomDateRangeChange={setRange} onClear={clearFilters} />
 */
export function CompletedTodosFilters({
  categories,
  period,
  categoryId,
  includeSubcategories = true,
  hasSearch = false,
  onIncludeSubcategoriesChange,
  customDateRange,
  onPeriodChange,
  onCategoryChange,
  onCustomDateRangeChange,
  onClear,
  firstDay = null,
}: CompletedTodosFiltersProps) {
  const [isMoreOpen, setIsMoreOpen] = useState(false)
  const [draftCustomDateRange, setDraftCustomDateRange] =
    useState<DateRange | null>(null)
  const localDayKey = useLocalDayKey()
  // Keep Calendar boundaries deterministic during hydration and roll them forward at local midnight.
  const today = useMemo(
    () => startOfDay(new Date(`${localDayKey}${LOCAL_DAY_QUERY_ANCHOR_TIME}`)),
    [localDayKey],
  )
  const hierarchy = createCategoryHierarchy(categories)
  const selectedCategory = hierarchy.byId.get(categoryId ?? -1)
  const hasSelectedChildren =
    selectedCategory !== undefined &&
    (selectedCategory.parentId ?? null) === null &&
    categories.some((category) => category.parentId === categoryId)
  const isFiltered = period !== 'all' || categoryId !== null || hasSearch
  const isCustomPickerVisible = draftCustomDateRange !== null
  const popoverRef = useRef<HTMLDivElement>(null)
  const moreButtonRef = useRef<HTMLButtonElement>(null)
  // The pressed button is hidden now, so the other view takes the focus.
  useUpdateEffect(() => {
    popoverRef.current
      ?.querySelector<HTMLElement>(
        isCustomPickerVisible
          ? '[data-period-focus]'
          : '[data-period="custom"]',
      )
      ?.focus()
  }, [isCustomPickerVisible])
  const periodLabel = describePeriod(period, customDateRange)
  const isMobile = useIsMobile()

  const closeRange = (): void => {
    setDraftCustomDateRange(null)
    setIsMoreOpen(false)
  }
  const rangePicker = (
    <CompletedDateRangePicker
      visible={isCustomPickerVisible}
      dateRange={draftCustomDateRange}
      fallbackMonth={customDateRange?.from ?? today}
      today={today}
      startMonth={
        firstDay
          ? new Date(`${firstDay}${LOCAL_DAY_QUERY_ANCHOR_TIME}`)
          : subYears(today, YEARS_TO_CHOOSE)
      }
      onDateRangeChange={setDraftCustomDateRange}
      onCancel={closeRange}
      onApply={(range) => {
        onCustomDateRangeChange(range)
        closeRange()
      }}
    />
  )

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Below a button in the middle of a phone there is no room for a whole month. */}
      <Dialog
        open={isMobile && isCustomPickerVisible}
        onOpenChange={(isOpen) => {
          if (!isOpen) closeRange()
        }}
      >
        <DialogContent
          aria-describedby={undefined}
          className="max-h-[calc(100dvh-1rem)] w-auto max-w-[calc(100vw-1rem)] overflow-y-auto p-3 pt-10"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            moreButtonRef.current?.focus()
          }}
        >
          <DialogTitle className="sr-only">Choose a date range</DialogTitle>
          {rangePicker}
        </DialogContent>
      </Dialog>
      <Popover
        open={isMoreOpen && !(isMobile && isCustomPickerVisible)}
        onOpenChange={(nextIsOpen) => {
          setIsMoreOpen(nextIsOpen)
          // Every open starts at the period menu; choosing Custom enters its focused editor.
          setDraftCustomDateRange(null)
        }}
      >
        <PopoverTrigger asChild>
          <Button
            ref={moreButtonRef}
            type="button"
            variant="outline"
            // The same look as the choice of a category beside it.
            className="min-w-32 justify-between gap-2 border-input font-normal"
            aria-label={`Filter finished lines by period: ${periodLabel}`}
          >
            <span className="tabular-nums">{periodLabel}</span>
            <ChevronDown className="size-4 opacity-50" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        {/* Clamp to Radix's collision-aware space so the calendar scrolls instead of clipping. */}
        <PopoverContent
          ref={popoverRef}
          align="start"
          collisionPadding={POPOVER_COLLISION_PADDING_PX}
          className={cn(
            'max-h-[var(--radix-popover-content-available-height)] scroll-p-1 overflow-y-auto p-2',
            isCustomPickerVisible ? 'w-auto' : 'w-60',
          )}
        >
          <div className={cn(isCustomPickerVisible && 'hidden')}>
            {PERIOD_OPTIONS.map((periodOption) => (
              <Button
                key={periodOption}
                type="button"
                variant="ghost"
                size="sm"
                data-period={periodOption}
                className="w-full justify-between px-2 font-normal"
                aria-pressed={period === periodOption}
                onClick={() => {
                  if (periodOption === 'custom') {
                    setDraftCustomDateRange(
                      customDateRange ?? EMPTY_CUSTOM_DATE_RANGE,
                    )
                    return
                  }

                  onPeriodChange(periodOption)
                  setDraftCustomDateRange(null)
                  setIsMoreOpen(false)
                }}
              >
                {PERIOD_LABELS[periodOption]}
                {period === periodOption ? (
                  <Check className="size-4 text-primary" aria-hidden="true" />
                ) : null}
              </Button>
            ))}
          </div>

          {isMobile ? null : rangePicker}
        </PopoverContent>
      </Popover>

      <Select
        value={categoryId === null ? ALL_CATEGORIES_VALUE : String(categoryId)}
        onValueChange={(nextCategory) => {
          if (nextCategory === ALL_CATEGORIES_VALUE) {
            onCategoryChange(null)
            return
          }

          const nextCategoryId = Number.parseInt(nextCategory, DECIMAL_RADIX)
          // Accept only IDs from the authenticated user's current category list.
          if (categories.some((category) => category.id === nextCategoryId)) {
            onCategoryChange(nextCategoryId)
          }
        }}
      >
        <SelectTrigger
          className="min-w-40 max-w-full"
          aria-label="Filter finished lines by category"
        >
          <SelectValue>
            {categoryId !== null && selectedCategory === undefined
              ? 'Selected category'
              : undefined}
          </SelectValue>
        </SelectTrigger>
        <SelectContent align="start">
          <SelectItem value={ALL_CATEGORIES_VALUE}>All categories</SelectItem>
          {hierarchy.ordered.map((category) => (
            <SelectItem
              key={category.id}
              value={String(category.id)}
              className={cn((category.parentId ?? null) !== null && 'pl-6')}
            >
              <span
                aria-hidden="true"
                className={`size-2 rounded-full ${getColorDotClass(category.color)}`}
              />
              {hierarchy.paths.get(category.id) ?? category.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {hasSelectedChildren ? (
        <label className="pointer-coarse:min-h-11 flex min-h-9 cursor-pointer items-center gap-2 text-sm">
          <Checkbox
            checked={includeSubcategories}
            onCheckedChange={(checked) =>
              onIncludeSubcategoriesChange?.(checked === true)
            }
            aria-label="Include subcategories"
          />
          Include subcategories
        </label>
      ) : null}

      {isFiltered ? (
        <Button
          type="button"
          variant="ghost"
          className="gap-1.5 text-muted-foreground"
          onClick={onClear}
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          Clear filters
        </Button>
      ) : null}
    </div>
  )
}
