import type * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * Draws one key of the keyboard. Help and the buttons that have a key use it.
 * @example <Kbd>?</Kbd>
 */
function Kbd({ className, ...props }: React.ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-sm border bg-muted px-1 font-sans text-xs font-medium text-foreground',
        className,
      )}
      {...props}
    />
  )
}

export { Kbd }
