'use client'

import * as ToggleGroupPrimitive from '@radix-ui/react-toggle-group'
import * as React from 'react'

import { cn } from '../cn'

/**
 * Segmented control: a muted tray holding one raised, selected option.
 * Every "pick one of a few" control uses it (journal period, activity period, theme mode),
 * so the selected state looks the same on each screen.
 * @param props - Radix ToggleGroup props; `className` sizes the tray.
 * @example
 * <ToggleGroup type="single" value={period} onValueChange={setPeriod} aria-label="Period">
 *   <ToggleGroupItem value="week">This week</ToggleGroupItem>
 * </ToggleGroup>
 */
const ToggleGroup = React.forwardRef<
  React.ElementRef<typeof ToggleGroupPrimitive.Root>,
  React.ComponentProps<typeof ToggleGroupPrimitive.Root>
>(function ToggleGroup({ className, ...props }, ref) {
  return (
    <ToggleGroupPrimitive.Root
      ref={ref}
      data-slot="toggle-group"
      className={cn(
        // Matches the 36px default control height; touch screens get 44px inside the tray.
        'flex min-h-9 w-fit items-stretch rounded-lg bg-muted p-[3px] pointer-coarse:min-h-[3.125rem]',
        className,
      )}
      {...props}
    />
  )
})

/**
 * One option of a {@link ToggleGroup}. It sizes to its label; pass `flex-1` to share a full-width tray.
 * @example <ToggleGroupItem value="all">All</ToggleGroupItem>
 */
const ToggleGroupItem = React.forwardRef<
  React.ElementRef<typeof ToggleGroupPrimitive.Item>,
  React.ComponentProps<typeof ToggleGroupPrimitive.Item>
>(function ToggleGroupItem({ className, ...props }, ref) {
  return (
    <ToggleGroupPrimitive.Item
      ref={ref}
      data-slot="toggle-group-item"
      className={cn(
        // On touch screens the hit area fills the tray's 3px padding, so each option is 44px tall.
        "relative inline-flex items-center justify-center gap-2 rounded-md border border-transparent px-3 text-sm font-medium whitespace-nowrap text-foreground/70 transition-[color,box-shadow] outline-none hover:text-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[state=on]:border-border data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs dark:data-[state=on]:bg-foreground/15 pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  )
})

export { ToggleGroup, ToggleGroupItem }
