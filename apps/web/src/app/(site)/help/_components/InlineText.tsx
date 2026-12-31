import { splitAtBreaks } from '@corelive/live-editor/ui/splitAtBreaks'
import { ArrowUpRight } from 'lucide-react'
import Link from 'next/link'
import { Fragment } from 'react'

import { TEXT_LINK_CLASS } from '../../_components/textLink'
import { parseInline } from '../_content/parseInline'

import { Keys } from './Keys'

/**
 * Draws a text of the help with its names, keys and links, and the quiet line below it when it has one.
 *
 * Every page of the help uses it. `_content/types.ts` explains the marks.
 * @param text - Text with marks.
 * @example <InlineText text="Press [[⌘S]] in **Settings**." />
 */
export function InlineText({ text }: { text: string }) {
  const [main = '', hint] = text.split('\n')
  return (
    <>
      <Pieces text={main} />
      {hint !== undefined && (
        <span className="type-small mt-1.5 block leading-6 text-muted-foreground">
          <Pieces text={hint} />
        </span>
      )}
    </>
  )
}

/** One line of a text with its marks. */
function Pieces({ text }: { text: string }) {
  return parseInline(text).map((piece, index) => {
    // The text never changes while the page is open, so its place is a safe key.
    const key = index
    switch (piece.kind) {
      case 'name':
      case 'otherName':
        return (
          <strong key={key} className="font-semibold text-foreground">
            {/* The arrow stays with the name before it. */}
            {piece.text.replaceAll(' ▸', '\u00A0▸')}
          </strong>
        )
      case 'message':
        return <span key={key}>“{piece.text}”</span>
      case 'keys':
        return <Keys key={key}>{piece.text}</Keys>
      case 'code':
        return (
          <code
            key={key}
            className="break-words rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.875em] text-foreground"
          >
            <BreakablePath path={piece.text} />
          </code>
        )
      case 'link':
        if (piece.href.startsWith('http'))
          return (
            <Fragment key={key}>
              {/* The steps stay open beside the page that they are about. */}
              <a
                href={piece.href}
                target="_blank"
                rel="noopener"
                className={TEXT_LINK_CLASS}
              >
                {piece.text}
                <ArrowUpRight
                  aria-hidden="true"
                  className="ml-0.5 inline size-[0.9em] align-[-0.05em]"
                />
              </a>
              <span className="sr-only">
                {' '}
                (on another website, in a new tab)
              </span>
            </Fragment>
          )
        return piece.href.startsWith('/') && !piece.href.includes('#') ? (
          <Link key={key} href={piece.href} className={TEXT_LINK_CLASS}>
            {piece.text}
          </Link>
        ) : (
          // The browser itself has to follow an address with a row in it, so that the row gets the focus.
          <a key={key} href={piece.href} className={TEXT_LINK_CLASS}>
            {piece.text}
          </a>
        )
      case 'text':
        return piece.text
    }
  })
}

/** A path that can go on in the next line between two folders. Copied, it is still the same path.
 * @example <BreakablePath path="~/Library/Application Support/CoreLive/" />
 */
function BreakablePath({ path }: { path: string }) {
  return splitAtBreaks(path).map((part, index) => (
    // The parts of one path never move, so the place is a safe key.
    <Fragment key={index}>
      {part}
      <wbr />
    </Fragment>
  ))
}
