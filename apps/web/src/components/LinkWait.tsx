'use client'

import { Loader2 } from 'lucide-react'
import { useLinkStatus } from 'next/link'

/**
 * Turns in the left edge of a button whose page is on its way, so that a press never looks dead.
 *
 * It stands inside the `Link` of a button that is `relative`. A page that is there at once shows nothing, and the
 * words stay where they are. Without a connection it turns until the page opens or the press is given up; what it
 * waits for is said by {@link OfflineNotice}. {@link WrongAddress} and `WrongHelpAddress` use it.
 * @example <Button asChild className="relative"><Link href="/help"><LinkWait />Help</Link></Button>
 */
export function LinkWait() {
  const { pending } = useLinkStatus()
  return pending ? (
    // A picture right below the button would change its padding.
    <span aria-hidden="true" data-link-wait className="absolute left-0.5">
      <Loader2 className="size-3 motion-safe:animate-spin" />
    </span>
  ) : null
}
