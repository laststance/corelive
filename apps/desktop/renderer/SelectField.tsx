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
        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
          {start}
        </span>
      )}
      <select
        {...props}
        className={cn(
          'h-9 w-full min-w-0 appearance-none truncate rounded-md border border-control-border bg-background pr-8 pl-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:h-11',
          start && 'pl-7',
          className,
        )}
      />
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  )
}
