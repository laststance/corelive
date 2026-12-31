import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { InlineText } from '../../../_components/InlineText'
import { Keys } from '../../../_components/Keys'
import {
  ReferenceFrame,
  ReferenceRow,
  ReferenceRows,
  RowNote,
} from '../../../_components/ReferenceFrame'
import { REFERENCE_SUMMARIES } from '../../../_content'
import { anchorFor } from '../../../_content/anchors'
import { plainText } from '../../../_content/parseInline'
import { REFERENCE_PAGES } from '../../../_content/reference'

interface ReferencePageProps {
  params: Promise<{ slug: string }>
}

/** Every reference page is made once, with the website. */
export function generateStaticParams(): { slug: string }[] {
  return REFERENCE_PAGES.map(({ slug }) => ({ slug }))
}

export async function generateMetadata({
  params,
}: ReferencePageProps): Promise<Metadata> {
  const { slug } = await params
  const page = REFERENCE_PAGES.find((candidate) => candidate.slug === slug)
  if (!page) return {}
  return {
    title: page.title,
    description: plainText(page.text),
    alternates: { canonical: `/help/reference/${slug}` },
  }
}

/** Every name of one window or of the menus, with what it does. */
export default async function ReferencePage({ params }: ReferencePageProps) {
  const { slug } = await params
  const page = REFERENCE_PAGES.find((candidate) => candidate.slug === slug)
  const summary = REFERENCE_SUMMARIES.find(
    (candidate) => candidate.slug === slug,
  )
  if (!page || !summary) notFound()

  return (
    <ReferenceFrame
      title={page.title}
      text={page.text}
      count={summary.count}
      sections={page.groups.map(({ title, entries }) => ({
        title,
        count: entries.length,
      }))}
    >
      {page.groups.map(({ title, text, entries }) => (
        <ReferenceRows key={title} title={title} text={text}>
          {entries.map(
            ({ name, text: explanation, keys, choices, starts, also }) => (
              <ReferenceRow
                key={name}
                id={anchorFor(title, name)}
                name={
                  <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    {name}
                    {keys && <Keys>{keys}</Keys>}
                  </span>
                }
              >
                <p>
                  <InlineText text={explanation} />
                </p>
                {choices && (
                  <RowNote term="Choices">{choices.join(', ')}</RowNote>
                )}
                {starts && <RowNote term="At first">{starts}</RowNote>}
                {also && (
                  <RowNote term="It can also say">{also.join(', ')}</RowNote>
                )}
              </ReferenceRow>
            ),
          )}
        </ReferenceRows>
      ))}
    </ReferenceFrame>
  )
}
