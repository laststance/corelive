import { ArrowLeft } from 'lucide-react'
import type { DateRange } from 'react-day-picker'

import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'

const EMPTY_CUSTOM_DATE_RANGE = { from: undefined } satisfies DateRange

/** Edits a complete date interval inside {@link CompletedTodosFilters} without applying partial selections.
 * @param props - Draft range, calendar bounds, and parent navigation/apply handlers.
 * @returns The controlled calendar editor and its Back, Cancel, and Apply actions.
 * @example <CompletedDateRangePicker {...props} />
 */
export function CompletedDateRangePicker({
  visible,
  dateRange,
  fallbackMonth,
  today,
  startMonth,
  onDateRangeChange,
  onCancel,
  onApply,
}: {
  visible: boolean
  dateRange: DateRange | null
  fallbackMonth: Date
  today: Date
  /** The month of the oldest finished line, as far as it is known. */
  startMonth?: Date
  onDateRangeChange: (range: DateRange | null) => void
  onCancel: () => void
  onApply: (range: DateRange) => void
}) {
  const isCustomRangeComplete =
    dateRange?.from !== undefined && dateRange.to !== undefined
  return (
    // The calendar sets the width; the instructions wrap inside it instead of stretching the popover.
    <div hidden={!visible} className="w-min">
      <div className="flex items-start gap-1 px-1 pb-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="pointer-coarse:size-11 size-8"
          data-period-focus
          title="Back to period choices"
          aria-label="Back to period choices"
          onClick={() => onDateRangeChange(null)}
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
        </Button>
        <div className="pt-1">
          <p className="text-sm font-medium text-foreground">
            Choose a date range
          </p>
          <p className="text-xs text-muted-foreground">
            Pick a start and end date. Both days are included.
          </p>
        </div>
      </div>
      <Calendar
        mode="range"
        // The same first day as "This week" and the heatmap.
        weekStartsOn={1}
        selected={dateRange ?? undefined}
        defaultMonth={dateRange?.from ?? fallbackMonth}
        disabled={{ after: today }}
        // An old month is two choices away and not one press for each month between.
        captionLayout="dropdown"
        startMonth={startMonth}
        endMonth={today}
        excludeDisabled
        resetOnSelect
        onSelect={(nextDateRange) =>
          onDateRangeChange(nextDateRange ?? EMPTY_CUSTOM_DATE_RANGE)
        }
      />
      {/* Stays in view when a small screen makes the calendar scroll. */}
      <div className="sticky bottom-0 flex justify-end gap-2 border-t bg-popover px-2 py-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!isCustomRangeComplete}
          onClick={() => {
            if (dateRange?.from === undefined || dateRange.to === undefined) {
              return
            }

            onApply(dateRange)
          }}
        >
          Apply range
        </Button>
      </div>
    </div>
  )
}
