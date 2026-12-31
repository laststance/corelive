import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * One thing to do on the Settings page: what it is on the left, its button on the right.
 *
 * {@link AccountSettings}, {@link LineExport}, {@link DeleteAccount} and {@link KeyboardSettings} share it, so
 * every control stands at the same edge. On a narrow screen the button moves below the text.
 * @param title - A heading, or the label of the control.
 * @param description - What happens, in one or two sentences.
 * @param status - News about it, below both.
 * @param children - The button or the switch.
 * @example <SettingsRow title="Sign out" description="Your Mac stays connected."><Button>Sign out</Button></SettingsRow>
 */
export function SettingsRow({
  title,
  description,
  status,
  className,
  children,
}: {
  title: ReactNode
  description: ReactNode
  status?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('border-t py-4 first:border-t-0 first:pt-0', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-56 space-y-1 max-sm:basis-full">
          {title}
          <div className="type-small max-w-prose text-pretty text-muted-foreground">
            {description}
          </div>
        </div>
        {children}
      </div>
      {status}
    </div>
  )
}
