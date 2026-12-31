'use client'

import { useDroppable } from '@dnd-kit/react'

import { cn } from '@/lib/utils'

import { describeAssignedCount } from '../lib/describeAssignedCount'
import type {
  NodeCoordinate,
  SkillNodeId,
  SkillNodeName,
  TodoId,
} from '../lib/domain-types'
import { getSkillWarmthColor } from '../lib/getSkillWarmthColor'
import type { AssignedTask } from '../lib/listAssignedTasks'

import { NodePopover } from './NodePopover'

/** A skill as the canvas draws it. */
export interface CanvasNode {
  id: SkillNodeId
  name: SkillNodeName
  /** Center, 0 to 1 across the canvas. */
  x: NodeCoordinate
  /** Center, 0 to 1 down the canvas. */
  y: NodeCoordinate
  taskCount: number
}

interface SkillNodeCircleProps {
  node: CanvasNode
  /** Whether this skill's task list is showing. */
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  /** Tasks for the list; only the open skill needs them. */
  assignedTasks: AssignedTask[]
  onUnassign: (todoId: TodoId) => void
  onRename: () => void
  onRemove: () => void
}

/**
 * One skill: a circle that warms with its assigned tasks, its name, and its task list on click.
 *
 * {@link ConstellationCanvas} places it in percent, so it never needs the window size. The 44px
 * button is also the drop target for a dragged task. The name sits on the page color because
 * connecting lines pass behind it.
 * @param node - The skill, its position and its task count.
 * @param isOpen - Whether the task list is showing.
 * @param onOpenChange - Opens or closes the task list.
 * @param assignedTasks - Tasks for the list.
 * @param onUnassign - Returns one task to the unassigned list.
 * @param onRename - Asks for another name.
 * @param onRemove - Removes the skill while it has no tasks.
 * @example
 * <SkillNodeCircle node={node} isOpen={false} onOpenChange={setOpen} assignedTasks={[]} onUnassign={unassign} onRename={rename} onRemove={remove} />
 */
export function SkillNodeCircle({
  node,
  isOpen,
  onOpenChange,
  assignedTasks,
  onUnassign,
  onRename,
  onRemove,
}: SkillNodeCircleProps) {
  // Todo ids share this registry, so both kinds carry a prefix.
  const { ref, isDropTarget } = useDroppable({ id: `node-${node.id}` })

  return (
    <div
      ref={ref}
      data-node-id={node.id}
      className="absolute size-11 -translate-x-1/2 -translate-y-1/2"
      style={{ left: `${node.x * 100}%`, top: `${node.y * 100}%` }}
    >
      <NodePopover
        open={isOpen}
        onOpenChange={onOpenChange}
        name={node.name}
        assignedTasks={assignedTasks}
        onUnassign={onUnassign}
        onRename={onRename}
        onRemove={onRemove}
      >
        <button
          type="button"
          aria-label={`${node.name}, ${describeAssignedCount(node.taskCount)}`}
          className="group/node relative flex size-11 cursor-pointer items-center justify-center rounded-full outline-none"
        >
          <span
            className={cn(
              'border-foreground/60 size-7 rounded-full border-2 group-focus-visible/node:outline-2 group-focus-visible/node:outline-offset-2 group-focus-visible/node:outline-ring motion-safe:transition-transform motion-safe:group-hover/node:scale-110 contrast-more:border-foreground',
              isDropTarget &&
                'ring-primary/30 border-primary ring-4 motion-safe:scale-125',
            )}
            style={{ backgroundColor: getSkillWarmthColor(node.taskCount) }}
          />
          {/* Five lines are the room above the next circle; the popover shows a longer name whole. */}
          <span className="wrap-anywhere absolute left-1/2 top-9 line-clamp-5 w-max max-w-20 -translate-x-1/2 text-center text-xs leading-tight text-foreground">
            {/* The background hugs each line, so a long name never covers its neighbor. */}
            <span className="rounded-sm bg-background box-decoration-clone px-0.5">
              {node.name}
            </span>
          </span>
        </button>
      </NodePopover>
    </div>
  )
}
