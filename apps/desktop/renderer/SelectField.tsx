import { cn } from '@corelive/live-editor/cn'
import { ChevronDown } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'

/**
 * The list field of macOS in the shape of the other fields of CoreLive.
 *
 * The category form, the dialogs of Details and Daily lines use it. It stays a native list, so it
 * opens outside a small window and knows all keys of the Mac.
 * @param start - A mark before the chosen text, such as the color of a category.
 * @example <SelectField id="parent" value={parentId} onChange={choose}>{options}</SelectField>
 */
export function SelectField({
  className,
  start,
  ...props
}: ComponentProps<'select'> & { start?: ReactNode }) {
  return (
    <div className="relative">
      {start && (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
          {start}
        </span>
      )}
      <select
        {...props}
        className={cn(
          'border-control-border pointer-coarse:h-11 h-9 w-full min-w-0 appearance-none truncate rounded-md border bg-background pl-3 pr-8 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
          start && 'pl-7',
          className,
        )}
      />
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  )
}
