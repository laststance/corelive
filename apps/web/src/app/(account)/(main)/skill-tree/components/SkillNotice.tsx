import { useRef, useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'

import type { SkillNodeId } from '../lib/domain-types'

/** News about the last change, with a way back when there is one. */
export interface Notice {
  text: string
  /** What did not work, if a part of the change failed. */
  problem?: string
  /** Takes the change back; the button waits for it, so a double press is one undo. */
  onUndo?: () => Promise<unknown>
}

/** News of the page, with the place where they belong. */
export interface SkillTreeNotice extends Notice {
  /** The skill whose list was open for the change. */
  skillId?: SkillNodeId
  /** Whether it is the news of "Add all by category", which has its undo already. */
  isAboutAll?: boolean
}

/**
 * Says what became of the last change, next to the place where a person made it.
 *
 * {@link SkillTreeView} has one notice at a time and gives it to the place in front: the popover of a
 * skill, the panel, or the page. It is always in the page, so a screen reader hears a text that arrives.
 * @param notice - The news, or null.
 * @param children - What stands in the same place while there are no news, so nothing moves when they come.
 * @param addedAll - The way back for "Add all by category", which stays after other changes.
 * @example <SkillNotice notice={{ text: '2 lines added to Git.', onUndo: takeBack }} />
 */
export function SkillNotice({
  notice,
  addedAll = null,
  children,
}: {
  notice: Notice | null
  addedAll?: { onUndo: () => Promise<unknown> } | null
  children?: ReactNode
}) {
  const statusRef = useRef<HTMLParagraphElement>(null)
  /** Which undo is on its way; a second press would send it again. */
  const [undoing, setUndoing] = useState<'last' | 'all' | null>(null)
  const undo = (which: 'last' | 'all', send?: () => Promise<unknown>): void => {
    if (undoing !== null || !send) return
    setUndoing(which)
    void send().finally(() => setUndoing(null))
    // The button goes away with its news; the next news arrive in the same place.
    statusRef.current?.focus()
  }
  return (
    <div className="type-small pointer-coarse:min-h-11 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
      {notice === null ? children : null}
      <p
        ref={statusRef}
        role="status"
        tabIndex={-1}
        className="wrap-anywhere outline-none"
      >
        {notice ? <span>{notice.text}</span> : null}
        {notice?.problem ? (
          <span className="text-destructive"> {notice.problem}</span>
        ) : null}
      </p>
      {notice?.onUndo ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="text-foreground"
          aria-disabled={undoing !== null}
          onClick={() => undo('last', notice.onUndo)}
        >
          {undoing === 'last' ? 'Undoing…' : 'Undo'}
        </Button>
      ) : null}
      {addedAll ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="text-foreground"
          aria-disabled={undoing !== null}
          onClick={() => undo('all', addedAll.onUndo)}
        >
          {undoing === 'all' ? 'Undoing…' : 'Undo add all'}
        </Button>
      ) : null}
    </div>
  )
}
