'use client'

import { useState, type ReactNode } from 'react'

import { PageHeader } from '@/app/(account)/(main)/_components/PageHeader'
import { HelpTopic } from '@/app/(account)/(main)/_components/PageHelp'
import { PAGE_WIDTH_CLASS } from '@/app/(account)/(main)/_components/pageWidth'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/**
 * The page around the tree: its title, a part that scrolls, and the panel beside it.
 * {@link SkillTreeView} uses it in every state, so nothing jumps between them.
 * @param isCovered - Whether the panel lies over the tree.
 * @param panel - The panel, while it is open.
 * @example <SkillTreeFrame><SkillTreePlaceholder /></SkillTreeFrame>
 */
export function SkillTreeFrame({
  isCovered = false,
  panel = null,
  children,
}: {
  isCovered?: boolean
  panel?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex h-svh flex-col">
      <PageHeader
        title="Skill Tree"
        helpAbout="skills"
        help={
          <>
            <HelpTopic question="What is a skill?">
              Something that you get better at, with the finished lines that
              show it. A category says where you wrote a line. One skill can
              hold lines of many categories.
            </HelpTopic>
            <HelpTopic question="Where do the skills come from?">
              They started as a copy of your categories. After that they are a
              list of their own: changing a skill does not change a category.
            </HelpTopic>
            <HelpTopic question="How do lines get into a skill?">
              Add all by category puts each line into the skill of its category,
              also after a new name. To choose yourself, press the button with
              the number of finished lines without a skill. Check lines there
              and add them. With a mouse you can also drag them onto a skill.
            </HelpTopic>
            <HelpTopic question="Why do some lines stay without a skill?">
              No skill belongs to their category. It is a new one, or you
              removed its skill. A skill that has the name of another category
              now, or that you renamed before January 2027, does not count
              either. Check the lines and add them, or add a skill with the name
              of the category.
            </HelpTopic>
            <HelpTopic question="How do I change a skill?">
              Press it. You can add lines, give it another name, move it into
              another skill, or remove it. Check lines in its list to move them
              or take them out together.
            </HelpTopic>
            <HelpTopic question="What do the colors of the circles mean?">
              How many finished lines a skill holds: none, 1 to 14, 15 to 29, 30
              to 49, and 50 or more. A skill with others inside counts their
              lines as well.
            </HelpTopic>
            <HelpTopic question="Can I take that back?">
              Yes. After every change, a message says what happened, with Undo
              beside it. The Undo of Add all by category stays until you close
              this tab. No finished line is ever deleted here.
            </HelpTopic>
          </>
        }
      />
      <div className="relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto" inert={isCovered}>
          <div className={cn(PAGE_WIDTH_CLASS, 'space-y-8 pb-16 pt-6')}>
            {children}
          </div>
        </div>
        {panel}
      </div>
    </div>
  )
}

/** Says that the page could not load and asks for it again.
 * @param isServerError - Whether an answer came; then the connection works.
 * @param onRetry - Reads every list; the page changes by itself when they arrive.
 * @example <SkillTreeFailure onRetry={refetch} />
 */
export function SkillTreeFailure({
  isServerError: hasServerFailed = false,
  onRetry,
}: {
  isServerError?: boolean
  onRetry: () => Promise<unknown>
}) {
  const [isTrying, setIsTrying] = useState(false)
  return (
    <div className="space-y-4">
      <div role="alert" className="space-y-1">
        <h2 className="type-h3">Skill Tree could not load</h2>
        <p className="text-sm text-muted-foreground">
          {hasServerFailed
            ? 'CoreLive had a problem. It is not your connection.'
            : 'Check your connection.'}{' '}
          Nothing was changed.
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        aria-disabled={isTrying}
        onClick={() => {
          if (isTrying) return
          setIsTrying(true)
          void onRetry().finally(() => setIsTrying(false))
        }}
      >
        {isTrying ? 'Retrying…' : 'Retry Skill Tree'}
      </Button>
    </div>
  )
}

/** Keeps the room of the sentence, the buttons and a tree while the page loads.
 * @example <SkillTreePlaceholder />
 */
export function SkillTreePlaceholder() {
  return (
    <div aria-hidden="true" className="space-y-8">
      <div className="space-y-3">
        <div className="pointer-coarse:min-h-11 flex min-h-8 items-center">
          <Skeleton className="h-5 w-full max-w-md" />
        </div>
        <Skeleton className="pointer-coarse:h-11 pointer-coarse:max-lg:h-24 h-9 w-full max-w-md max-lg:h-20" />
      </div>
      <div className="grid gap-x-10 gap-y-8 [grid-template-columns:repeat(auto-fill,minmax(min(100%,17rem),1fr))]">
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
