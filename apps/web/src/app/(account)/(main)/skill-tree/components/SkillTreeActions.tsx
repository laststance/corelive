import type { Ref } from 'react'

import { describeDayCount } from '@/app/(account)/(main)/home/_components/describeDayCount'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface SkillTreeActionsProps {
  /** Finished lines without a skill. */
  unsortedCount: number
  /** Whether there are lines and skills at all, so that adding by category means something. */
  canAddAll: boolean
  isAddingAll: boolean
  onAddAll: () => void
  /** Told when nothing is left to add; the button stays in its place and says so. */
  onNothingToAdd: () => void
  /** Whether the list of a skill is open. */
  isListOpen: boolean
  /** The id of the open panel with the lines, or null while it is closed. */
  panelId: string | null
  panelButtonRef: Ref<HTMLButtonElement>
  onPanelToggle: () => void
  addButtonRef: Ref<HTMLButtonElement>
  onAddSkill: () => void
}

/**
 * The buttons above the tree.
 *
 * {@link SkillTreeView} renders it. No button leaves while the page is in use, so nothing slides under
 * the pointer and the focus keeps its place.
 * @example <SkillTreeActions unsortedCount={128} canAddAll … />
 */
export function SkillTreeActions({
  unsortedCount,
  canAddAll,
  isAddingAll,
  onAddAll,
  onNothingToAdd,
  isListOpen,
  panelId,
  panelButtonRef,
  onPanelToggle,
  addButtonRef,
  onAddSkill,
}: SkillTreeActionsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        ref={panelButtonRef}
        type="button"
        variant="outline"
        className="aria-expanded:bg-accent"
        aria-expanded={panelId !== null}
        aria-controls={panelId ?? undefined}
        onClick={onPanelToggle}
      >
        {describeDayCount(unsortedCount)} without a skill
      </Button>
      <Button
        ref={addButtonRef}
        type="button"
        variant="outline"
        onClick={onAddSkill}
      >
        Add skill
      </Button>
      {canAddAll ? (
        <Button
          type="button"
          // One filled button at a time; the panel and the list of a skill have their own.
          variant={
            panelId !== null || isListOpen || unsortedCount === 0
              ? 'outline'
              : 'default'
          }
          aria-disabled={isAddingAll || unsortedCount === 0}
          className={cn(unsortedCount === 0 && 'text-muted-foreground')}
          onClick={() => {
            if (isAddingAll) return
            if (unsortedCount > 0) onAddAll()
            else onNothingToAdd()
          }}
        >
          {isAddingAll ? 'Adding…' : 'Add all by category'}
        </Button>
      ) : null}
    </div>
  )
}
