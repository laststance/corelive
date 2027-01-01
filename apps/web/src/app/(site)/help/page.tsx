import type { Metadata } from 'next'
import Link from 'next/link'

import { cn } from '@/lib/utils'

import { ClosingDownload } from '../_components/ClosingDownload'
import { SITE_WIDTH_CLASS } from '../_components/siteWidth'
import { TEXT_LINK_CLASS } from '../_components/textLink'
import { getReleaseForPage } from '../download/latestMacRelease'
import { CORELIVE_SENTENCE } from '../sentence'

import { HelpPicture } from './_components/HelpPicture'
import { HelpSearch } from './_components/HelpSearch'
import { InlineText } from './_components/InlineText'
import { ReportMissing } from './_components/ReportMissing'
import { StepNumber } from './_components/Steps'
import { LOOK_IT_UP, nameOfPage, REFERENCE_SUMMARIES, TOPICS } from './_content'
import { anchorFor } from './_content/anchors'

export const metadata: Metadata = {
  title: 'Help',
  description: `${CORELIVE_SENTENCE} Answers for the first line, and every setting, menu item and key.`,
  alternates: { canonical: '/help' },
}

/** What a new person does, in the words of the article about the first line. The picture has the same numbers. */
const FIRST_STEPS = [
  'Open CoreLive. If you do not have it yet, [download it](/download).',
  'Write one thing, for example: Water the plants.',
  'Press [[⌘ Enter]], or click **Finish the line**. CoreLive puts a check mark in front, and the line stays.',
]

/** What a person needs before the rest: the way back from the first mistakes, and where the writing is. */
const READ_FIRST = [
  'undo',
  'window-is-gone',
  'where-is-my-writing',
  'copy-of-my-writing',
  'account',
]

/** The parts of this page, each with how much is in it: what a person sees of the help first. */
const BLOCKS = [
  ...TOPICS.map(({ title, articles }) => ({
    title,
    count: `${articles.length} questions`,
  })),
  { title: LOOK_IT_UP, count: `${REFERENCE_SUMMARIES.length} lists` },
]

/**
 * Thirty links with a strong line below them would be a wall, so the line is as quiet as a border. With the
 * keyboard, a link stays below the search and the title of its part, which stay at the top.
 */
const QUESTION_LINK_CLASS =
  'inline-block py-1 underline decoration-border underline-offset-4 outline-none rounded-sm text-pretty hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-3 max-lg:scroll-mt-20 max-sm:scroll-mt-28'

/** A title that a link on this page led to gets the quiet fill of the rows in the reference. */
const MARKED_TITLE_CLASS =
  'scroll-mt-20 outline-none lg:scroll-mt-8 target:-mx-3 target:rounded-md target:bg-muted target:px-3 target:py-1'

const TOPIC_TITLE_CLASS = cn('type-h3', MARKED_TITLE_CLASS)

/** Start of the help: the search, the first line, all questions, and the lists of names. */
export default async function HelpPage() {
  const release = await getReleaseForPage()
  return (
    <div className={cn(SITE_WIDTH_CLASS, 'pt-10 pb-16 md:pt-14')}>
      <h1 className="type-hero">Help</h1>
      <p className="mt-4 max-w-[50ch] type-lead text-pretty text-muted-foreground sm:text-xl">
        {CORELIVE_SENTENCE}
      </p>
      {/* It stays in view on a phone, as on every other page of the help. */}
      <div className="mt-8 max-w-3xl bg-background max-lg:sticky max-lg:top-0 max-lg:z-20 max-lg:-mx-4 max-lg:max-w-none max-lg:px-4 max-lg:py-2">
        {/* While it stays in view it is 48px high, because the titles below it stop right under it. */}
        <HelpSearch className="h-12 text-base lg:h-16 lg:px-5 lg:text-lg lg:[&_svg:not([class*='size-'])]:size-5" />
      </div>

      <nav aria-label="Topics" className="mt-6 lg:mt-8">
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          {BLOCKS.map(({ title, count }) => (
            <li key={title}>
              <a
                href={`#${anchorFor(title)}`}
                className="group/block flex h-full flex-col justify-between gap-1 rounded-xl border bg-card p-4 shadow-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-lg:scroll-mt-20 sm:p-5"
              >
                <span className="type-h3 leading-snug text-balance max-sm:text-base">
                  {title}
                </span>{' '}
                <span className="type-small text-muted-foreground group-hover/block:text-foreground">
                  {count}
                </span>
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <section
        aria-labelledby="your-first-line"
        className="mt-14 grid gap-x-12 gap-y-8 border-t pt-10 md:grid-cols-2"
      >
        <div>
          <h2 id="your-first-line" className="type-h2">
            Your first line
          </h2>
          <p className="mt-2 max-w-[45ch] text-pretty text-muted-foreground">
            A done notepad is a place to write freely. A line that you finish
            stays there, and it is kept with its day.
          </p>
          <ol className="mt-6 max-w-[45ch] space-y-5">
            {FIRST_STEPS.map((step, index) => (
              <li key={step} className="grid grid-cols-[2.25rem_minmax(0,1fr)]">
                <StepNumber>{index + 1}</StepNumber>
                <p className="type-lead leading-7 text-pretty">
                  <InlineText text={step} />
                </p>
              </li>
            ))}
          </ol>
          <p className="mt-6 max-w-[45ch] pl-9 text-pretty text-muted-foreground">
            It runs on a Mac with Apple silicon, and you need no account.{' '}
            <Link href="/help/first-line" className={TEXT_LINK_CLASS}>
              More about the first line
            </Link>
          </p>
        </div>
        <HelpPicture name="first-line" isInFirstView />
      </section>

      <section
        id="questions"
        aria-labelledby="questions-title"
        className="mt-14 scroll-mt-6 border-t pt-10"
      >
        <h2 id="questions-title" className="type-h2">
          Questions
        </h2>
        <h3 id="read-first" className="mt-6 type-h3">
          Read these first
        </h3>
        <ul
          aria-labelledby="read-first"
          className="mt-2 grid gap-x-12 type-lead sm:grid-cols-2 lg:grid-cols-3"
        >
          {READ_FIRST.map((slug) => (
            <li key={slug}>
              <Link href={`/help/${slug}`} className={QUESTION_LINK_CLASS}>
                {nameOfPage(slug)}
              </Link>
            </li>
          ))}
        </ul>
        <div className="mt-10 gap-x-12 border-t pt-8 sm:columns-2 lg:columns-3">
          {TOPICS.map(({ title, articles }) => (
            <div key={title} className="mb-10 break-inside-avoid">
              <h3
                id={anchorFor(title)}
                tabIndex={-1}
                // On a phone, the list is long, and the title says which part a person sees.
                className={cn(
                  TOPIC_TITLE_CLASS,
                  'max-sm:sticky max-sm:top-16 max-sm:z-10 max-sm:bg-background max-sm:py-2',
                )}
              >
                {title}
              </h3>
              <ul className="mt-2 type-body">
                {articles.map(({ slug, question }) => (
                  <li key={slug}>
                    <Link
                      href={`/help/${slug}`}
                      className={QUESTION_LINK_CLASS}
                    >
                      {question}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="reference" className="mt-6 border-t pt-10">
        <h2
          id="reference"
          tabIndex={-1}
          className={cn('type-h2', MARKED_TITLE_CLASS)}
        >
          {LOOK_IT_UP}
        </h2>
        <p className="mt-2 max-w-[60ch] text-pretty text-muted-foreground">
          Every setting, menu item, button and key, with what it does.
        </p>
        <ul className="mt-6 grid gap-x-12 sm:grid-cols-2 lg:grid-cols-3">
          {REFERENCE_SUMMARIES.map(({ slug, title, count }) => (
            <li key={slug} className="border-t">
              <Link
                href={`/help/reference/${slug}`}
                className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 rounded-sm py-3 underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="font-medium">{title}</span>
                <span className="type-small text-muted-foreground">
                  {count}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-10">
        <ReportMissing />
      </div>
      <ClosingDownload release={release} isQuiet />
    </div>
  )
}
