'use client'

import { X } from 'lucide-react'
import { useId, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { useIsMobile } from '@/hooks/use-mobile'

import { describeAssignedCount } from '../lib/describeAssignedCount'
import type { SkillNodeName, TodoId } from '../lib/domain-types'
import type { AssignedTask } from '../lib/listAssignedTasks'

interface NodePopoverProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Skill name, shown as the heading. */
  name: SkillNodeName
  assignedTasks: AssignedTask[]
  /** Returns one task to the unassigned list. */
  onUnassign: (todoId: TodoId) => void
  onRename: () => void
  /** Removes the skill; offered only while it has no tasks. */
  onRemove: () => void
  /** The skill's button; the list opens beside it and focus returns to it. */
  children: ReactNode
}

/**
 * Lists the tasks assigned to one skill beside its circle, and renames or removes the skill.
 *
 * {@link SkillNodeCircle} wraps its button with it. A task whose source was deleted has no remove
 * button: the server cannot put it back into the unassigned list.
 * @example
 * <NodePopover open={isOpen} onOpenChange={setOpen} name="Git" assignedTasks={tasks} onUnassign={unassign} onRename={rename} onRemove={remove}>
 *   <button>Git</button>
 * </NodePopover>
 */
export function NodePopover({
  open,
  onOpenChange,
  name,
  assignedTasks,
  onUnassign,
  onRename,
  onRemove,
  children,
}: NodePopoverProps) {
  const headingId = useId()
  const isMobile = useIsMobile()

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        aria-labelledby={headingId}
        // A phone has no room beside the circle.
        side={isMobile ? 'bottom' : 'right'}
        sideOffset={8}
        collisionPadding={16}
        className="max-h-(--radix-popover-content-available-height) overflow-y-auto"
      >
        <h2 id={headingId} className="wrap-anywhere text-sm font-medium">
          {name}
        </h2>
        <p className="type-small text-muted-foreground">
          {describeAssignedCount(assignedTasks.length)}
        </p>
        {assignedTasks.length > 0 ? (
          <ul
            aria-label="Assigned tasks"
            className="-mr-2 mt-3 max-h-60 divide-y overflow-y-auto pr-2"
          >
            {assignedTasks.map(({ id, removableTodoId, text }) => (
              <li key={id} className="flex min-h-9 items-center gap-2">
                <span title={text} className="min-w-0 flex-1 truncate text-sm">
                  {text}
                </span>
                {removableTodoId !== null ? (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="shrink-0 text-muted-foreground"
                    aria-label={`Unassign ${text}`}
                    title="Unassign"
                    onClick={() => onUnassign(removableTodoId)}
                  >
                    <X />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mt-3 flex gap-2 border-t pt-3">
          <Button type="button" variant="outline" size="sm" onClick={onRename}>
            Rename
          </Button>
          {assignedTasks.length === 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRemove}
            >
              Remove
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
