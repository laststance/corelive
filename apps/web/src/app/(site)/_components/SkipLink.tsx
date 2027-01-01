'use client'

import { usePathname } from 'next/navigation'

/** The address part of the text on a help page, which stands behind a long list of links. */
export const TEXT_ID = 'help-text'

/**
 * The first stop of the keyboard on every public page: a way past the links before the text.
 *
 * It can be seen only while it has the focus. On a page of the help it also goes past the list of
 * all help pages.
 * @param target - The id of the text, where the address does not tell it: an error page has no list beside it.
 * @example <SkipLink />
 */
export function SkipLink({ target }: { target?: string }) {
  const isBesideList = (usePathname() ?? '').startsWith('/help/')
  return (
    <a
      href={`#${target ?? (isBesideList ? TEXT_ID : 'content')}`}
      className="sr-only z-50 rounded-md bg-primary text-sm font-medium text-primary-foreground focus:not-sr-only! focus:fixed! focus:top-4 focus:left-4 focus:px-4! focus:py-2!"
    >
      Skip to the text
    </a>
  )
}
