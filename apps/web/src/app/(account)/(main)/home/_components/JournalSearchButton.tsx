'use client'

import { Search } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { useSingleKey } from '@/hooks/useSingleKey'
import { focusJournalSearch } from '@/lib/showJournal'
import { useSingleKeysOn } from '@/lib/singleKeys'

/**
 * Goes from the top of the Dashboard to the search of the journal; `/` does the same.
 * {@link DashboardContent} puts it into the page header, because the journal starts below the year.
 * @example <JournalSearchButton />
 */
export function JournalSearchButton() {
  const areSingleKeysOn = useSingleKeysOn()
  useSingleKey('/', focusJournalSearch)

  return (
    <Button
      type="button"
      variant="ghost"
      className="max-[389px]:pointer-coarse:w-11 max-sm:px-2 max-[389px]:w-9 max-[389px]:px-0"
      onClick={focusJournalSearch}
    >
      <Search aria-hidden="true" />
      <span className="max-[389px]:sr-only">Search</span>
      {areSingleKeysOn ? (
        <Kbd aria-hidden="true" className="pointer-coarse:hidden max-lg:hidden">
          /
        </Kbd>
      ) : null}
    </Button>
  )
}
