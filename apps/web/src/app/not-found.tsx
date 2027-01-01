import type { Metadata } from 'next'

import { WrongAddress } from '@/components/WrongAddress'

import { WrongHelpAddress } from './(site)/help/_components/WrongHelpAddress'
import { ARTICLES, REFERENCE_SUMMARIES } from './(site)/help/_content'

export const metadata: Metadata = {
  title: { absolute: 'There is no page at this address | CoreLive' },
}

/** All pages of the help, for an address that looks like one of them. */
const HELP_PAGES = [
  ...ARTICLES.map(({ slug, question }) => ({
    href: `/help/${slug}`,
    title: question,
  })),
  ...REFERENCE_SUMMARIES.map(({ slug, linkName }) => ({
    href: `/help/reference/${slug}`,
    title: linkName,
  })),
]

/**
 * Answers an address that no page has, such as an old bookmark or a typing mistake.
 * Next.js renders it for every unknown address, for people who are signed in and for those who are not.
 * An address of the help also gets the search of the help.
 * @example
 * // https://www.corelive.app/skil-tree
 */
export default function NotFound() {
  return (
    <WrongAddress
      help={<WrongHelpAddress pages={HELP_PAGES} />}
      pages={HELP_PAGES}
    />
  )
}
