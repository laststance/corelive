'use client'

/**
 * Shows the task under the pointer while it is dragged onto a skill.
 * {@link SkillTreeView} renders it inside `<DragOverlay>`.
 * @param text - Title of the dragged task.
 * @example <DragOverlayCard text="Fix login bug" />
 */
export function DragOverlayCard({ text }: { text: string }) {
  return (
    <div className="pointer-events-none max-w-64 truncate rounded-md border border-primary bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
      {text}
    </div>
  )
}
