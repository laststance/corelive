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
        'lg:grid lg:grid-cols-[224px_minmax(0,1fr)] lg:gap-12',
      )}
    >
      {/* Many links stand before the text, so the first Tab offers a way past them. */}
      <a
        href={`#${HELP_TEXT_ID}`}
        className="focus:not-sr-only! focus:fixed! focus:px-4! focus:py-2! sr-only z-50 rounded-md bg-primary text-sm font-medium text-primary-foreground focus:left-4 focus:top-4"
      >
        Skip to the text
      </a>
      <div className="pt-4 lg:sticky lg:top-0 lg:flex lg:max-h-dvh lg:flex-col lg:self-start lg:pt-12">
        <HelpSearch className="shrink-0" />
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
