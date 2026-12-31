'use client'

import { ListFilter } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCycleEffect } from '@/hooks/use-cycle-effect'

import { wordsOf } from '../_content/findHelp'

/**
 * A field above the rows of a reference page that hides the ones without the typed words.
 *
 * The rows come from the server and are complete without this. The field only sets `hidden` on
 * them, so that a page with 102 rows does not have to be sent and drawn a second time.
 * @param label - What the field filters, for example `Filter 102 tools`.
 * @param children - Sections with `ReferenceRow`s.
 * @example <RowFilter label="Filter 37 menu items">{sections}</RowFilter>
 */
export function RowFilter({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  const [query, setQuery] = useState('')
  const [count, setCount] = useState<number | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useCycleEffect(() => {
    const words = wordsOf(query)
    let shown = 0
    for (const section of list.current!.querySelectorAll('section')) {
      const rows = [...section.querySelectorAll<HTMLElement>('[data-row]')]
      // The title of a part counts for all of its rows.
      const title = section.querySelector('h2')?.textContent ?? ''
      for (const row of rows) {
        const text = wordsOf(`${title} ${row.dataset.row} ${row.textContent}`)
        row.hidden = !words.every((word) =>
          text.some((part) => part.includes(word)),
        )
        if (!row.hidden) shown += 1
      }
      section.hidden = rows.length > 0 && rows.every((row) => row.hidden)
    }
    setCount(words.length > 0 ? shown : null)
  }, [query])

  const clear = (): void => {
    setQuery('')
    field.current?.focus()
  }

  return (
    <>
      <div className="noscript:hidden relative mt-8 max-w-md">
        <ListFilter
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          ref={field}
          type="search"
          aria-label={label}
          placeholder={label}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') clear()
          }}
          className="pointer-coarse:h-11 h-10 pl-9"
        />
      </div>
      <p role="status" className="type-small mt-2 text-muted-foreground">
        {count !== null && `${count} ${count === 1 ? 'fits' : 'fit'}`}
      </p>
      <div ref={list} className="mt-8 space-y-14">
        {children}
        {count === 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p>Nothing on this page has “{query.trim()}”.</p>
            <Button variant="outline" onClick={clear}>
              Show all
            </Button>
          </div>
        )}
      </div>
    </>
  )
}
