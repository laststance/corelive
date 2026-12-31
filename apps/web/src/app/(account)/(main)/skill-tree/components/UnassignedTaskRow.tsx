'use client'

import { useDraggable } from '@dnd-kit/react'

import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'

import type { TodoId, TodoText } from '../lib/domain-types'

/** A completed task that belongs to no skill yet. */
export interface UnassignedTask {
  id: TodoId
  text: TodoText
}

/**
 * One unassigned task: a checkbox for assigning several, and a title that can be dragged onto a skill.
 * {@link UnassignedTasksPanel} renders one per task. Pressing the title without dragging checks it.
 * @param task - The completed task.
 * @param isChecked - Whether the task is part of the next assignment.
 * @param onCheckedChange - Reports the new state.
 * @example
 * <UnassignedTaskRow task={{ id: 42, text: 'Fix login bug' }} isChecked={false} onCheckedChange={toggle} />
 */
export function UnassignedTaskRow({
  task,
  isChecked,
  onCheckedChange,
}: {
  task: UnassignedTask
  isChecked: boolean
  onCheckedChange: (isChecked: boolean) => void
}) {
  // Skill nodes share this registry, so both kinds carry a prefix.
  const { ref, isDragging } = useDraggable({ id: `todo-${task.id}` })

  return (
    <li className="flex items-center gap-3 border-b">
      <Checkbox
        checked={isChecked}
        onCheckedChange={(checked) => onCheckedChange(checked === true)}
        aria-label={task.text}
        className="pointer-coarse:after:absolute pointer-coarse:after:-inset-[15px] relative"
      />
      <button
        ref={ref}
        type="button"
        aria-label={`Drag ${task.text} onto a skill`}
        title={task.text}
        onClick={() => onCheckedChange(!isChecked)}
        className={cn(
          'pointer-coarse:min-h-11 min-h-9 min-w-0 flex-1 cursor-grab touch-manipulation truncate rounded-sm text-left text-sm focus-visible:outline-2 focus-visible:outline-ring',
          isDragging && 'opacity-40',
        )}
      >
        {task.text}
      </button>
    </li>
  )
}
