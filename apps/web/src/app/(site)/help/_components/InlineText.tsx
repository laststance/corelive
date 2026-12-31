import Link from 'next/link'

import { TEXT_LINK_CLASS } from '../../_components/textLink'
import { parseInline } from '../_content/parseInline'

import { Keys } from './Keys'

/**
 * Draws a text of the help with its names, keys and links.
 *
 * Every page of the help uses it. `_content/types.ts` explains the marks.
 * @param text - Text with marks.
 * @example <InlineText text="Press [[⌘S]] in **Settings**." />
 */
export function InlineText({ text }: { text: string }) {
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
            className="wrap-anywhere rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.875em] text-foreground"
          >
            {piece.text}
          </code>
        )
      case 'link':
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
