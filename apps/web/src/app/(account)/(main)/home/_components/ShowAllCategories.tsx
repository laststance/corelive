import type { RefObject } from 'react'

import { Button } from '@/components/ui/button'

import { INLINE_BUTTON_CLASS } from './inlineButton'
import { updateJournalUrl } from './journalLink'

/**
 * Goes back from one category to all of them, for Activity and for the Journal.
 *
 * Both headings of Activity show it beside the name of the category, because on a phone the filters of the
 * Journal are far below.
 * @param headingRef - Takes the focus, because the button goes away.
 * @example <ShowAllCategories headingRef={headingRef} />
 */
export function ShowAllCategories({
  headingRef,
}: {
  headingRef: RefObject<HTMLElement | null>
}) {
  return (
    <Button
      type="button"
      variant="link"
      className={INLINE_BUTTON_CLASS}
      title="Show all categories"
      onClick={() => {
        updateJournalUrl({ category: '', direct: '' })
        headingRef.current?.focus({ preventScroll: true })
      }}
    >
      Show all
    </Button>
  )
}
