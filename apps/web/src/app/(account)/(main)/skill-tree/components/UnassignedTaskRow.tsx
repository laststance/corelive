'use client'

import { useDraggable } from '@dnd-kit/react'
import { useId } from 'react'

import { Checkbox } from '@/components/ui/checkbox'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { getLocalDay } from '@/lib/getLocalDay'
import { cn } from '@/lib/utils'

import { getCompletedId } from '../lib/lineKey'
import type { UnsortedItem } from '../useUnsortedLines'

/**
 * One finished line without a skill: a checkbox, its words, its day and its category.
 *
 * A press on the words checks it, and a mouse can drag them onto a skill. The words are the label of the
 * checkbox, so the keyboard stops once for each line. {@link UnassignedTasksPanel} lists the rows.
 * @param task - The line.
 * @param canDrag - Whether a skill to drag to is in view.
 * @param isChecked - Whether it is among the ones to add.
 * @param onCheckedChange - Reports a press.
 * @example <UnassignedTaskRow task={task} isChecked={false} onCheckedChange={check} />
 */
export function UnassignedTaskRow({
  task,
  canDrag = true,
  isChecked,
  onCheckedChange,
}: {
  task: UnsortedItem
  canDrag?: boolean
  isChecked: boolean
  onCheckedChange: (isChecked: boolean) => void
}) {
  const checkboxId = useId()
  const detailsId = useId()
  // Skill nodes share this registry, so both kinds carry a prefix.
  const { ref, isDragging } = useDraggable({
    id: `todo-${task.id}`,
    disabled: !canDrag,
  })
  // A task from the old web list has no day and no category here.
  const details =
    getCompletedId(task.id) === null
      ? ['From the old web list']
      : [
          task.completedAt
            ? formatCalendarDay(getLocalDay(task.completedAt))
            : null,
          task.category,
        ].filter(Boolean)

  return (
    <li className="flex items-start gap-3 border-b">
      <Checkbox
        id={checkboxId}
        checked={isChecked}
        onCheckedChange={(checked) => onCheckedChange(checked === true)}
        aria-label={task.text}
        // Many lines have the same words.
        aria-describedby={detailsId}
        className="pointer-coarse:after:absolute pointer-coarse:after:-inset-[15px] relative mt-2.5"
      />
      <label
        ref={ref}
        htmlFor={checkboxId}
        className={cn(
          'pointer-coarse:min-h-11 flex min-h-9 min-w-0 flex-1 touch-manipulation select-none flex-col justify-center py-2 text-sm',
          canDrag ? 'cursor-grab' : 'cursor-pointer',
          isDragging && 'opacity-40',
        )}
      >
        <span className="wrap-anywhere">{task.text}</span>
        {details.length > 0 ? (
          <span
            id={detailsId}
            className="type-small truncate text-muted-foreground"
          >
            {details.join(' · ')}
          </span>
        ) : null}
      </label>
    </li>
  )
}
