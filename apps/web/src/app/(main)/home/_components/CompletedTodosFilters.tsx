'use client'

import { format, startOfDay } from 'date-fns'
import { Check, ChevronDown, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { DateRange } from 'react-day-picker'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { useLocalDayKey } from '@/hooks/useLocalDayKey'
import { getColorDotClass } from '@/lib/category-colors'
import { createCategoryHierarchy } from '@/lib/categoryHierarchy'
import { DECIMAL_RADIX } from '@/lib/constants/completed'
import { LOCAL_DAY_QUERY_ANCHOR_TIME } from '@/lib/constants/date'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { cn } from '@/lib/utils'
import type { CompletedPeriod } from '@/lib/utils/resolveCompletedJournalDateRange'
import type { CategoryWithCount } from '@/server/schemas/category'

import { CompletedDateRangePicker } from './CompletedDateRangePicker'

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
}

const ALL_CATEGORIES_VALUE = 'all'
const POPOVER_COLLISION_PADDING_PX = 8
const MORE_PERIOD_OPTIONS = ['year', 'last-30-days', 'custom'] as const
const EMPTY_CUSTOM_DATE_RANGE = { from: undefined } satisfies DateRange

const PERIOD_LABELS: Record<CompletedPeriod, string> = {
  all: 'All',
  week: 'This week',
  month: 'This month',
  year: 'This year',
  'last-30-days': 'Last 30 days',
  custom: 'Custom range',
}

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
  const morePeriodLabel = getMorePeriodLabel(
    period,
    customDateRange,
    isMorePeriodSelected,
  )

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ToggleGroup
        type="single"
        value={period}
        orientation="horizontal"
        aria-label="Filter wins by completion period"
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
        <ToggleGroupItem value="all" aria-label="Show all completed wins">
          All
        </ToggleGroupItem>
        <ToggleGroupItem
          value="week"
          aria-label="Show wins completed this week"
        >
          This week
        </ToggleGroupItem>
        <ToggleGroupItem
          value="month"
          aria-label="Show wins completed this month"
        >
          This month
        </ToggleGroupItem>
      </ToggleGroup>

      <Popover
        open={isMoreOpen}
        onOpenChange={(nextIsOpen) => {
          setIsMoreOpen(nextIsOpen)
          // Every open starts at the period menu; choosing Custom enters its focused editor.
          setDraftCustomDateRange(null)
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant={isMorePeriodSelected ? 'secondary' : 'outline'}
            className="pointer-coarse:min-h-11 gap-1.5"
            aria-label={`Choose another completion period, current: ${morePeriodLabel}`}
          >
            <span
              className={cn(period === 'custom' && 'font-mono tabular-nums')}
            >
              {morePeriodLabel}
            </span>
            <ChevronDown className="size-3.5" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        {/* Clamp to Radix's collision-aware space so the calendar scrolls instead of clipping. */}
        <PopoverContent
          align="start"
          collisionPadding={POPOVER_COLLISION_PADDING_PX}
          className={cn(
            'max-h-[var(--radix-popover-content-available-height)] overflow-y-auto p-2',
            isCustomPickerVisible ? 'w-auto' : 'w-60',
          )}
        >
          <div className={cn(isCustomPickerVisible && 'hidden')}>
            <p className="px-2 pb-1 pt-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              More periods
            </p>
            {MORE_PERIOD_OPTIONS.map((periodOption) => (
              <Button
                key={periodOption}
                type="button"
                variant="ghost"
                size="sm"
                className="pointer-coarse:min-h-11 w-full justify-between px-2 font-normal"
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

          <CompletedDateRangePicker
            visible={isCustomPickerVisible}
            dateRange={draftCustomDateRange}
            fallbackMonth={customDateRange?.from ?? today}
            today={today}
            onDateRangeChange={setDraftCustomDateRange}
            onCancel={() => setIsMoreOpen(false)}
            onApply={(range) => {
              onCustomDateRangeChange(range)
              onPeriodChange('custom')
              setDraftCustomDateRange(null)
              setIsMoreOpen(false)
            }}
          />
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
          className="pointer-coarse:min-h-11 min-w-40 max-w-full"
          aria-label="Filter wins by category"
        >
          <SelectValue>
            {categoryId !== null && selectedCategory === undefined
              ? 'Selected category'
              : undefined}
          </SelectValue>
        </SelectTrigger>
        <SelectContent align="start">
          <SelectItem
            value={ALL_CATEGORIES_VALUE}
            className="pointer-coarse:min-h-11"
          >
            All categories
          </SelectItem>
          {hierarchy.ordered.map((category) => (
            <SelectItem
              key={category.id}
              value={String(category.id)}
              className={cn(
                'pointer-coarse:min-h-11',
                (category.parentId ?? null) !== null && 'pl-6',
              )}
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
          className="pointer-coarse:min-h-11 gap-1.5 text-muted-foreground"
          onClick={onClear}
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          Clear
        </Button>
      ) : null}
    </div>
  )
}

/** Formats the active extended period for {@link CompletedTodosFilters}.
 * @param period - Current period selection.
 * @param range - Applied custom range.
 * @param isMoreSelected - Whether the active period belongs in More.
 * @returns The date interval, named period, or More label.
 * @example getMorePeriodLabel('year', undefined, true)
 */
function getMorePeriodLabel(
  period: CompletedPeriod,
  range: DateRange | undefined,
  isMoreSelected: boolean,
): string {
  if (
    period === 'custom' &&
    range?.from !== undefined &&
    range.to !== undefined
  )
    return `${formatCalendarDay(format(range.from, 'yyyy-MM-dd'), 'short')} – ${formatCalendarDay(format(range.to, 'yyyy-MM-dd'), 'short')}`
  return isMoreSelected ? PERIOD_LABELS[period] : 'More'
}
