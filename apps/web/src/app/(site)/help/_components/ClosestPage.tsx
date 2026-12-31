'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { useMounted } from '@/hooks/use-mounted'

import { TEXT_LINK_CLASS } from '../../_components/textLink'
import { isAlmost, LETTERS_FOR_A_GUESS, wordsOf } from '../_content/findHelp'

/**
 * Offers the page of the help whose address looks most like the one that is not there.
 *
 * The 404 page shows it. Without scripts, or when no address is close, it shows nothing.
 * @param pages - All pages of the help with their addresses.
 * @example <ClosestPage pages={[{ href: '/help/undo', title: 'How do I bring a finished line back?' }]} />
 */
export function ClosestPage({
  pages,
}: {
  pages: readonly { href: string; title: string }[]
}) {
  // The server makes this page once for every wrong address, so only the browser knows which one it is.
  const isScripted = useMounted()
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
  if (!isScripted || !closest) return null
  return (
    <p className="mt-4 text-pretty">
      Did you look for{' '}
      <Link href={closest.href} className={TEXT_LINK_CLASS}>
        {closest.title}
      </Link>
    </p>
  )
}
