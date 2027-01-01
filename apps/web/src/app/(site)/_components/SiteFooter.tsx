import Link from 'next/link'

import { cn } from '@/lib/utils'

import { ALL_RELEASES_URL, REPOSITORY_URL } from '../download/releasesUrl'

import { SITE_WIDTH_CLASS } from './siteWidth'

const LINK_CLASS =
  'inline-flex min-h-6 items-center rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11'

/** Links that a visitor looks for at the end of a public page. */
export function SiteFooter() {
  return (
    <footer className="border-t">
      <div
        className={cn(
          SITE_WIDTH_CLASS,
          'flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-8 type-small text-muted-foreground',
        )}
      >
        <p>
          CoreLive is made by{' '}
          <a href="https://github.com/laststance" className={LINK_CLASS}>
            Laststance.io
          </a>
          .
        </p>
        <ul className="flex flex-wrap gap-x-6 gap-y-2">
          <li>
            <Link href="/download" className={LINK_CLASS}>
              Download
            </Link>
          </li>
          <li>
            <Link href="/help" className={LINK_CLASS}>
              Help
            </Link>
          </li>
          <li>
            <Link href="/#questions" className={LINK_CLASS}>
              Questions
            </Link>
          </li>
          <li>
            <Link href="/privacy" className={LINK_CLASS}>
              Privacy
            </Link>
          </li>
          <li>
            <a href={ALL_RELEASES_URL} className={LINK_CLASS}>
              All versions
            </a>
          </li>
          <li>
            <a href={REPOSITORY_URL} className={LINK_CLASS}>
              Source code
            </a>
          </li>
          <li>
            <Link href="/help/report-a-problem" className={LINK_CLASS}>
              Report a problem
            </Link>
          </li>
        </ul>
      </div>
    </footer>
  )
}
