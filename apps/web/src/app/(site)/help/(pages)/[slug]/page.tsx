import { Check, CircleHelp, TriangleAlert } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { cn } from '@/lib/utils'

import { TEXT_LINK_CLASS } from '../../../_components/textLink'
import { BackToHelp } from '../../_components/BackToHelp'
import { HelpPicture, isWidePicture } from '../../_components/HelpPicture'
import { InlineText } from '../../_components/InlineText'
import { ReportMissing } from '../../_components/ReportMissing'
import { Steps, StepText } from '../../_components/Steps'
import { ARTICLES, nameOfPage, PROBLEM_TOPIC, TOPICS } from '../../_content'
import { anchorFor } from '../../_content/anchors'
import { plainText } from '../../_content/parseInline'
import type { Article, Way } from '../../_content/types'

/** A line of its own, so it has room for a finger. */
const FURTHER_LINK_CLASS = cn(
  TEXT_LINK_CLASS,
  'pointer-coarse:py-3 inline-block py-1',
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
  const { question, answer } = article
  // Problems do not follow each other, and nobody reads on from a solved one to the next.
  const next =
    topic.title === PROBLEM_TOPIC
      ? undefined
      : ARTICLES.slice(ARTICLES.indexOf(article) + 1).find(
          (candidate) =>
            !TOPICS.find(
              ({ title }) => title === PROBLEM_TOPIC,
            )?.articles.includes(candidate),
        )

  return (
    <article>
      <BackToHelp topic={topic.title} />
      <h1 className="type-h1 mt-2 text-balance leading-tight tracking-tight">
        {question}
      </h1>
      <p className="type-lead mt-4 max-w-[36rem] text-pretty">
        <InlineText text={answer} />
      </p>

      {article.before && <BeforeYouStart text={article.before} />}
      <ArticleBody article={article} />

      <section aria-labelledby="also-useful" className="mt-12 border-t pt-8">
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
      <div className="mt-10 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3 border-t pt-6">
        {/* This article is the place that the line leads to. */}
        {slug !== 'report-a-problem' && (
          <ReportMissing isAboutProblem={topic.title === PROBLEM_TOPIC} />
        )}
        {next && (
          <p className="type-body sm:ml-auto">
            <span className="text-muted-foreground">Next: </span>
            <Link href={`/help/${next.slug}`} className={FURTHER_LINK_CLASS}>
              {next.question}
            </Link>
          </p>
        )}
      </div>
    </article>
  )
}

/** The picture, the steps and everything that belongs to them. */
function ArticleBody({ article }: { article: Article }) {
  const { stepsTitle, steps, ways, notes, picture } = article
  const isWide = picture !== undefined && isWidePicture(picture)
  return (
    // The picture comes before the steps on a phone, and is beside them on a wide screen.
    <div
      className={cn(
        'mt-8 grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-8',
        picture &&
          !isWide &&
          'lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)] lg:grid-rows-[auto_1fr] xl:grid-cols-[minmax(0,1fr)_420px]',
      )}
    >
      {picture && (
        <div
          className={cn(
            !isWide && 'lg:col-start-2 lg:row-span-2 lg:row-start-1',
          )}
        >
          <HelpPicture name={picture} />
        </div>
      )}
      <div className="max-w-[34rem] space-y-8 lg:col-start-1">
        {steps && (
          <section aria-labelledby="steps">
            <h2 id="steps" className={stepsTitle ? 'type-h3 mb-4' : 'sr-only'}>
              {stepsTitle ?? 'Steps'}
            </h2>
            <Steps steps={steps} />
          </section>
        )}
        {/* The sign belongs to the last step, wherever that is. */}
        {steps && <Signs article={article} />}
        {!steps && ways && ways.length > CASES_WITHOUT_LIST && (
          <CaseList cases={ways} />
        )}
        {ways && <Ways ways={ways} />}
        {!steps && <Signs article={article} />}
        {notes && (
          <section aria-labelledby="good-to-know">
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
    </div>
  )
}

/** Parts with a title of their own. A person looks for the one that fits, so they have no numbers. */
function Ways({ ways }: { ways: readonly Way[] }) {
  return (
    <div className="divide-y border-t">
      {ways.map(({ title, text, steps, terms, worked, picture }) => (
        <section
          key={title}
          aria-labelledby={anchorFor(title)}
          className="space-y-3 py-6 last:pb-0"
        >
          <h2
            id={anchorFor(title)}
            tabIndex={-1}
            className="type-h3 scroll-mt-[calc(var(--bar)+2rem)] outline-none"
          >
            <InlineText text={title} />
          </h2>
          {text && (
            <p className="text-pretty text-base leading-7">
              <InlineText text={text} />
            </p>
          )}
          {steps && steps.length > 1 && <Steps steps={steps} />}
          {/* One thing to do is no list. */}
          {steps?.length === 1 && <StepText step={steps[0]!} />}
          {terms && (
            <dl className="space-y-4">
              {terms.map(({ name, text: meaning }) => (
                <div key={name}>
                  <dt className="font-medium leading-7">
                    <InlineText text={name} />
                  </dt>
                  <dd className="text-pretty leading-6">
                    <InlineText text={meaning} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {worked && <Worked text={worked} />}
          {picture && (
            <div className="pt-2">
              <HelpPicture name={picture} />
            </div>
          )}
        </section>
      ))}
    </div>
  )
}

/** How a person knows that it worked, after the last step. */
function Worked({ text }: { text: string }) {
  return (
    <p className="grid grid-cols-[2.25rem_minmax(0,1fr)] text-base leading-7">
      <Check aria-hidden="true" className="ml-0.5 mt-1 size-5" />
      <span className="text-pretty">
        <strong className="font-semibold">It worked when:</strong>{' '}
        <InlineText text={text} />
      </span>
    </p>
  )
}

/** The end of the steps: how it looks when it worked, and what to do when it did not. */
function Signs({ article: { worked, stuck } }: { article: Article }) {
  if (!worked && !stuck) return null
  return (
    <div className="space-y-3">
      {worked && <Worked text={worked} />}
      {stuck && (
        <p className="grid grid-cols-[2.25rem_minmax(0,1fr)] text-base leading-7">
          <CircleHelp aria-hidden="true" className="ml-0.5 mt-1 size-5" />
          <span className="text-pretty">
            <strong className="font-semibold">If not:</strong>{' '}
            <InlineText text={stuck} />
          </span>
        </p>
      )}
    </div>
  )
}

/** What a person has to know before the first step. */
function BeforeYouStart({ text }: { text: string }) {
  return (
    <section
      aria-labelledby="before-you-start"
      className="mt-8 flex max-w-[34rem] gap-3 rounded-lg border p-4"
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <div>
        <h2 id="before-you-start" className="font-semibold">
          Before you start
        </h2>
        <p className="mt-1 text-pretty leading-6">
          <InlineText text={text} />
        </p>
      </div>
    </section>
  )
}

/** More cases than this need a list of them first, so that a person finds the one that fits. */
const CASES_WITHOUT_LIST = 5

/** Links to the cases below, for an article that has many of them. */
function CaseList({ cases }: { cases: readonly Way[] }) {
  return (
    <nav aria-label="What fits">
      <p className="font-semibold">Go to the one that fits:</p>
      <ul className="type-body mt-1">
        {cases.map(({ title }) => (
          <li key={title}>
            <a href={`#${anchorFor(title)}`} className={FURTHER_LINK_CLASS}>
              {plainText(title)}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
