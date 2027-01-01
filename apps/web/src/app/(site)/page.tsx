import { withStage } from '@corelive/desktop-contract/release-stage'
import type { Metadata } from 'next'

import { cn } from '@/lib/utils'

import { AnswerGroups } from './_components/AnswerGroups'
import { ClosingDownload } from './_components/ClosingDownload'
import { DownloadButton } from './_components/DownloadButton'
import { SITE_WIDTH_CLASS } from './_components/siteWidth'
import { OneDay } from './_landing/OneDay'
import { QUESTION_GROUPS } from './_landing/questions'
import { TryNote } from './_landing/TryNote'
import { getReleaseForPage } from './download/latestMacRelease'
import { CORELIVE_SENTENCE } from './sentence'

export const metadata: Metadata = {
  // The root layout would add the name of the Dashboard to a plain title.
  title: { absolute: `${withStage('CoreLive')}, the done notepad for Mac` },
  alternates: { canonical: '/' },
}

/** The questions in the form that search engines read. */
const FAQ_DATA = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: QUESTION_GROUPS.flatMap(({ answers }) =>
    answers.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  ),
}

/** Start page: a note that a visitor can finish a line in, and what comes of it. */
export default async function StartPage() {
  const release = await getReleaseForPage()
  return (
    <div className={cn(SITE_WIDTH_CLASS, 'pb-12 md:pb-16')}>
      <div className="grid gap-8 pb-6 pt-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:pt-14">
        <div>
          <h1 className="type-hero text-balance">What you finish stays.</h1>
          <p className="type-lead mt-4 max-w-[50ch] text-pretty text-muted-foreground">
            {CORELIVE_SENTENCE} It is free.
          </p>
        </div>
        <DownloadButton release={release} />
      </div>
      <TryNote />

      <div className="grid gap-x-8 gap-y-14 py-20 md:py-28 lg:grid-cols-2">
        <section aria-labelledby="done-notepad">
          <h2
            id="done-notepad"
            className="type-h1 max-w-[20ch] scroll-mt-8 text-balance"
          >
            What is a done notepad?
          </h2>
          <p className="type-lead mt-4 max-w-[44ch] text-pretty text-muted-foreground">
            A place to write freely. ⌘ Enter finishes a line, and the finished
            line stays with its day. A to-do list shows what is left. A done
            notepad shows what you did.
          </p>
        </section>
        <section aria-labelledby="left-out">
          <h2 id="left-out" className="type-h1 max-w-[20ch] text-balance">
            No due dates, no priorities, no{'\u00A0'}boards, no streaks.
          </h2>
          <p className="type-lead mt-4 max-w-[44ch] text-pretty text-muted-foreground">
            They tell you what is missing. CoreLive shows what you did, and an
            empty day is a rest day.
          </p>
        </section>
      </div>

      <OneDay />

      <section aria-labelledby="questions" className="pt-20 md:pt-28">
        <h2 id="questions" className="type-h1 scroll-mt-8 text-balance">
          Questions
        </h2>
        <AnswerGroups groups={QUESTION_GROUPS} />
        {/* The data comes from a constant of this repository and holds no text of a visitor. */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_DATA) }}
        />
      </section>

      <ClosingDownload release={release} hasStepsLink />
    </div>
  )
}
