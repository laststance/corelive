'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { WrongAddressExits } from '@/components/WrongAddress'

import { findClosest, readWords } from '../_content/findClosest'

import { openHelpSearch } from './openHelpSearch'

/**
 * Helps a person on with an address of the help that is not there: the page whose address looks most
 * like it, or a search for its words.
 *
 * `WrongAddress` shows it below the address, after the scripts run, because only the browser knows
 * the address.
 * @param pages - All pages of the help with their addresses.
 * @example <WrongHelpAddress pages={[{ href: '/help/undo', title: 'How do I bring a finished line back?' }]} />
 */
export function WrongHelpAddress({
  pages,
}: {
  pages: readonly { href: string; title: string }[]
}) {
  const wrong = readWords(usePathname() ?? '')
  const closest = findClosest(wrong, pages)
  if (closest)
    return (
      <div>
        Did you look for this?
        <div className="mt-4 flex flex-wrap gap-2 text-foreground">
          <Button
            asChild
            className="h-auto min-h-9 max-w-full shrink py-1.5 text-left whitespace-normal"
          >
            <Link href={closest.href}>{closest.title}</Link>
          </Button>
          <WrongAddressExits isFirst={false} />
        </div>
      </div>
    )
  return (
    <div>
      No page of the help has this name.
      <div className="mt-4 flex flex-wrap gap-2 text-foreground">
        {wrong.length > 0 ? (
          <Button
            type="button"
            className="h-auto min-h-9 max-w-full shrink py-1.5 text-left whitespace-normal"
            onClick={() => openHelpSearch(wrong.join(' '))}
          >
            Search for “{wrong.join(' ')}”
          </Button>
        ) : null}
        <Button asChild variant={wrong.length > 0 ? 'outline' : 'default'}>
          <Link href="/help">All questions</Link>
        </Button>
        <WrongAddressExits isFirst={false} />
      </div>
    </div>
  )
}
