import type { Metadata } from 'next'

import { cn } from '@/lib/utils'

import { DownloadButton } from './_components/DownloadButton'
import { SITE_WIDTH_CLASS } from './_components/siteWidth'
import { OneDay } from './_landing/OneDay'
import { QUESTIONS } from './_landing/questions'
import { TryNote } from './_landing/TryNote'
import { describeDownload } from './download/formatRelease'
import { getReleaseForPage } from './download/latestMacRelease'
import { CORELIVE_SENTENCE } from './sentence'

export const metadata: Metadata = {
  // The root layout would add the name of the Dashboard to a plain title.
  title: { absolute: 'CoreLive, the done notepad for Mac' },
  alternates: { canonical: '/' },
}

/** The questions in the form that search engines read. */
const FAQ_DATA = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: QUESTIONS.map(({ question, answer }) => ({
    '@type': 'Question',
    name: question,
    acceptedAnswer: { '@type': 'Answer', text: answer },
  })),
}

/** Start page: a note that a visitor can finish a line in, and what comes of it. */
export default async function StartPage() {
  const details = describeDownload(await getReleaseForPage())
  return (
    <div className={cn(SITE_WIDTH_CLASS, 'pb-24 md:pb-32')}>
      <div className="grid gap-8 pb-10 pt-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-end lg:pt-14">
        <div>
          <h1 className="type-hero text-balance">What you finish stays.</h1>
          <p className="type-lead mt-4 max-w-[50ch] text-pretty text-muted-foreground">
            {CORELIVE_SENTENCE} It is free, and you need no account.
          </p>
        </div>
        <DownloadButton details={details} />
      </div>
      <TryNote />

      <section aria-labelledby="left-out" className="py-24 md:py-32">
        <h2 id="left-out" className="type-h1 max-w-[24ch] text-balance">
          No due dates, no priorities, no boards, no streaks.
        </h2>
        <p className="type-lead mt-4 max-w-[50ch] text-pretty text-muted-foreground">
          They tell you what is missing. CoreLive shows what you did, and an
          empty day is a rest day.
        </p>
      </section>

      <OneDay />

      <section aria-labelledby="questions" className="pt-24 md:pt-32">
        <h2 id="questions" className="type-h1 text-balance">
          Questions
        </h2>
        <dl className="mt-10 border-b">
          {QUESTIONS.map(({ question, answer }) => (
            <div
              key={question}
              className="grid gap-2 border-t py-6 lg:grid-cols-2 lg:gap-8"
            >
              <dt className="type-h3 text-balance">{question}</dt>
              <dd className="type-body max-w-[60ch] text-pretty leading-6 text-muted-foreground">
                {answer}
              </dd>
            </div>
          ))}
        </dl>
        {/* The data comes from a constant of this repository and holds no text of a visitor. */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_DATA) }}
        />
      </section>

      <section aria-labelledby="first-line" className="pt-24 md:pt-32">
        <h2 id="first-line" className="type-hero text-balance">
          Write your first line.
        </h2>
        <div className="mt-8">
          <DownloadButton details={details} />
        </div>
      </section>
    </div>
  )
}
