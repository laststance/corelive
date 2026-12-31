'use client'

import { ChevronDown } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { cn } from '@/lib/utils'

import { useShownRows } from './ShownRows'

/** One part of a reference page. */
export interface Part {
  title: string
  /** The address of its heading on the page. */
  id: string
  /** How many rows it has. */
  count: number
}

/** A part is the current one from the moment its heading is this far from the top. */
const READING_LINE_PX = 120

/** The links of {@link PartList}, for both widths. */
function PartLinks({
  parts,
  current,
}: {
  parts: readonly Part[]
  current: string | undefined
}) {
  return parts.map(({ id, title, count }) => (
    <li key={id}>
      <a
        href={`#${id}`}
        aria-current={id === current ? 'true' : undefined}
        className="pointer-coarse:min-h-11 flex min-h-8 items-center justify-between gap-3 rounded-md px-3 py-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current]:bg-muted aria-[current]:font-medium aria-[current]:text-foreground"
      >
        {title}
        <span className="type-data text-xs">{count}</span>
      </a>
    </li>
  ))
}

/**
 * The parts of a long page, with a mark on the one that a person reads now.
 *
 * Reference pages show it. It stands beside the rows on a wide screen. On a narrow one it is a bar
 * that stays at the top, says the current part, and opens the list. Without scripts it has no mark.
 * @param parts - The parts in the order of the page.
 * @example <PartList parts={[{ title: 'File', id: 'file', count: 5 }]} />
 */
export function PartList({ parts: allParts }: { parts: readonly Part[] }) {
  const { counts } = useShownRows()
  const parts = useMemo(
    () =>
      counts === null
        ? allParts
        : allParts
            .map((part) => ({ ...part, count: counts.get(part.id) ?? 0 }))
            .filter(({ count }) => count > 0),
    [allParts, counts],
  )
  const [current, setCurrent] = useState(allParts[0]?.id)
  const bar = useRef<HTMLDetailsElement>(null)

  useCycleEffect(() => {
    let frame = 0
    const update = (): void => {
      const headings = parts
        .map(({ id }) => document.getElementById(id))
        .filter((heading) => heading !== null)
      const passed = headings.filter(
        (heading) => heading.getBoundingClientRect().top < READING_LINE_PX,
      )
      const isAtEnd =
        window.scrollY > 0 &&
        window.innerHeight + window.scrollY >=
          document.documentElement.scrollHeight - 2
      const heading = isAtEnd ? headings.at(-1) : (passed.at(-1) ?? headings[0])
      if (heading) setCurrent(heading.id)
    }
    const onScroll = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    return (): void => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
    }
  }, [parts])

  const close = (): void => {
    if (bar.current) bar.current.open = false
  }

  return (
    <>
      <details
        ref={bar}
        className="group sticky top-0 z-10 -mx-4 mt-8 border-y bg-background xl:hidden"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !bar.current?.open) return
          close()
          bar.current.querySelector('summary')?.focus()
        }}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <span className="font-medium">On this page</span>
          <span className="noscript:hidden truncate text-muted-foreground">
            {parts.find(({ id }) => id === current)?.title}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="ml-auto size-4 shrink-0 text-muted-foreground group-open:rotate-180"
          />
        </summary>
        <nav aria-label="On this page" className="border-t">
          <ul
            className="type-small grid max-h-[60dvh] overflow-y-auto p-1 sm:grid-cols-2"
            // A press on a part goes there, so the list has done its work.
            onClick={close}
          >
            <PartLinks parts={parts} current={current} />
          </ul>
        </nav>
      </details>
      <nav
        aria-label="On this page"
        className="sticky top-12 max-h-[calc(100dvh-6rem)] self-start overflow-y-auto max-xl:hidden xl:col-start-2 xl:row-span-2 xl:row-start-1"
      >
        <h2 className={cn('type-small px-3 font-semibold')}>On this page</h2>
        <ul className="type-small mt-1">
          <PartLinks parts={parts} current={current} />
        </ul>
      </nav>
    </>
  )
}
