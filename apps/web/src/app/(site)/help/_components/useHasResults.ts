import { useState } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'

import { findHelp } from '../_content/findHelp'

import { loadSearchEntries } from './loadSearchEntries'

/**
 * Tells whether the search of the help finds anything, so that no button leads to an empty list.
 *
 * `SearchForWords` asks it on a wrong address.
 * @param query - The words to look for. Without one, nothing loads.
 * @returns False as well while the file is on its way, and when it does not come.
 * @example const hasResults = useHasResults('forgot password')
 */
export function useHasResults(query: string): boolean {
  const [found, setFound] = useState<string | null>(null)
  useCycleEffect(() => {
    if (query === '') return
    let isOver = false
    loadSearchEntries().then(
      (entries) => {
        if (!isOver && findHelp(entries, query).total > 0) setFound(query)
      },
      // The search itself says when it cannot load. Here the other ways on stand already.
      () => undefined,
    )
    return (): void => {
      isOver = true
    }
  }, [query])
  return query !== '' && found === query
}
