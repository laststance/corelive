'use client'

import { X } from 'lucide-react'
import { type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'

import type {
  NodeXp,
  SkillNodeId,
  SkillNodeName,
  TodoId,
  TodoText,
} from '../lib/domain-types'

import { XpBadge } from './XpBadge'

/** A single todo that has been assigned to a skill node. */
interface AssignedTodo {
  /** The unique identifier of the todo. */
  id: TodoId
  /** The display text of the todo. */
  text: TodoText
}

/** Props for the NodePopover component. */
interface NodePopoverProps {
  /** Whether the popover is currently visible. */
  open: boolean
  /**
   * Called when the popover wants to change its open state
   * (e.g. click-outside closes it).
   */
  onOpenChange: (open: boolean) => void
  /** The skill node to display: id, name, and current accumulated XP. */
  node: { id: SkillNodeId; name: SkillNodeName; xp: NodeXp }
  /** Todos currently assigned to this node. */
  assignedTodos: AssignedTodo[]
  /**
   * Called with the todo's id when the user clicks the × button next to a row.
   * The parent is responsible for removing the assignment optimistically.
   */
  onUnassign: (todoId: TodoId) => void
  /** The trigger element the popover is anchored to (rendered via PopoverTrigger asChild). */
  children: ReactNode
}

/**
 * Popover anchored to a skill node, listing its assigned completed Todos.
 * Each row has a × button to unassign the todo (returns it to the pool).
 *
 * @param props - Component props.
 * @param props.open - Whether the popover is currently visible.
 * @param props.onOpenChange - Called when the popover wants to change its open state (e.g. click-outside).
 * @param props.node - The node to display: id, name, and current XP.
 * @param props.assignedTodos - Todos currently assigned to this node.
 * @param props.onUnassign - Called with the todoId when a user clicks the × next to a row.
 * @param props.children - The trigger element the popover is anchored to.
 * @returns A Radix Popover that, when open, shows node name, XpBadge, and the assigned todo list.
 *
 * @example
 * const [open, setOpen] = useState(false)
 *
 * <NodePopover
 *   open={open}
 *   onOpenChange={setOpen}
 *   node={{ id: 1, name: 'APIs', xp: 40 }}
 *   assignedTodos={[{ id: 10, text: 'Fix auth bug' }]}
 *   onUnassign={(id) => handleUnassign(id)}
 * >
 *   <button>Open node</button>
 * </NodePopover>
 */
export const NodePopover = function NodePopover({
  open,
  onOpenChange,
  node,
  assignedTodos,
  onUnassign,
  children,
}: NodePopoverProps) {
  const handleUnassignClick = (
    event: React.MouseEvent<HTMLButtonElement>,
  ): void => {
    const todoId = Number(event.currentTarget.dataset.todoId)
    if (Number.isInteger(todoId)) {
      onUnassign(todoId)
    }
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      {/* Portaled to <body>, outside the page wrapper: the attribute brings the --st-* colors along. */}
      <PopoverContent
        data-skill-tree="true"
        className="w-72 border-[var(--st-border-rune)] bg-[var(--st-bg-mid)] text-[var(--st-cream)]"
        align="center"
      >
        <div className="mb-3">
          <div className="text-sm font-medium text-[var(--st-gold)]">
            {node.name}
          </div>
          <div className="mt-1">
            <XpBadge xp={node.xp} />
          </div>
        </div>
        <div
          className="max-h-60 space-y-1 overflow-y-auto"
          role="list"
          aria-label="Assigned tasks"
        >
          {assignedTodos.length === 0 ? (
            <div className="py-4 text-center text-xs text-[var(--st-muted)]">
              No tasks assigned yet
            </div>
          ) : (
            assignedTodos.map((todo) => (
              <div
                key={todo.id}
                role="listitem"
                className="flex items-center justify-between gap-2 rounded-md bg-[var(--st-surface)] pl-2 pr-1"
              >
                <span className="truncate text-xs">{todo.text}</span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  // 44x44 tap target (Apple HIG min). The visible icon stays
                  // small (h-3 w-3) so the row doesn't look dominated by a
                  // giant X. `shrink-0` keeps the button from being squeezed
                  // when text is long.
                  // Hover bg uses --st-bg-mid (not --st-border-rune) so the
                  // cream X icon stays readable in parchment mode. In the
                  // ink-on-parchment palette, border-rune and cream are both
                  // dark earth tones (~1.18:1), which would make the icon
                  // invisible on hover. See styles.css for token values.
                  className="h-11 w-11 shrink-0 text-[var(--st-muted)] hover:bg-[var(--st-bg-mid)] hover:text-[var(--st-cream)]"
                  aria-label={`Unassign ${todo.text}`}
                  data-todo-id={todo.id}
                  onClick={handleUnassignClick}
                >
                  <X className="h-3 w-3" />
                </Button>
              </div>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
