import type { Metadata } from 'next'
import Link from 'next/link'

import { cn } from '@/lib/utils'

import { SITE_WIDTH_CLASS } from './(site)/_components/siteWidth'
import { TEXT_LINK_CLASS } from './(site)/_components/textLink'
import { ClosestPage } from './(site)/help/_components/ClosestPage'
import { HelpSearch } from './(site)/help/_components/HelpSearch'
import {
  ARTICLES,
  LOOK_IT_UP,
  REFERENCE_SUMMARIES,
  TOPICS,
} from './(site)/help/_content'
import { anchorFor } from './(site)/help/_content/anchors'
import SiteLayout from './(site)/layout'

export const metadata: Metadata = {
  title: { absolute: 'This page is not there | CoreLive' },
}

/**
 * What a visitor sees at an address without a page, for example an old link.
 *
 * It is made once with the website and holds all of its text, so it also works without scripts. A
 * `notFound()` inside a page would send an empty document that a script has to fill.
 */
export default function NotFound() {
  return (
    <SiteLayout>
      <div className={cn(SITE_WIDTH_CLASS, 'py-12 md:py-16')}>
        <h1 className="type-h1 text-balance leading-tight tracking-tight">
          This page is not there
        </h1>
        <p className="type-lead mt-4 max-w-[60ch] text-pretty">
          The address may be old, or it has a typing mistake. Go to{' '}
          <Link href="/" className={TEXT_LINK_CLASS}>
            the start page
          </Link>
          , or look for an answer in{' '}
          <Link href="/help" className={TEXT_LINK_CLASS}>
            the help
          </Link>
          .
        </p>
        <ClosestPage
          pages={[
            ...ARTICLES.map(({ slug, question }) => ({
              href: `/help/${slug}`,
              title: question,
            })),
            ...REFERENCE_SUMMARIES.map(({ slug, title }) => ({
              href: `/help/reference/${slug}`,
              title: `${title}?`,
            })),
          ]}
        />
        <div className="mt-8 max-w-xl">
          <HelpSearch className="h-12 text-base" />
        </div>
        <h2 className="type-h3 mt-10">Topics of the help</h2>
        <ul className="type-body mt-3 grid max-w-3xl gap-x-12 sm:grid-cols-2">
          {[...TOPICS.map(({ title }) => title), LOOK_IT_UP].map((title) => (
            <li key={title} className="border-t">
              <Link
                href={`/help#${anchorFor(title)}`}
                className="block rounded-sm py-3 font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {title}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </SiteLayout>
  )
}
