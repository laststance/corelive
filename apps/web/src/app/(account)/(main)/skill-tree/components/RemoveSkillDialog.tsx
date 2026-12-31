'use client'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

import type { SkillNodeId, SkillNodeName } from '../lib/domain-types'

/** The skill that the question is about. It stays while the question fades away. */
export interface SkillRemoval {
  skill: { id: SkillNodeId; name: SkillNodeName; taskCount: number }
  /** Names of the skills that stand in it. */
  insideNames: SkillNodeName[]
  isAsking: boolean
}

/**
 * Asks before a skill goes that holds lines or other skills, and says what happens to them.
 * {@link SkillTreeView} mounts it once. After Cancel the focus is on the skill again.
 * @param removal - The skill, or null before the first question.
 * @param onClose - Ends the question, whatever the answer was.
 * @param onRemove - Removes the skill.
 * @example <RemoveSkillDialog removal={removal} onClose={close} onRemove={remove} />
 */
export function RemoveSkillDialog({
  removal,
  onClose,
  onRemove,
}: {
  removal: SkillRemoval | null
  onClose: () => void
  onRemove: (skill: SkillRemoval['skill']) => void
}) {
  return (
    <AlertDialog
      open={removal?.isAsking ?? false}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          // The list with its button closed when the question came.
          event.preventDefault()
          document
            .querySelector<HTMLElement>(
              `[data-node-id="${removal?.skill.id}"] button`,
            )
            ?.focus()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {removal?.skill.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {removal ? describeRemoval(removal) : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              if (removal) onRemove(removal.skill)
            }}
          >
            Remove skill
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Says what a removal does to the lines of a skill and to the skills inside it.
 * @example describeRemoval({ skill: { taskCount: 1 }, insideNames: ['Garden'] })
 * // => 'Its finished line goes back to the ones without a skill. It is not deleted. Garden then stands on its own.'
 */
function describeRemoval({
  skill: { taskCount },
  insideNames,
}: {
  skill: { taskCount: number }
  insideNames: readonly string[]
}): string {
  return [
    ...(taskCount === 1
      ? [
          'Its finished line goes back to the ones without a skill. It is not deleted.',
        ]
      : []),
    ...(taskCount > 1
      ? [
          `Its ${taskCount} finished lines go back to the ones without a skill. They are not deleted.`,
        ]
      : []),
    ...(insideNames.length > 0
      ? [
          `${new Intl.ListFormat('en').format(insideNames)} then ${insideNames.length === 1 ? 'stands on its' : 'stand on their'} own.`,
        ]
      : []),
  ].join(' ')
}
