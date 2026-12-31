'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { cn } from '@/lib/utils'

import { TEXT_LINK_CLASS } from '../../_components/textLink'
import { isAlmost, LETTERS_FOR_A_GUESS, wordsOf } from '../_content/findHelp'

import { HelpSearch } from './HelpSearch'
import { openHelpSearch } from './openHelpSearch'

/** Writes `%20` as the space that it is. An address that no browser can read stays as it is. */
function readAddress(address: string): string {
  try {
    return decodeURIComponent(address)
  } catch {
    return address
  }
}

/**
 * Helps a person on with an address of the help that is not there: the page whose address looks most
 * like it, or a search for its words.
 *
 * `WrongAddress` shows it below its message, after the scripts run, because only the browser knows
 * the address.
 * @param pages - All pages of the help with their addresses.
 * @example <WrongHelpAddress pages={[{ href: '/help/undo', title: 'How do I bring a finished line back?' }]} />
 */
export function WrongHelpAddress({
  pages,
}: {
  pages: readonly { href: string; title: string }[]
}) {
  const wrong = wordsOf(
    readAddress(usePathname() ?? '')
      .replace(/^\/help(\/reference)?\b/, '')
      .replace(/[/-]/g, ' '),
  )
  const [closest] = pages
    .map((page) => {
      const right = page.href.split('/').at(-1)!.split('-')
      const known = right.filter((word) =>
        wrong.some(
          (typed) =>
            // "nothing" is no longer form of "not".
            (word.length > 3 && typed.startsWith(word)) ||
            word.startsWith(typed) ||
            (typed.length >= LETTERS_FOR_A_GUESS && isAlmost(word, typed)),
        ),
      )
      return {
        ...page,
        share: known.length / Math.max(right.length, wrong.length),
      }
    })
    // One word of three is no reason to think of a page. One of two is, as in `/help/reference/setings`.
    .filter(({ share }) => share >= 0.5)
    .sort((left, right) => right.share - left.share)
  return (
    <div className="space-y-3 pt-3 text-foreground">
      {closest && (
        <p>
          Did you look for{' '}
          <Link href={closest.href} className={TEXT_LINK_CLASS}>
            {closest.title}
          </Link>
        </p>
      )}
      {!closest && wrong.length > 0 && (
        <p>
          <button
            type="button"
            className={cn(
              TEXT_LINK_CLASS,
              'pointer-coarse:py-3 cursor-pointer',
            )}
            onClick={() => openHelpSearch(wrong.join(' '))}
          >
            Search for “{wrong.join(' ')}”
          </button>
        </p>
      )}
      <HelpSearch />
    </div>
  )
}
