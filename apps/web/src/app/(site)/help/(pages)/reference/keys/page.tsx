import type { Metadata } from 'next'
import { Fragment } from 'react'

import { InlineText } from '../../../_components/InlineText'
import { Keys } from '../../../_components/Keys'
import {
  ReferenceFrame,
  ReferenceRow,
  ReferenceRows,
} from '../../../_components/ReferenceFrame'
import { REFERENCE_SUMMARIES } from '../../../_content'
import { anchorFor } from '../../../_content/anchors'
import { plainText } from '../../../_content/parseInline'
import { KEY_GROUPS } from '../../../_content/reference/keys'

export const metadata: Metadata = {
  title: 'All keys',
  description:
    'Every key of CoreLive for Mac, of the Chrome extension and of CoreLive Dashboard.',
  alternates: { canonical: '/help/reference/keys' },
}

/** Every key on one page, the most used ones first. */
export default function KeysPage() {
  const { title, count } = REFERENCE_SUMMARIES.find(
    ({ slug }) => slug === 'keys',
  )!
  return (
    <ReferenceFrame
      title={title}
      text="Start with [[⌘ Enter]]. You need no other keys."
      count={count}
      sections={KEY_GROUPS.map((group) => ({
        title: group.title,
        count: group.entries.length,
      }))}
    >
      {KEY_GROUPS.map((group) => (
        <ReferenceRows key={group.title} title={group.title} text={group.text}>
          {group.entries.map(({ keys, text, words = '' }) => (
            <ReferenceRow
              key={text}
              id={anchorFor(group.title, plainText(text))}
              find={`${keys.join(' ')} ${words}`}
              name={
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {keys.map((key, index) => (
                    <Fragment key={key}>
                      {/* Without the word, two keys look as if they were pressed together. */}
                      {index > 0 && (
                        <span className="font-normal text-muted-foreground">
                          or
                        </span>
                      )}
                      <Keys>{key}</Keys>
                    </Fragment>
                  ))}
                </span>
              }
            >
              <p>
                <InlineText text={text} />
              </p>
            </ReferenceRow>
          ))}
        </ReferenceRows>
      ))}
    </ReferenceFrame>
  )
}
