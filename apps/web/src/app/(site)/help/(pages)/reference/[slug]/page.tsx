import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { HelpPicture } from '../../../_components/HelpPicture'
import { InlineText } from '../../../_components/InlineText'
import { Keys } from '../../../_components/Keys'
import {
  ReferenceFrame,
  ReferenceRow,
  ReferenceRows,
  RowNote,
} from '../../../_components/ReferenceFrame'
import { StepNumber } from '../../../_components/Steps'
import { REFERENCE_SUMMARIES, stepsFor } from '../../../_content'
import { anchorOf } from '../../../_content/anchors'
import { plainText } from '../../../_content/parseInline'
import { REFERENCE_PAGES } from '../../../_content/reference'

interface ReferencePageProps {
  params: Promise<{ slug: string }>
}

/** An address without a page gets the page of `not-found.tsx`, which needs no script. */
export const dynamicParams = false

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
      picture={page.picture && <HelpPicture name={page.picture} />}
      sections={page.groups.map(({ title, entries }) => ({
        title,
        count: entries.length,
      }))}
    >
      {page.groups.map(({ title, text, isRare, entries }) => (
        <ReferenceRows
          key={title}
          title={title}
          text={text}
          folded={
            isRare ? `Show these ${entries.length} ${page.unit[1]}` : undefined
          }
        >
          {entries.map((entry) => (
            <ReferenceRow
              key={entry.name}
              id={anchorOf(title, entry)}
              steps={stepsFor(`${slug}#${anchorOf(title, entry)}`)}
              find={[entry.words, entry.keys, ...(entry.covers ?? [])].join(
                ' ',
              )}
              name={
                <span className="flex items-start gap-x-3">
                  {entry.mark && <StepNumber>{entry.mark}</StepNumber>}
                  <span>
                    {entry.name}
                    {entry.keys && (
                      <span className="mt-1.5 block">
                        <Keys>{entry.keys}</Keys>
                      </span>
                    )}
                  </span>
                </span>
              }
            >
              <p>
                <InlineText text={entry.text} />
              </p>
              {entry.choices && !entry.isOnlyPrompt && (
                <RowNote term="Choices">{entry.choices.join(', ')}</RowNote>
              )}
              {entry.starts && <RowNote term="Default">{entry.starts}</RowNote>}
              {entry.also && (
                <RowNote term="It can also say">
                  {entry.also.join(', ')}
                </RowNote>
              )}
            </ReferenceRow>
          ))}
        </ReferenceRows>
      ))}
    </ReferenceFrame>
  )
}
