'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { TEXT_LINK_CLASS } from '../../_components/textLink'
import { isAlmost, LETTERS_FOR_A_GUESS, wordsOf } from '../_content/findHelp'

import { HelpSearch } from './HelpSearch'

/**
 * Helps a person on with an address of the help that is not there: the page whose address looks most
 * like it, the search, and the way to all questions.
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
    (usePathname() ?? '')
      .replace(/^\/help(\/reference)?\b/, '')
      .replace(/[/-]/g, ' '),
  )
  const [closest] = pages
    .map((page) => {
      const right = page.href.split('/').at(-1)!.split('-')
      const known = right.filter((word) =>
        wrong.some(
          (typed) =>
            typed.startsWith(word) ||
            word.startsWith(typed) ||
            (typed.length >= LETTERS_FOR_A_GUESS && isAlmost(word, typed)),
        ),
      )
      return {
        ...page,
        share: known.length / Math.max(right.length, wrong.length),
      }
    })
    // One word of three is no reason to think of a page.
    .filter(({ share }) => share > 0.5)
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
      <HelpSearch />
      <p>
        Or go to{' '}
        <Link href="/help" className={TEXT_LINK_CLASS}>
          all questions of the help
        </Link>
        .
      </p>
    </div>
  )
}
