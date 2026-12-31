import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import { SITE_WIDTH_CLASS } from '../../_components/siteWidth'
import { HelpNavigation } from '../_components/HelpNavigation'
import { HelpSearch } from '../_components/HelpSearch'
import { LOOK_IT_UP, REFERENCE_SUMMARIES, TOPICS } from '../_content'

const HELP_TEXT_ID = 'help-text'

const NAVIGATION = [
  ...TOPICS.map(({ title, articles }) => ({
    title,
    links: articles.map(({ slug, label }) => ({
      href: `/help/${slug}`,
      label,
    })),
  })),
  {
    title: LOOK_IT_UP,
    links: REFERENCE_SUMMARIES.map(({ slug, title }) => ({
      href: `/help/reference/${slug}`,
      label: title,
    })),
  },
]

/** Frame of every help page except the start page: the search and the list of pages beside the text. */
export default function HelpPagesLayout({ children }: { children: ReactNode }) {
  return (
    <div
      className={cn(
        SITE_WIDTH_CLASS,
        // `--bar` is the height of what stays at the top, for everything that has to stay below it.
        '[--bar:3.75rem] lg:grid lg:grid-cols-[224px_minmax(0,1fr)] lg:gap-12 lg:[--bar:0rem]',
      )}
    >
      {/* Many links stand before the text, so the first Tab offers a way past them. */}
      <a
        href={`#${HELP_TEXT_ID}`}
        className="focus:not-sr-only! focus:fixed! focus:px-4! focus:py-2! sr-only z-50 rounded-md bg-primary text-sm font-medium text-primary-foreground focus:left-4 focus:top-4"
      >
        Skip to the text
      </a>
      <div className="sticky top-0 z-20 bg-background max-lg:-mx-4 max-lg:flex max-lg:gap-2 max-lg:border-b max-lg:px-4 max-lg:py-2 lg:flex lg:max-h-dvh lg:flex-col lg:self-start lg:pt-12">
        <HelpSearch className="shrink-0 max-lg:min-w-0 max-lg:flex-1" />
        <HelpNavigation groups={NAVIGATION} />
      </div>
      <div
        id={HELP_TEXT_ID}
        tabIndex={-1}
        className="min-w-0 pb-16 pt-8 outline-none lg:py-12"
      >
        {children}
      </div>
    </div>
  )
}
