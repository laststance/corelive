import Link from 'next/link'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import { TEXT_LINK_CLASS } from '../../_components/textLink'
import { LOOK_IT_UP } from '../_content'
import { anchorFor } from '../_content/anchors'

import { BackToHelp } from './BackToHelp'
import { InlineText } from './InlineText'
import { PartList, type Part } from './PartList'
import { ReportMissing } from './ReportMissing'
import { RowFilter } from './RowFilter'
import { ShownRows } from './ShownRows'

/**
 * Frame of a page that lists names: title, what it lists, a filter, and a list of its parts.
 * @param title - What the page lists.
 * @param text - The same in one sentence, with marks.
 * @param count - How many rows there are, with their name.
 * @param sections - The parts of the page.
 * @param intro - What is before the rows, such as a picture.
 * @param suggestions - Words that are worth filtering by, offered as buttons.
 * @example <ReferenceFrame title="Menus" text="All items." count="37 menu items" sections={sections}>…</ReferenceFrame>
 */
export function ReferenceFrame({
  title,
  text,
  count,
  sections,
  intro,
  suggestions,
  children,
}: {
  title: string
  text: string
  count: string
  sections: readonly Omit<Part, 'id'>[]
  intro?: ReactNode
  suggestions?: readonly { label: string; word: string }[]
  children: ReactNode
}) {
  const parts = sections.map((section) => ({
    ...section,
    id: anchorFor(section.title),
  }))
  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_200px] xl:grid-rows-[auto_1fr] xl:gap-x-12">
      <div>
        <BackToHelp topic={LOOK_IT_UP} />
        <h1 className="type-h1 mt-2 text-balance leading-tight tracking-tight">
          {title}
        </h1>
        <p className="type-lead mt-4 max-w-[36rem] text-pretty">
          <InlineText text={text} />
        </p>
        {intro}
      </div>
      <ShownRows>
        <PartList parts={parts} />
        <div className="min-w-0">
          <RowFilter
            label={`Filter ${count}`}
            suggestions={suggestions}
            parts={parts}
          >
            {children}
          </RowFilter>
          <div className="mt-16 border-t pt-6">
            <ReportMissing />
          </div>
        </div>
      </ShownRows>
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
      <h2
        id={id}
        tabIndex={-1}
        className="type-h2 scroll-mt-[calc(var(--bar)+5rem)] outline-none"
      >
        {title}
      </h2>
      {text && (
        <p className="type-body mt-2 max-w-[31rem] text-pretty text-muted-foreground">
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
 * @param find - Other words that the filter of the page finds it with.
 * @param steps - The article that explains it in steps.
 * @example <ReferenceRow id="file-new-task" name="New Task">Opens LiveEditor.</ReferenceRow>
 */
export function ReferenceRow({
  id,
  name,
  find = '',
  steps,
  children,
}: {
  id?: string
  name: ReactNode
  find?: string
  steps?: { href: string; question: string }
  children: ReactNode
}) {
  return (
    <div
      id={id}
      tabIndex={id ? -1 : undefined}
      data-row={find}
      className="type-body group/row grid scroll-mt-[calc(var(--bar)+4.5rem)] gap-x-4 gap-y-1.5 border-t py-4 outline-none target:-mx-3 target:bg-muted target:px-3 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:gap-x-8"
    >
      <dt className="min-w-0 text-pretty font-medium leading-6">{name}</dt>
      <dd className="min-w-0 max-w-[65ch] space-y-1.5 text-pretty leading-6">
        {children}
        {steps && (
          <p className="type-small leading-5 text-muted-foreground group-target/row:text-foreground">
            In steps:{' '}
            <Link
              href={steps.href}
              className={cn(
                TEXT_LINK_CLASS,
                'pointer-coarse:py-3 inline-block',
              )}
            >
              {steps.question}
            </Link>
          </p>
        )}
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
    <p className="type-small leading-5 text-muted-foreground group-target/row:text-foreground">
      {term}: {children}
    </p>
  )
}
