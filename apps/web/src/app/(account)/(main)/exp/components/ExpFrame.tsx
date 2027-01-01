import type { ReactNode } from 'react'

import { PageHeader } from '@/app/(account)/(main)/_components/PageHeader'
import { HelpTopic } from '@/app/(account)/(main)/_components/PageHelp'
import { PAGE_WIDTH_CLASS } from '@/app/(account)/(main)/_components/pageWidth'
import { CategoryNoticeLine } from '@/app/(account)/(main)/home/_components/CategoryNoticeLine'
import { Skeleton } from '@/components/ui/skeleton'
import { useCategoryNews } from '@/lib/categoryNotice'
import { cn } from '@/lib/utils'

/**
 * The page around the circles: its title, its Help, and the news about a category.
 * {@link ExpView} uses it in every state, so nothing jumps between them.
 * @example <ExpFrame><ExpPlaceholder /></ExpFrame>
 */
export function ExpFrame({ children }: { children: ReactNode }) {
  const { text, steps } = useCategoryNews()
  const hasNews = text !== null || steps.length > 0
  return (
    <div className="flex min-h-svh flex-col">
      <PageHeader
        title="EXP+"
        helpAbout="exp"
        help={
          <>
            <HelpTopic question="What does EXP+ show?">
              Your categories, and how many lines you have finished in each. EXP
              is short for experience points. Even something small counts.
            </HelpTopic>
            <HelpTopic question="Which category does a line count in?">
              In the one where you wrote it, by itself, and in the one above. So
              one line can say +1 on Work and on a category inside Work.
            </HelpTopic>
            <HelpTopic question="What does +2 today mean?">
              Two lines of that category are from today. They are in its total
              already. A category without a line from today says nothing.
            </HelpTopic>
            <HelpTopic question="What do the colors of the circles mean?">
              How many finished lines a category has: none, 1 to 19, 20 to 99,
              100 to 299, and 300 or more. A ring around the circle means that a
              line is from today.
            </HelpTopic>
            <HelpTopic question="How do I change a category?">
              Press it, and then Edit category. You can change its name and its
              color, put it into another one, or delete it. It changes
              everywhere, also on your Macs. No finished line is ever deleted
              with its category.
            </HelpTopic>
            <HelpTopic question="Can I take that back?">
              Yes. After every change, a message says what happened, with Undo
              beside it.
            </HelpTopic>
          </>
        }
      />
      <div className={cn(PAGE_WIDTH_CLASS, 'flex-1 space-y-8 pt-6 pb-16')}>
        {children}
      </div>
      {/* Below the circles, where the change was made. The sidebar leaves it to this page. */}
      <div
        data-page-news={hasNews || undefined}
        className={cn(
          'sticky bottom-0 z-10 bg-background',
          hasNews && 'border-t',
        )}
      >
        <CategoryNoticeLine
          className={cn(
            hasNews && [
              PAGE_WIDTH_CLASS,
              'py-2',
              // Undo stands right behind its text, and only on a phone at the edge where the thumb is.
              'sm:[&>[data-category-notice]]:flex-initial',
            ],
          )}
        />
      </div>
    </div>
  )
}

/** Keeps the room of the first line, the button and the circles while the page loads.
 * @example <ExpPlaceholder />
 */
export function ExpPlaceholder() {
  return (
    <div aria-hidden="true" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <Skeleton className="h-6 w-52" />
        <Skeleton className="h-9 w-36 pointer-coarse:h-11" />
      </div>
      <div className="-mx-2 grid [grid-template-columns:repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-x-6 gap-y-8">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="flex min-h-10 items-center gap-3 px-2">
            <Skeleton className="size-8 rounded-full" />
            <Skeleton className="h-4 flex-1" />
          </div>
        ))}
      </div>
    </div>
  )
}
