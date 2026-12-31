import type { Metadata } from 'next'

import { InlineText } from '../../../_components/InlineText'
import { Keys } from '../../../_components/Keys'
import {
  ReferenceFrame,
  ReferenceRow,
  ReferenceRows,
} from '../../../_components/ReferenceFrame'
import { SignNames } from '../../../_components/SignNames'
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
      text="Start with [[⌘ Enter]]. It is the only key you need."
      count={count}
      intro={<SignNames />}
      sections={KEY_GROUPS.map((group) => ({
        title: group.title,
        count: group.entries.length,
      }))}
    >
      {KEY_GROUPS.map((group) => (
        <ReferenceRows key={group.title} title={group.title} text={group.text}>
          {group.entries.map(({ keys, text }) => (
            <ReferenceRow
              key={text}
              id={anchorFor(group.title, plainText(text))}
              isNarrow
              name={
                <span className="flex flex-wrap gap-1.5">
                  {keys.map((key) => (
                    <Keys key={key}>{key}</Keys>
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
