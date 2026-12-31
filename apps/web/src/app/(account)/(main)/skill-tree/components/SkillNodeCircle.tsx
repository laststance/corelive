'use client'

import { useDroppable } from '@dnd-kit/react'
import { ChevronRight } from 'lucide-react'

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
import type { MenuSkill } from './SkillMenu'
import type { Notice } from './SkillNotice'

export interface CanvasNode {
  id: SkillNodeId
  name: SkillNodeName
  /** Place in the stored tree, 0 to 1. The page lists skills in groups and does not read it. */
  x: NodeCoordinate
  y: NodeCoordinate
  taskCount: number
  /** Lines of the skills below it; the row counts them too, like the sidebar does for categories. */
  belowCount?: number
}

interface SkillNodeCircleProps {
  node: CanvasNode
  /** Whether the skill stands at the top of its group, which makes it larger. */
  isTop?: boolean
  /** Whether this skill's list is showing. */
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  /** Lines for the list; only the open skill needs them. */
  assignedTasks: AssignedTask[]
  onUnassign: (todoId: TodoId) => void
  onRename: () => void
  onRemove: () => void
  skills?: MenuSkill[]
  onMove?: (tasks: AssignedTask[], nodeId: SkillNodeId) => void
  onMoveToNew?: (tasks: AssignedTask[]) => void
  onTakeOutMany?: (todoIds: TodoId[]) => void
  onMoveSkill?: () => void
  notice?: Notice | null
  onAddLines?: () => void
}

/**
 * One skill of the tree: a circle that gets a warmer color with every step, its name and its number.
 *
 * The whole row takes a dropped line and opens the list of the skill. {@link SkillTreeView} renders it
 * into {@link SkillGroups}.
 * @example
 * <SkillNodeCircle node={skill} isOpen={false} onOpenChange={setOpen} assignedTasks={[]} onUnassign={takeOut} onRename={rename} onRemove={remove} />
 */
export function SkillNodeCircle({
  node,
  isTop = false,
  isOpen,
  onOpenChange,
  assignedTasks,
  onUnassign,
  onRename,
  onRemove,
  skills,
  onMove,
  onMoveToNew,
  onTakeOutMany,
  onMoveSkill,
  notice,
  onAddLines,
}: SkillNodeCircleProps) {
  const count = node.taskCount + (node.belowCount ?? 0)
  // Todo ids share this registry, so both kinds carry a prefix.
  const { ref, isDropTarget } = useDroppable({ id: `node-${node.id}` })

  return (
    <div ref={ref} data-node-id={node.id} className="scroll-m-8">
      <NodePopover
        open={isOpen}
        onOpenChange={onOpenChange}
        name={node.name}
        assignedTasks={assignedTasks}
        onUnassign={onUnassign}
        onRename={onRename}
        onRemove={onRemove}
        skills={skills}
        onMove={onMove}
        onMoveToNew={onMoveToNew}
        onTakeOutMany={onTakeOutMany}
        onMoveSkill={onMoveSkill}
        notice={notice}
        belowCount={node.belowCount}
        onAddLines={onAddLines}
      >
        <button
          type="button"
          aria-label={`${node.name}, ${describeAssignedCount(count)}`}
          className={cn(
            'pointer-coarse:min-h-11 flex min-h-10 w-full cursor-pointer items-start gap-3 rounded-md px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition-colors',
            // The circle stays in the first line of a long name, where the branch meets it.
            isTop ? 'pointer-coarse:py-1.5 py-1' : 'pointer-coarse:py-3 py-2.5',
            isDropTarget
              ? 'bg-accent text-accent-foreground ring-2 ring-primary'
              : 'hover:bg-accent hover:text-accent-foreground data-[state=open]:bg-accent',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'border-foreground/60 shrink-0 rounded-full border-2 contrast-more:border-foreground',
              isTop ? 'size-8' : 'mx-1 size-5',
            )}
            style={{ backgroundColor: getSkillWarmthColor(count) }}
          />
          <span
            className={cn(
              'wrap-anywhere min-w-0 flex-1',
              isTop ? 'mt-1 text-base font-medium' : 'text-sm',
            )}
          >
            {node.name}
          </span>
          <span
            aria-hidden="true"
            className={cn(
              'shrink-0 font-mono text-sm tabular-nums',
              isTop && 'mt-1.5',
              count === 0 && 'text-muted-foreground',
            )}
          >
            {count.toLocaleString('en-US')}
          </span>
          {/* Shows that the row opens. */}
          <ChevronRight
            aria-hidden="true"
            className={cn(
              'size-4 shrink-0 text-muted-foreground',
              isTop ? 'mt-2' : 'mt-0.5',
            )}
          />
        </button>
      </NodePopover>
    </div>
  )
}
