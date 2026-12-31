import type * as React from 'react'

import { MAC_DOWNLOAD_URL } from '@/lib/constants/macDownload'
import { cn } from '@/lib/utils'

/**
 * A link to the page with CoreLive for Mac. It opens beside the Dashboard, so nobody loses their place.
 *
 * Today, Activity, the journal, Settings and the account menu use it, so that it behaves the same everywhere.
 * @param variant - `text` stands in a sentence and says only "CoreLive for Mac"; `plain` takes the look around it.
 * @example <Button asChild><MacDownloadLink /></Button>
 */
export function MacDownloadLink({
  variant = 'plain',
  className,
  children,
  ...props
}: React.ComponentProps<'a'> & { variant?: 'plain' | 'text' }) {
  return (
    <a
      {...props}
      href={MAC_DOWNLOAD_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        variant === 'text' &&
          'rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      {children}
      {variant === 'text' ? (
        <>
          <span className="sr-only">Get </span>CoreLive for Mac
        </>
      ) : (
        'Get CoreLive for Mac'
      )}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}
