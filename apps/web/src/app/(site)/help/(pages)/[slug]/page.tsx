import { Check, CircleHelp, TriangleAlert } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { cn } from '@/lib/utils'

import { TEXT_LINK_CLASS } from '../../../_components/textLink'
import { BackToHelp } from '../../_components/BackToHelp'
import { HelpPicture, isWidePicture } from '../../_components/HelpPicture'
import { InlineText } from '../../_components/InlineText'
import { PartBar, PartList, type Part } from '../../_components/PartList'
import { ReportMissing } from '../../_components/ReportMissing'
import { Steps, StepText } from '../../_components/Steps'
import {
  ARTICLES,
  nameOfPage,
  PROBLEM_TOPIC,
  textsOf,
  TOPICS,
} from '../../_content'
import { anchorFor } from '../../_content/anchors'
import { plainText } from '../../_content/parseInline'
import { withSettingsHint } from '../../_content/settingsHint'
import type { Article, Way } from '../../_content/types'

/** A line of its own, so it has room for a finger. */
const FURTHER_LINK_CLASS = cn(
  TEXT_LINK_CLASS,
  'inline-block py-1 pointer-coarse:py-3',
)

/** The title of a part. The one that a link led to gets the quiet fill of the rows in the reference. */
const PART_TITLE_CLASS =
  'type-h3 scroll-mt-[calc(var(--bar)+2rem)] outline-none target:-mx-3 target:rounded-md target:bg-muted target:px-3 target:py-1'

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
  const written = topic?.articles.find((candidate) => candidate.slug === slug)
  if (!topic || !written) notFound()
  const article = withSettingsHint(written)
  const { question, answer } = article
  // Problems do not follow each other, and nobody reads on from a solved one to the next.
  const inOrder = TOPICS.filter(({ title }) => title !== PROBLEM_TOPIC).flatMap(
    ({ articles }) => articles,
  )
  const place = inOrder.indexOf(written)
  const neighbors =
    place < 0
      ? []
      : ([
          ['Previous', inOrder[place - 1]],
          ['Next', inOrder[place + 1]],
        ] as const)

  const parts = partsOf(article)
  const isLong = parts.length > 0
  // A page that the text or the last line leads to already is not useful a second time.
  const texts = textsOf(written).join('\n')
  const others = article.related.filter(
    (target) =>
      !texts.includes(`](/help/${target})`) &&
      !texts.includes(`](/help/${target}#`) &&
      !neighbors.some(([, neighbor]) => neighbor?.slug === target),
  )
  const further = others.length > 0 ? others : article.related

  return (
    // The list of a long article is beside all of it, as on the pages that list names.
    <article
      className={cn(
        isLong &&
          'xl:grid xl:grid-cols-[minmax(0,1fr)_236px] xl:grid-rows-[auto_1fr] xl:gap-x-12',
      )}
    >
      <div>
        <BackToHelp topic={topic.title} />
        <h1 className="mt-2 type-h1 leading-tight tracking-tight text-balance">
          {question}
        </h1>
        <p className="mt-4 max-w-[36rem] type-lead text-pretty">
          <InlineText text={answer} />
        </p>

        {article.before && <BeforeYouStart text={article.before} />}
      </div>
      {isLong && (
        <PartList
          parts={parts}
          {...(isAboutCases(article)
            ? {
                title: 'Go to the one that fits',
                label: 'What fits',
                isChoice: true,
              }
            : {})}
          isInText
        />
      )}
      <div
        className={cn(
          'min-w-0',
          // The bar with the name of the part stands below the search, and a title has to stay below both.
          isLong && '[--bar:6.75rem] lg:[--bar:3rem] xl:[--bar:0rem]',
        )}
      >
        {isLong && <PartBar parts={parts} />}
        <ArticleBody article={article} />

        <section aria-labelledby="also-useful" className="mt-12 border-t pt-8">
          <h2 id="also-useful" className="type-h3">
            Also useful
          </h2>
          <ul className="mt-2 flex flex-wrap gap-x-8 type-body">
            {further.map((target) => (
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
        {/* The article about reports is the place that the line leads to, and it has no neighbors. */}
        {slug !== 'report-a-problem' && (
          <div className="mt-10 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-3 border-t pt-6">
            <ReportMissing isAboutProblem={topic.title === PROBLEM_TOPIC} />
            <div className="sm:ml-auto sm:text-right">
              {neighbors.map(
                ([label, neighbor]) =>
                  neighbor && (
                    <p key={label} className="type-body">
                      <span className="text-muted-foreground">{label}: </span>
                      <Link
                        href={`/help/${neighbor.slug}`}
                        className={FURTHER_LINK_CLASS}
                      >
                        {neighbor.question}
                      </Link>
                    </p>
                  ),
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  )
}

/** Tells whether a person looks for one of the parts, and does not read them one after the other. */
const isAboutCases = ({ steps, ways = [] }: Article): boolean =>
  !steps && ways.length > 2

/**
 * Lists the parts of a long article for {@link PartList}: its steps, its ways, and what is good to know.
 * @returns Nothing for a short article, and for one with a picture beside its steps, where the list has no room.
 */
function partsOf(article: Article): Part[] {
  const { stepsTitle, steps, ways = [], notes, picture } = article
  if (picture !== undefined && !isWidePicture(picture)) return []
  const parts: Part[] = [
    ...(steps ? [{ title: stepsTitle ?? 'Steps', id: 'steps' }] : []),
    ...ways.map(({ title, group }) => ({
      title: plainText(title),
      id: anchorFor(title),
      group,
    })),
    // The last lines are no case.
    ...(notes && !isAboutCases(article)
      ? [{ title: 'Good to know', id: 'good-to-know' }]
      : []),
  ]
  const hasLongPart = ways.some((way) => (way.steps?.length ?? 0) > 1)
  return parts.length > 3 || (hasLongPart && parts.length > 2) ? parts : []
}

/** The picture, the steps and everything that belongs to them. */
function ArticleBody({ article }: { article: Article }) {
  const { stepsTitle, steps, ways, picture, notes = [] } = article
  const isBeside = picture !== undefined && !isWidePicture(picture)
  return (
    // A small picture is beside the steps. On a phone, and for a wide one, it comes after them, so that
    // it does not push the first step out of the window.
    <div
      className={cn(
        'mt-8 grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-8',
        isBeside &&
          'lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)] lg:grid-rows-[auto_1fr] xl:grid-cols-[minmax(0,1fr)_420px]',
      )}
    >
      {steps && (
        <section
          aria-labelledby="steps"
          className="max-w-[34rem] lg:col-start-1"
        >
          <h2
            id="steps"
            tabIndex={-1}
            className={cn(
              stepsTitle ? 'mb-4' : 'sr-only',
              stepsTitle && PART_TITLE_CLASS,
            )}
          >
            {stepsTitle ?? 'Steps'}
          </h2>
          <Steps steps={steps} />
        </section>
      )}
      {picture && (
        <div
          className={cn(
            isBeside && 'lg:col-start-2 lg:row-span-2 lg:row-start-1',
          )}
        >
          <HelpPicture name={picture} />
        </div>
      )}
      <div className="max-w-[34rem] space-y-8 lg:col-start-1">
        {/* The sign belongs to the last step, wherever that is. */}
        {steps && <Signs article={article} />}
        {ways && <Ways ways={ways} />}
        {!steps && <Signs article={article} />}
        {notes.length > 0 && (
          <section aria-labelledby="good-to-know">
            <h2 id="good-to-know" tabIndex={-1} className={PART_TITLE_CLASS}>
              Good to know
            </h2>
            <ul className="mt-3 list-disc space-y-3 pl-5 marker:text-muted-foreground">
              {notes.map((note) => (
                <li key={note} className="type-body leading-6 text-pretty">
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
      {ways.map(
        ({ title, group, text, steps, terms, worked, picture }, index) => (
          <section
            key={title}
            aria-labelledby={anchorFor(title)}
            className="space-y-3 py-6 last:pb-0"
          >
            {/* The list of parts has the same line above the same part. */}
            {group !== undefined && group !== ways[index - 1]?.group && (
              <p className="type-body text-muted-foreground">{group}</p>
            )}
            <div className="group/title flex items-baseline gap-2">
              <h2
                id={anchorFor(title)}
                tabIndex={-1}
                className={PART_TITLE_CLASS}
              >
                <InlineText text={title} />
              </h2>
              {/* To send somebody this answer, a person copies the address of the link. */}
              <a
                href={`#${anchorFor(title)}`}
                aria-label={`Link to ${plainText(title)}`}
                className="shrink-0 rounded-sm px-1 text-muted-foreground opacity-0 outline-none group-hover/title:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:hidden"
              >
                #
              </a>
            </div>
            {text && (
              <p className="text-base leading-7 text-pretty">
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
                    <dt className="leading-7 font-medium">
                      <InlineText text={name} />
                    </dt>
                    <dd className="leading-6 text-pretty">
                      <InlineText text={meaning} />
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {picture && (
              <div className="pt-2">
                <HelpPicture name={picture} />
              </div>
            )}
            {worked && <Worked text={worked} />}
          </section>
        ),
      )}
    </div>
  )
}

/** How a person knows that it worked, after the last step. */
function Worked({ text }: { text: string }) {
  return (
    <p className="grid grid-cols-[2.25rem_minmax(0,1fr)] text-base leading-7">
      <Check aria-hidden="true" className="mt-1 ml-0.5 size-5" />
      <span className="text-pretty">
        <strong className="font-semibold">It worked when:</strong>{' '}
        <InlineText text={text} />
      </span>
    </p>
  )
}

/** The end of the steps: how it looks when it worked, and what helps when something else happened. */
function Signs({ article: { worked, stuck = [] } }: { article: Article }) {
  if (!worked && stuck.length === 0) return null
  return (
    <div className="space-y-3">
      {worked && <Worked text={worked} />}
      {stuck.map(({ sign, text }) => (
        <p
          key={sign}
          className="grid grid-cols-[2.25rem_minmax(0,1fr)] text-base leading-7"
        >
          <CircleHelp aria-hidden="true" className="mt-1 ml-0.5 size-5" />
          <span className="text-pretty">
            <strong className="font-semibold">
              <InlineText text={sign} />
            </strong>{' '}
            <InlineText text={text} />
          </span>
        </p>
      ))}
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
        <p className="mt-1 leading-6 text-pretty">
          <InlineText text={text} />
        </p>
      </div>
    </section>
  )
}
