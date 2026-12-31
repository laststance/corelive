'use client'

import { X } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useInitialEffect } from '@/hooks/use-initial-effect'

import type { SkillNodeId, SkillNodeName, TodoId } from '../lib/domain-types'

import { UnassignedTaskRow, type UnassignedTask } from './UnassignedTaskRow'

interface UnassignedTasksPanelProps {
  /** Element id, so the button that opens the panel can point at it. */
  id: string
  tasks: UnassignedTask[]
  skills: { id: SkillNodeId; name: SkillNodeName }[]
  /** Whether a task is being dragged; Escape then cancels the drag, not the panel. */
  isDragging: boolean
  /** Assigns the tasks in order and resolves with the ones that succeeded. */
  onAssign: (nodeId: SkillNodeId, todoIds: TodoId[]) => Promise<TodoId[]>
  onClose: () => void
}

/**
 * Side panel with every unassigned task: search, check several, and assign them to a skill.
 *
 * {@link SkillTreeView} mounts it while open. It has no backdrop, so tasks can also be dragged onto
 * the tree. On a phone it covers the tree and the skill select does the same job.
 * @param id - Element id for the opening button.
 * @param tasks - Completed tasks without a skill.
 * @param skills - Skills to choose from.
 * @param isDragging - Whether a drag is running.
 * @param onAssign - Assigns the checked tasks.
 * @param onClose - Closes the panel and returns focus to its button.
 * @example
 * <UnassignedTasksPanel id="tasks" tasks={tasks} skills={skills} isDragging={false} onAssign={assign} onClose={close} />
 */
export function UnassignedTasksPanel({
  id,
  tasks,
  skills,
  isDragging,
  onAssign,
  onClose,
}: UnassignedTasksPanelProps) {
  const headingId = useId()
  const panelRef = useRef<HTMLElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [searchText, setSearchText] = useState('')
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<TodoId>>(new Set())
  const [skillId, setSkillId] = useState('')
  const [isAssigning, setIsAssigning] = useState(false)
  const [notice, setNotice] = useState('')

  useInitialEffect(() => {
    // Focusing the field on a touch screen would open the keyboard over the list.
    const isTouch = window.matchMedia('(pointer: coarse)').matches
    ;(isTouch ? panelRef : searchRef).current?.focus()
  })

  const query = searchText.trim().toLowerCase()
  const matchingTasks = tasks.filter(({ text }) =>
    text.toLowerCase().includes(query),
  )
  // A checked task can leave the list by another way, such as a drag.
  const checkedTasks = tasks.filter((task) => checkedIds.has(task.id))
  const sortedSkills = [...skills].sort((left, right) =>
    left.name.localeCompare(right.name),
  )
  // The chosen skill can be removed while the panel is open.
  const skill = skills.find(({ id }) => String(id) === skillId)
  const canAssign =
    checkedTasks.length > 0 && skill !== undefined && !isAssigning

  const handleCheckedChange = (todoId: TodoId, isChecked: boolean): void => {
    setCheckedIds((current) => {
      const next = new Set(current)
      if (isChecked) next.add(todoId)
      else next.delete(todoId)
      return next
    })
  }

  const handleAssign = async (): Promise<void> => {
    if (!canAssign || !skill) return
    setIsAssigning(true)
    setNotice('')
    const assignedIds = await onAssign(
      skill.id,
      checkedTasks.map((task) => task.id),
    )
    // Tasks that were not assigned stay checked for another try.
    setCheckedIds(
      (current) =>
        new Set([...current].filter((todoId) => !assignedIds.includes(todoId))),
    )
    setNotice(
      assignedIds.length > 0
        ? `${countTasks(assignedIds.length)} assigned to ${skill.name}.`
        : '',
    )
    setIsAssigning(false)
  }

  return (
    <aside
      ref={panelRef}
      id={id}
      tabIndex={-1}
      aria-labelledby={headingId}
      onKeyDown={(event) => {
        // An open skill select has already handled its own Escape.
        if (event.key !== 'Escape' || event.defaultPrevented || isDragging)
          return
        onClose()
      }}
      className="absolute inset-0 z-10 flex flex-col bg-background outline-none md:static md:w-96 md:shrink-0 md:border-l"
    >
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <h2 id={headingId} className="type-h3">
          Unassigned tasks
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="-mr-2"
          aria-label="Close unassigned tasks"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <div className="border-b px-4 pb-4 pt-2">
        <div className="space-y-3">
          <Input
            ref={searchRef}
            type="search"
            aria-label="Search unassigned tasks"
            placeholder="Search tasks"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
          <div className="flex gap-2">
            <Select value={skill ? skillId : ''} onValueChange={setSkillId}>
              <SelectTrigger aria-label="Assign to" className="min-w-0 flex-1">
                <SelectValue placeholder="Assign to…" />
              </SelectTrigger>
              <SelectContent>
                {sortedSkills.map(({ id, name }) => (
                  <SelectItem key={id} value={String(id)}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              // Stays focusable, so the keyboard position survives an assignment.
              aria-disabled={!canAssign}
              // Faded by its color, not its opacity: that would fade the focus ring too.
              className="aria-disabled:bg-primary/50 aria-disabled:cursor-not-allowed"
              onClick={() => void handleAssign()}
            >
              {isAssigning ? 'Assigning…' : getAssignLabel(checkedTasks.length)}
            </Button>
          </div>
        </div>
        {/* Always present, so screen readers announce the text when it arrives. */}
        <p
          role="status"
          className="type-small mt-2 text-muted-foreground empty:mt-0"
        >
          {notice}
        </p>
      </div>
      {matchingTasks.length > 0 ? (
        <ul
          aria-label="Unassigned tasks"
          // The block padding leaves room for the first row's focus ring.
          className="min-h-0 flex-1 scroll-p-1 overflow-y-auto px-4 py-1"
        >
          {matchingTasks.map((task) => (
            <UnassignedTaskRow
              key={task.id}
              task={task}
              isChecked={checkedIds.has(task.id)}
              onCheckedChange={(isChecked) =>
                handleCheckedChange(task.id, isChecked)
              }
            />
          ))}
        </ul>
      ) : (
        <p className="p-8 text-center text-sm text-muted-foreground">
          {tasks.length === 0
            ? 'Every task has a skill.'
            : 'No matching tasks.'}
        </p>
      )}
    </aside>
  )
}

/**
 * Counts tasks in words for the button and the notice.
 * @example countTasks(1) // => '1 task'
 */
function countTasks(count: number): string {
  return `${count} task${count === 1 ? '' : 's'}`
}

/**
 * Names the assign button after what it will do.
 * @example getAssignLabel(3) // => 'Assign 3 tasks'
 */
function getAssignLabel(checkedCount: number): string {
  return checkedCount === 0 ? 'Assign' : `Assign ${countTasks(checkedCount)}`
}
