import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import { anchorFor } from '../_content/anchors'

import { BackToHelp } from './BackToHelp'
import { InlineText } from './InlineText'
import { ReportMissing } from './ReportMissing'

/** One part of a reference page. */
interface ReferenceSection {
  title: string
  /** How many rows it has. */
  count: number
}

/** Links to the parts of a page, for {@link ReferenceFrame}. */
function SectionLinks({ sections }: { sections: readonly ReferenceSection[] }) {
  return sections.map(({ title, count }) => (
    <li key={title}>
      <a
        href={`#${anchorFor(title)}`}
        className="pointer-coarse:min-h-11 inline-flex min-h-8 items-center gap-2 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {title}
        <span className="type-data text-xs">{count}</span>
      </a>
    </li>
  ))
}

/**
 * Frame of a page that lists names: title, what it lists, and a list of its parts.
 *
 * The list of parts stands beside the rows on a wide screen, and above them on a narrow one.
 * @param title - What the page lists.
 * @param text - The same in one sentence, with marks.
 * @param count - How many rows there are, with their name.
 * @param sections - The parts of the page.
 * @example <ReferenceFrame title="Menus" text="All items." count="37 menu items" sections={sections}>…</ReferenceFrame>
 */
export function ReferenceFrame({
  title,
  text,
  count,
  sections,
  children,
}: {
  title: string
  text: string
  count: string
  sections: readonly ReferenceSection[]
  children: ReactNode
}) {
  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_184px] xl:gap-12">
      <div className="min-w-0">
        <BackToHelp topic="Look it up" />
        <h1 className="type-h1 mt-2 text-balance leading-tight tracking-tight">
          {title}
        </h1>
        <p className="type-lead mt-4 max-w-[60ch] text-pretty">
          <InlineText text={text} />
        </p>
        <p className="type-small mt-3 tabular-nums text-muted-foreground">
          {count}
        </p>
        <nav aria-label="On this page" className="mt-8 xl:hidden">
          <h2 className="type-small font-semibold">On this page</h2>
          <ul className="type-small mt-1 flex flex-wrap gap-x-6">
            <SectionLinks sections={sections} />
          </ul>
        </nav>
        <div className="mt-12 space-y-14">{children}</div>
        <ReportMissing />
      </div>
      <nav
        aria-label="On this page"
        className="sticky top-12 max-h-[calc(100dvh-6rem)] self-start overflow-y-auto max-xl:hidden"
      >
        <h2 className="type-small font-semibold">On this page</h2>
        <ul className="type-small mt-1">
          <SectionLinks sections={sections} />
        </ul>
      </nav>
    </div>
  )
}

/**
 * One part of a reference page with its rows.
 * @param title - The heading, which links from the list of parts lead to.
 * @param text - What is special about these rows, with marks.
 * @param children - {@link ReferenceRow}s.
 * @example <ReferenceRows title="File">{rows}</ReferenceRows>
 */
export function ReferenceRows({
  title,
  text,
  children,
}: {
  title: string
  text?: string
  children: ReactNode
}) {
  const id = anchorFor(title)
  return (
    <section aria-labelledby={id}>
      <h2 id={id} tabIndex={-1} className="type-h2 scroll-mt-6 outline-none">
        {title}
      </h2>
      {text && (
        <p className="type-body mt-2 max-w-[65ch] text-pretty text-muted-foreground">
          <InlineText text={text} />
        </p>
      )}
      <dl className="mt-5 border-b">{children}</dl>
    </section>
  )
}

/**
 * One name and what it does. A link to it gives it the focus and a quiet fill.
 * @param id - The address part of the row.
 * @param name - What stands on the left: the name, and what belongs to it.
 * @param isNarrow - The left side only holds a key.
 * @example <ReferenceRow id="file-new-task" name="New Task">Opens LiveEditor.</ReferenceRow>
 */
export function ReferenceRow({
  id,
  name,
  isNarrow = false,
  children,
}: {
  id?: string
  name: ReactNode
  isNarrow?: boolean
  children: ReactNode
}) {
  return (
    <div
      id={id}
      tabIndex={id ? -1 : undefined}
      className={cn(
        'type-body grid scroll-mt-6 gap-x-4 gap-y-1.5 border-t py-4 outline-none target:-mx-3 target:bg-muted target:px-3 sm:gap-x-8',
        isNarrow
          ? 'grid-cols-[5.5rem_minmax(0,1fr)] sm:grid-cols-[7rem_minmax(0,1fr)]'
          : 'sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]',
      )}
    >
      <dt className="min-w-0 text-pretty font-medium leading-6">{name}</dt>
      <dd className="min-w-0 max-w-[65ch] space-y-1.5 text-pretty leading-6">
        {children}
      </dd>
    </div>
  )
}

/** A quiet line below the explanation of a row, such as the value on a new Mac.
 * @example <RowNote term="On a new Mac">Off</RowNote>
 */
export function RowNote({
  term,
  children,
}: {
  term: string
  children: ReactNode
}) {
  return (
    <p className="type-small leading-5 text-muted-foreground">
      {term}: {children}
    </p>
  )
}
