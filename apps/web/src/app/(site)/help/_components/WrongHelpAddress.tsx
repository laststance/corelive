'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { LinkWait } from '@/components/LinkWait'
import { Button } from '@/components/ui/button'
import {
  LONG_BUTTON_CLASS,
  SearchForWords,
  WrongAddressExits,
} from '@/components/WrongAddress'

import { findClosest, readWords } from '../_content/findClosest'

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
          <Button asChild className={LONG_BUTTON_CLASS}>
            <Link href={closest.href}>
              <LinkWait />
              {closest.title}
            </Link>
          </Button>
          <WrongAddressExits isFirst={false} />
        </div>
      </div>
    )
  return (
    <div>
      No page of the help has this name.
      <div className="mt-4 flex flex-wrap gap-2 text-foreground">
        <SearchForWords words={wrong} />
        <Button
          asChild
          variant={wrong.length > 0 ? 'outline' : 'default'}
          className="relative"
        >
          <Link href="/help">
            <LinkWait />
            All questions
          </Link>
        </Button>
        <WrongAddressExits isFirst={false} />
      </div>
    </div>
  )
}
