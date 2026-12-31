import { TriangleAlert } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { cn } from '@/lib/utils'

import { TEXT_LINK_CLASS } from '../../../_components/textLink'
import { BackToHelp } from '../../_components/BackToHelp'
import { HelpPicture, isWidePicture } from '../../_components/HelpPicture'
import { InlineText } from '../../_components/InlineText'
import { ReportMissing } from '../../_components/ReportMissing'
import { SignNames } from '../../_components/SignNames'
import { Steps } from '../../_components/Steps'
import { ARTICLES, nameOfPage, textsOf, TOPICS } from '../../_content'
import { plainText } from '../../_content/parseInline'
import type { Way } from '../../_content/types'

/** A line of its own, so it has room for a finger. */
const FURTHER_LINK_CLASS = cn(
  TEXT_LINK_CLASS,
  'pointer-coarse:py-2.5 inline-block py-1',
)

/** An address without an article gets the page of `not-found.tsx`, which needs no script. */
export const dynamicParams = false

interface ArticlePageProps {
  params: Promise<{ slug: string }>
}

/** Every article is made once, with the website. */
export function generateStaticParams(): { slug: string }[] {
  return ARTICLES.map(({ slug }) => ({ slug }))
}

export async function generateMetadata({
  params,
}: ArticlePageProps): Promise<Metadata> {
  const { slug } = await params
  const article = ARTICLES.find((candidate) => candidate.slug === slug)
  if (!article) return {}
  return {
    title: article.question,
    description: plainText(article.answer),
    alternates: { canonical: `/help/${slug}` },
  }
}

/** One question with its answer: first in one sentence, then in steps. */
export default async function ArticlePage({ params }: ArticlePageProps) {
  const { slug } = await params
  const topic = TOPICS.find(({ articles }) =>
    articles.some((candidate) => candidate.slug === slug),
  )
  const article = topic?.articles.find((candidate) => candidate.slug === slug)
  if (!topic || !article) notFound()
  const { question, answer, before, stepsTitle, steps, ways, notes, picture } =
    article

  return (
    <article>
      <BackToHelp topic={topic.title} />
      <h1 className="type-h1 mt-2 text-balance leading-tight tracking-tight">
        {question}
      </h1>
      <p className="type-lead mt-4 max-w-[60ch] text-pretty">
        <InlineText text={answer} />
      </p>
      <SignNames text={textsOf(article).join(' ')} />

      {/* The picture follows the steps on a phone, and stands beside all of the text on a wide screen. */}
      <div
        className={cn(
          'mt-10 grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10',
          picture &&
            !isWidePicture(picture) &&
            'xl:grid-cols-[minmax(0,1fr)_360px] xl:grid-rows-[auto_1fr]',
        )}
      >
        <div className="max-w-[68ch] space-y-10">
          {before && (
            <section
              aria-labelledby="before-you-start"
              className="flex gap-3 rounded-lg border p-4"
            >
              <TriangleAlert
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0"
              />
              <div>
                <h2 id="before-you-start" className="font-semibold">
                  Before you start
                </h2>
                <p className="mt-1 text-pretty leading-6">
                  <InlineText text={before} />
                </p>
              </div>
            </section>
          )}
          {steps && (
            <section aria-labelledby="steps">
              <h2
                id="steps"
                className={stepsTitle ? 'type-h2 mb-5' : 'sr-only'}
              >
                {stepsTitle ?? 'Steps'}
              </h2>
              <Steps steps={steps} />
            </section>
          )}
          {ways && <Ways ways={ways} />}
        </div>
        {picture && (
          <div
            className={cn(
              !isWidePicture(picture) &&
                'xl:col-start-2 xl:row-span-2 xl:row-start-1',
            )}
          >
            <HelpPicture name={picture} />
          </div>
        )}
        {notes && (
          <section aria-labelledby="good-to-know" className="max-w-[68ch]">
            <h2 id="good-to-know" className="type-h3">
              Good to know
            </h2>
            <ul className="mt-3 list-disc space-y-3 pl-5 marker:text-muted-foreground">
              {notes.map((note) => (
                <li key={note} className="type-body text-pretty leading-6">
                  <InlineText text={note} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <section aria-labelledby="also-useful" className="mt-12 border-t pt-6">
        <h2 id="also-useful" className="type-h3">
          Also useful
        </h2>
        <ul className="type-body mt-2 flex flex-wrap gap-x-8">
          {article.related.map((target) => (
            <li key={target}>
              {/* An address with a row in it is for the browser, which gives that row the focus. */}
              {target.includes('#') ? (
                <a href={`/help/${target}`} className={FURTHER_LINK_CLASS}>
                  {nameOfPage(target)}
                </a>
              ) : (
                <Link href={`/help/${target}`} className={FURTHER_LINK_CLASS}>
                  {nameOfPage(target)}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </section>
      {/* This article is the place that the line leads to. */}
      {slug !== 'report-a-problem' && <ReportMissing />}
    </article>
  )
}

/** Answers that do not follow each other. A person looks for the title that fits, so they have no numbers. */
function Ways({ ways }: { ways: readonly Way[] }) {
  return (
    <div className="divide-y border-y">
      {ways.map(({ title, text, steps }) => (
        <section key={title} className="space-y-3 py-5">
          <h2 className="font-semibold leading-6">
            <InlineText text={title} />
          </h2>
          {text && (
            <p className="text-pretty text-base leading-7">
              <InlineText text={text} />
            </p>
          )}
          {steps && <Steps steps={steps} />}
        </section>
      ))}
    </div>
  )
}
