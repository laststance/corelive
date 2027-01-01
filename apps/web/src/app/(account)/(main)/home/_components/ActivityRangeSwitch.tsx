import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

import { setActivityRange, type ActivityRange } from './activityRange'

const RANGES = [
  { range: 'year', label: 'Year' },
  { range: 30, label: '30 days' },
  { range: 7, label: '7 days' },
] as const satisfies readonly { range: ActivityRange; label: string }[]

/**
 * Switches Activity between the year and the last days.
 *
 * {@link ContributionGraph} and {@link RecentActivityCard} both have it below their heading, in the same place,
 * so it stays below the pointer.
 * @param range - What is shown now.
 * @example <ActivityRangeSwitch range="year" />
 */
export function ActivityRangeSwitch({ range }: { range: ActivityRange }) {
  return (
    <ToggleGroup
      type="single"
      value={String(range)}
      aria-label="Days to show"
      onValueChange={(nextValue) => {
        // Radix emits an empty value when the active item is pressed; keep one selected.
        const next = RANGES.find((option) => String(option.range) === nextValue)
        if (!next) return
        setActivityRange(next.range)
        // The other view has a switch of its own, so the pressed one is gone.
        requestAnimationFrame(() => {
          if (document.activeElement === document.body)
            document
              .querySelector<HTMLElement>('[data-range][data-state="on"]')
              ?.focus()
        })
      }}
    >
      {RANGES.map((option) => (
        <ToggleGroupItem
          key={option.range}
          value={String(option.range)}
          data-range
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
