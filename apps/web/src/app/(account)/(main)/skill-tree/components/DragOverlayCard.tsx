'use client'

import { useDragOperation } from '@dnd-kit/react'

/**
 * Follows the pointer while a finished line is dragged, and names the skill below it.
 *
 * It stands below and beside the pointer, so it never covers the skill that a person aims at.
 * {@link SkillTreeView} renders it inside dnd-kit's overlay.
 * @param text - The dragged line.
 * @param getSkillName - Finds the name for the id of a drop target.
 * @example <DragOverlayCard text="Swim ten lanes" getSkillName={getSkillName} />
 */
export function DragOverlayCard({
  text,
  getSkillName,
}: {
  text: string
  getSkillName: (dropId: string | number | undefined) => string | undefined
}) {
  const { target } = useDragOperation()
  const skillName = getSkillName(target?.id)

  return (
    <div className="pointer-events-none w-max max-w-64 translate-x-6 translate-y-8 rounded-md border border-primary bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
      <p className="truncate">{text}</p>
      {skillName ? <p className="truncate font-medium">→ {skillName}</p> : null}
    </div>
  )
}
