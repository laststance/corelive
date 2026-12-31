import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { cn } from '@/lib/utils'

import { TEXT_LINK_CLASS } from '../../../_components/textLink'
import { BackToHelp } from '../../_components/BackToHelp'
import { CodeBlock } from '../../_components/CodeBlock'
import { HelpPicture } from '../../_components/HelpPicture'
import { InlineText } from '../../_components/InlineText'
import { ReportMissing } from '../../_components/ReportMissing'
import { ARTICLES, nameOfPage, TOPICS } from '../../_content'
import { plainText } from '../../_content/parseInline'

/** A line of its own, so it has room for a finger. */
const FURTHER_LINK_CLASS = cn(
  TEXT_LINK_CLASS,
  'pointer-coarse:py-2.5 inline-block py-1',
)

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
  const { question, answer, steps, points, code, notes, picture, related } =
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

      <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="max-w-[65ch] space-y-10">
          {steps && (
            <ol className="space-y-5">
              {steps.map((step, index) => (
                <li key={step} className="grid grid-cols-[2rem_minmax(0,1fr)]">
                  <span
                    aria-hidden="true"
                    className="type-data leading-7 text-muted-foreground"
                  >
                    {index + 1}
                  </span>
                  <p className="text-pretty text-base leading-7">
                    <InlineText text={step} />
                  </p>
                </li>
              ))}
            </ol>
          )}
          {points && (
            <ul className="list-disc space-y-3 pl-5 marker:text-muted-foreground">
              {points.map((point) => (
                <li key={point} className="text-pretty text-base leading-7">
                  <InlineText text={point} />
                </li>
              ))}
            </ul>
          )}
          {code && (
            <div className="space-y-4">
              {code.map(({ label, text }) => (
                <CodeBlock key={label} label={label} text={text} />
              ))}
            </div>
          )}
          {notes && (
            <section aria-labelledby="good-to-know">
              <h2 id="good-to-know" className="type-h3">
                Good to know
              </h2>
              <ul className="mt-3 list-disc space-y-3 pl-5 text-muted-foreground marker:text-muted-foreground">
                {notes.map((note) => (
                  <li key={note} className="type-body text-pretty leading-6">
                    <InlineText text={note} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="space-y-10">
          {picture && <HelpPicture name={picture} isFirst />}
          <section aria-labelledby="also-useful">
            <h2 id="also-useful" className="type-h3">
              Also useful
            </h2>
            <ul className="mt-2">
              {related.map((target) => (
                <li key={target}>
                  {/* An address with a row in it is for the browser, which gives that row the focus. */}
                  {target.includes('#') ? (
                    <a href={`/help/${target}`} className={FURTHER_LINK_CLASS}>
                      {nameOfPage(target)}
                    </a>
                  ) : (
                    <Link
                      href={`/help/${target}`}
                      className={FURTHER_LINK_CLASS}
                    >
                      {nameOfPage(target)}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <ReportMissing />
    </article>
  )
}
