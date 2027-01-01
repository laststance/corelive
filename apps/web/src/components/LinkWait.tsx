'use client'

import { Loader2 } from 'lucide-react'
import { useLinkStatus } from 'next/link'

/** What a button needs for {@link LinkWait}: room at its left that stands there already. */
export const LINK_WAIT_ROOM = 'relative px-6'

/**
 * Turns in the left edge of a button whose page is on its way, so that a press never looks dead.
 *
 * It stands inside the `Link` of a button with {@link LINK_WAIT_ROOM}. A page that is there at once shows nothing, and the
 * words stay where they are. Without a connection it turns until the page opens or the press is given up; what it
 * waits for is said by {@link OfflineNotice}. {@link WrongAddress} and `WrongHelpAddress` use it.
 * @example <Button asChild className={LINK_WAIT_ROOM}><Link href="/help"><LinkWait />Help</Link></Button>
 */
export function LinkWait() {
  const { pending } = useLinkStatus()
  return pending ? (
    // A picture right below the button would change its padding.
    <span aria-hidden="true" data-link-wait className="absolute left-1">
      <Loader2 className="size-4 motion-safe:animate-spin" />
    </span>
  ) : null
}
