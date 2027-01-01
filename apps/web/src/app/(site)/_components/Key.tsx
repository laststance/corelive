import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * One key of a Mac keyboard, with its sign and the word that is printed on it.
 * @example <Key sign="⌥">option</Key>
 */
export function Key({
  sign,
  children,
  className,
}: {
  sign?: string
  children: ReactNode
  className?: string
}) {
  return (
    <kbd
      className={cn(
        'inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-md border px-1.5 align-middle font-sans text-[13px] leading-none whitespace-nowrap text-foreground',
        className,
      )}
    >
      {sign && (
        <span aria-hidden="true" className="text-[15px]">
          {sign}
        </span>
      )}
      {children}
    </kbd>
  )
}
