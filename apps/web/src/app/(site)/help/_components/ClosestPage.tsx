'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { TEXT_LINK_CLASS } from '../../_components/textLink'
import { findHelp } from '../_content/findHelp'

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
  const words = (usePathname() ?? '').split('/').filter(Boolean).join(' ')
  const { groups } = findHelp(
    pages.map(({ href, title }) => ({
      href,
      title,
      detail: '',
      group: '',
      words: href.replace(/^\/help\//, '').replace(/[/-]/g, ' '),
    })),
    words.replace(/^help\b/, '').replaceAll('-', ' '),
  )
  const closest = groups[0]?.entries[0]
  if (!closest) return null
  return (
    <p className="mt-4 text-pretty">
      Did you look for{' '}
      <Link href={closest.href} className={TEXT_LINK_CLASS}>
        {closest.title}
      </Link>
    </p>
  )
}
