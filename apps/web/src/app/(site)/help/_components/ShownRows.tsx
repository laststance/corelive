'use client'

import {
  createContext,
  use,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'

/** How many rows each part shows, by the address of the part. Null while nothing is filtered. */
type ShownCounts = ReadonlyMap<string, number> | null

const ShownRowsContext = createContext<{
  counts: ShownCounts
  setCounts: Dispatch<SetStateAction<ShownCounts>>
}>({ counts: null, setCounts: () => undefined })

/**
 * Tells the list of parts what the filter of a reference page leaves.
 *
 * `ReferenceFrame` puts it around both. `RowFilter` writes the counts, and `PartList` reads them.
 * @example <ShownRows><PartList parts={parts} /><RowFilter label="Filter">{rows}</RowFilter></ShownRows>
 */
export function ShownRows({ children }: { children: ReactNode }) {
  const [counts, setCounts] = useState<ShownCounts>(null)
  const value = useMemo(() => ({ counts, setCounts }), [counts])
  return <ShownRowsContext value={value}>{children}</ShownRowsContext>
}

/** The rows that are shown now, for the two parts of {@link ShownRows}. */
export const useShownRows = () => use(ShownRowsContext)
