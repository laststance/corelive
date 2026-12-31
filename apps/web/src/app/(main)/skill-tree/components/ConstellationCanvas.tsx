'use client'

import { useRef } from 'react'

import { useInitialEffect } from '@/hooks/use-initial-effect'
import { cn } from '@/lib/utils'

import type {
  EdgeFromNodeId,
  EdgeToNodeId,
  NodeEdgeId,
  SkillNodeId,
  TodoId,
} from '../lib/domain-types'
import type { AssignedTask } from '../lib/listAssignedTasks'

import { SkillNodeCircle, type CanvasNode } from './SkillNodeCircle'

interface CanvasEdge {
  id: NodeEdgeId
  fromNodeId: EdgeFromNodeId
  toNodeId: EdgeToNodeId
}

interface ConstellationCanvasProps {
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  openNodeId: SkillNodeId | null
  onOpenNodeChange: (nodeId: SkillNodeId | null) => void
  /** Tasks of the open skill. */
  openNodeTasks: AssignedTask[]
  onUnassign: (nodeId: SkillNodeId, todoId: TodoId) => void
  onRename: (node: CanvasNode) => void
  onRemove: (nodeId: SkillNodeId) => void
}

/**
 * Draws the skills and the lines between them across the space it gets.
 *
 * {@link SkillTreeView} renders it. Positions are percentages, so it follows the window without
 * measuring. Below 760×700px names would run into each other, so it keeps that size and scrolls;
 * the size is in rem, because the names grow with the browser's font size.
 * @param nodes - Skills with their position and task count.
 * @param edges - Connections between skills.
 * @param openNodeId - Skill whose task list is showing, if any.
 * @param onOpenNodeChange - Reports the skill to open, or null to close.
 * @param openNodeTasks - Tasks of the open skill.
 * @param onUnassign - Returns one task to the unassigned list.
 * @param onRename - Asks for another name of a skill.
 * @param onRemove - Removes a skill without tasks.
 * @example
 * <ConstellationCanvas nodes={nodes} edges={edges} openNodeId={null} onOpenNodeChange={setOpenNodeId} openNodeTasks={[]} onUnassign={unassign} onRename={rename} onRemove={remove} />
 */
export function ConstellationCanvas({
  nodes,
  edges,
  openNodeId,
  onOpenNodeChange,
  openNodeTasks,
  onUnassign,
  onRename,
  onRemove,
}: ConstellationCanvasProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const nodeById = new Map(nodes.map((node) => [node.id, node]))

  // A phone shows one part at a time, so start where the most work is.
  useInitialEffect(() => {
    const busiestNode = nodes.reduce<CanvasNode | null>(
      (busiest, node) =>
        node.taskCount > (busiest?.taskCount ?? 0) ? node : busiest,
      null,
    )
    const canvas = scrollRef.current
    const target = canvas?.querySelector(`[data-node-id="${busiestNode?.id}"]`)
    if (!canvas || !target) return
    const canvasBox = canvas.getBoundingClientRect()
    const targetBox = target.getBoundingClientRect()
    canvas.scrollBy(
      targetBox.x + targetBox.width / 2 - (canvasBox.x + canvasBox.width / 2),
      targetBox.y + targetBox.height / 2 - (canvasBox.y + canvasBox.height / 2),
    )
  })

  return (
    <div ref={scrollRef} className="h-full overflow-auto">
      <div className="relative h-full min-h-[43.75rem] min-w-[47.5rem]">
        {/* The margin keeps the outermost names inside the canvas. */}
        <div
          role="group"
          aria-label="Skills"
          className="absolute inset-x-10 bottom-14 top-6"
        >
          <svg
            aria-hidden="true"
            className="absolute inset-0 size-full overflow-visible"
          >
            {edges.map((edge) => {
              const from = nodeById.get(edge.fromNodeId)
              const to = nodeById.get(edge.toNodeId)
              if (!from || !to) return null
              const isStrong = from.taskCount > 0 && to.taskCount > 0
              return (
                <line
                  key={edge.id}
                  x1={`${from.x * 100}%`}
                  y1={`${from.y * 100}%`}
                  x2={`${to.x * 100}%`}
                  y2={`${to.y * 100}%`}
                  className={cn(
                    'stroke-border',
                    isStrong && 'stroke-muted-foreground/60',
                  )}
                  strokeWidth={isStrong ? 2 : 1.5}
                />
              )
            })}
          </svg>
          {nodes.map((node) => (
            <SkillNodeCircle
              key={node.id}
              node={node}
              isOpen={node.id === openNodeId}
              onOpenChange={(open) => onOpenNodeChange(open ? node.id : null)}
              assignedTasks={node.id === openNodeId ? openNodeTasks : []}
              onUnassign={(todoId) => onUnassign(node.id, todoId)}
              onRename={() => onRename(node)}
              onRemove={() => onRemove(node.id)}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
