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
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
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
const MORE_PERIOD_OPTIONS = ['year', 'last-30-days', 'custom'] as const
const EMPTY_CUSTOM_DATE_RANGE = { from: undefined } satisfies DateRange

/**
 * Renders Pattern 1's visible period presets, secondary periods, independent category select, and contextual Clear action.
 * @param props - Controlled filter values, available categories, and change callbacks owned by CompletedTodos.
 * @returns The responsive Warm Preset Bar used above the permanent win journal.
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
  const isMorePeriodSelected = MORE_PERIOD_OPTIONS.some(
    (periodOption) => periodOption === period,
  )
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
  const morePeriodLabel = isMorePeriodSelected
    ? describePeriod(period, customDateRange)
    : 'Other period'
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
      <ToggleGroup
        type="single"
        value={period}
        orientation="horizontal"
        aria-label="Filter finished lines by period"
        className="max-w-full"
        onValueChange={(nextPeriod) => {
          // Radix emits an empty value when the active item is pressed; keep one preset selected.
          switch (nextPeriod) {
            case 'all':
            case 'week':
            case 'month':
              onPeriodChange(nextPeriod)
          }
        }}
      >
        <ToggleGroupItem value="all" aria-label="Show all finished lines">
          All
        </ToggleGroupItem>
        <ToggleGroupItem
          value="week"
          aria-label="Show finished lines from this week"
        >
          This week
        </ToggleGroupItem>
        <ToggleGroupItem
          value="month"
          aria-label="Show finished lines from this month"
        >
          This month
        </ToggleGroupItem>
      </ToggleGroup>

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
            variant={isMorePeriodSelected ? 'secondary' : 'outline'}
            className="gap-1.5"
            aria-label={`Choose another period, current: ${morePeriodLabel}`}
          >
            <span className="tabular-nums">{morePeriodLabel}</span>
            <ChevronDown className="size-3.5" aria-hidden="true" />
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
            <p className="px-2 py-1 text-xs font-medium text-muted-foreground">
              Other periods
            </p>
            {MORE_PERIOD_OPTIONS.map((periodOption) => (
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
        <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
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
          Clear
        </Button>
      ) : null}
    </div>
  )
}
