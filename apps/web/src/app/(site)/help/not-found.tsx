import type { Metadata } from 'next'

import { cn } from '@/lib/utils'

import { SITE_WIDTH_CLASS } from '../_components/siteWidth'
import { TEXT_LINK_CLASS } from '../_components/textLink'

import { HelpSearch } from './_components/HelpSearch'

export const metadata: Metadata = { title: 'This page is not there' }

/** What a visitor sees at an address of the help that has no page, for example an old link. */
export default function HelpNotFound() {
  return (
    <div className={cn(SITE_WIDTH_CLASS, 'max-w-2xl py-16 md:py-24')}>
      <h1 className="type-h1 text-balance leading-tight tracking-tight">
        This page is not there
      </h1>
      <p className="type-lead mt-4 text-pretty text-muted-foreground">
        The address may be old. Search for a word, or go to{' '}
        <a href="/help" className={TEXT_LINK_CLASS}>
          the start of the help
        </a>
        .
      </p>
      <div className="mt-8">
        <HelpSearch className="h-12 text-base" />
      </div>
    </div>
  )
}
