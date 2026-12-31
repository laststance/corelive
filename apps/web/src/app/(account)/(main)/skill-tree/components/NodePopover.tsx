'use client'

import { ArrowRightLeft, X } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'

import { describeDayCount } from '@/app/(account)/(main)/home/_components/describeDayCount'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { getLocalDay } from '@/lib/getLocalDay'
import { cn } from '@/lib/utils'

import { describeAssignedCount } from '../lib/describeAssignedCount'
import type { SkillNodeId, SkillNodeName, TodoId } from '../lib/domain-types'
import type { AssignedTask } from '../lib/listAssignedTasks'
import { useRowChecks } from '../useRowChecks'

import { SkillMenu, type MenuSkill } from './SkillMenu'
import { SkillNotice, type Notice } from './SkillNotice'

/** A mouse sees the two buttons of a row on that row only; the checkbox does both jobs for many. */
const ROW_BUTTON_CLASS =
  '[@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0 group-hover/row:pointer-events-auto group-hover/row:opacity-100 group-focus-within/row:pointer-events-auto group-focus-within/row:opacity-100 data-[state=open]:pointer-events-auto data-[state=open]:opacity-100'

interface NodePopoverProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Skill name, shown as the heading. */
  name: SkillNodeName
  assignedTasks: AssignedTask[]
  /** Takes one line out of the skill. */
  onUnassign: (todoId: TodoId) => void
  /** Takes the checked lines out; without it, lines cannot be checked. */
  onTakeOutMany?: (todoIds: TodoId[]) => void
  onRename: () => void
  /** Puts the skill into another one. */
  onMoveSkill?: () => void
  /** Removes the skill, after a question when it holds lines. */
  onRemove: () => void
  /** All skills; with {@link NodePopoverProps.onMove} lines can go to another one. */
  skills?: MenuSkill[]
  onMove?: (tasks: AssignedTask[], nodeId: SkillNodeId) => void
  /** Asks for a new skill that gets these lines. The checks stay until it is there. */
  onMoveToNew?: (tasks: AssignedTask[]) => void
  /** News about the last change in here. */
  notice?: Notice | null
  /** Lines in the skills inside it, which the row outside counts too. */
  belowCount?: number
  /** Opens the lines without a skill, with this skill chosen. */
  onAddLines?: () => void
  /** The skill's button; the list opens beside it and focus returns to it. */
  children: ReactNode
}

/**
 * Lists what a skill holds, and takes lines out, moves them, renames, moves or removes the skill.
 *
 * {@link SkillNodeCircle} wraps its button with it. A task whose source is gone has no way out of the
 * skills, because nothing else remembers it; it can only move.
 * @example
 * <NodePopover open name="Git" assignedTasks={tasks} onOpenChange={setOpen} onUnassign={takeOut} onRename={rename} onRemove={remove}><button>Git</button></NodePopover>
 */
export function NodePopover({
  open,
  onOpenChange,
  name,
  assignedTasks,
  onUnassign,
  onTakeOutMany,
  onRename,
  onMoveSkill,
  onRemove,
  skills = [],
  onMove,
  onMoveToNew,
  notice = null,
  belowCount = 0,
  onAddLines,
  children,
}: NodePopoverProps) {
  const headingId = useId()
  const allId = useId()
  // With the sidebar open, a window below this width has no room beside a skill.
  const isNarrow = useMediaQuery('(max-width: 1023px)')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  /** The row and the button in it that were pressed; the same button of the next row takes their place. */
  const pressed = useRef({ row: 0, button: 0 })
  /** Stays while the list is closed, so a press beside it throws nothing away. */
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(new Set())
  const checkedTasks = assignedTasks.filter(({ id }) => checkedIds.has(id))
  const canMove =
    onMove !== undefined &&
    (onMoveToNew !== undefined || skills.some(({ isHere }) => !isHere))
  // The question of removal is only honest when every line has another place to go.
  const canRemove = assignedTasks.every(
    ({ removableTodoId }) => removableTodoId !== null,
  )
  const { listProps, checkRow } = useRowChecks(
    assignedTasks,
    (tasks, isChecked) =>
      setCheckedIds((current) => {
        const next = new Set(current)
        for (const { id } of tasks)
          if (isChecked) next.add(id)
          else next.delete(id)
        return next
      }),
  )

  useUpdateEffect(() => {
    // The pressed button left with its row, and the browser gave the focus to the page.
    if (!open || document.activeElement !== document.body) return
    const rows = listRef.current?.querySelectorAll('li') ?? []
    const row = rows[Math.min(pressed.current.row, rows.length - 1)]
    const next =
      row?.querySelectorAll('button')[pressed.current.button] ??
      headingRef.current
    next?.focus()
  }, [assignedTasks.length])

  /** Changes the checked lines; the first row that is left then takes the focus. */
  const changeChecked = (change: () => void): void => {
    const row = assignedTasks.findIndex(({ id }) => checkedIds.has(id))
    pressed.current = { row, button: 0 }
    change()
    setCheckedIds(new Set())
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        aria-labelledby={headingId}
        align="start"
        side={isNarrow ? 'bottom' : 'right'}
        sideOffset={8}
        collisionPadding={16}
        className="max-h-(--radix-popover-content-available-height) relative flex w-[min(24rem,calc(100vw-2rem))] flex-col overflow-y-auto p-0"
      >
        <div className="shrink-0 px-4 pb-3 pt-4">
          <h2
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            className="wrap-anywhere pr-8 text-base font-medium outline-none"
          >
            {name}
          </h2>
          <SkillNotice notice={notice}>
            <p>{describeAssignedCount(assignedTasks.length)}</p>
          </SkillNotice>
          {belowCount > 0 ? (
            <p className="type-small text-muted-foreground">
              {describeAssignedCount(belowCount)} in the skills inside it
            </p>
          ) : null}
        </div>
        {/* Before the list, so that they are not a hundred stops away. */}
        <div className="shrink-0 space-y-2 px-4 pb-4">
          {checkedTasks.length > 0 ? (
            <div
              // A new element for each set of buttons, so the focus does not slide to a button that nobody chose.
              key="checked"
              className="flex flex-wrap gap-2 max-sm:[&>button]:px-2.5"
            >
              {canMove ? (
                <SkillMenu
                  skills={skills}
                  onNewSkill={
                    onMoveToNew && ((): void => onMoveToNew(checkedTasks))
                  }
                  onSelect={(skillId) =>
                    changeChecked(() => onMove(checkedTasks, skillId))
                  }
                >
                  <Button
                    type="button"
                    size="sm"
                    aria-label={`Move ${describeDayCount(checkedTasks.length)} to another skill`}
                  >
                    Move {checkedTasks.length} to…
                  </Button>
                </SkillMenu>
              ) : null}
              {onTakeOutMany &&
              checkedTasks.every((task) => task.removableTodoId !== null) ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Take ${describeDayCount(checkedTasks.length)} out of ${name}`}
                  onClick={() =>
                    changeChecked(() =>
                      onTakeOutMany(
                        checkedTasks
                          .map((task) => task.removableTodoId)
                          .filter((todoId) => todoId !== null),
                      ),
                    )
                  }
                >
                  Take out {checkedTasks.length}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCheckedIds(new Set())
                  headingRef.current?.focus()
                }}
              >
                Uncheck all
              </Button>
            </div>
          ) : (
            <div
              key="skill"
              className="flex flex-wrap gap-2 max-sm:[&>button]:px-2.5"
            >
              {onAddLines ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onAddLines}
                >
                  Add lines
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onRename}
              >
                Rename
              </Button>
              {onMoveSkill ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Move ${name}`}
                  onClick={onMoveSkill}
                >
                  Move
                </Button>
              ) : null}
              {canRemove ? (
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
          )}
          {canRemove ? null : (
            <p className="type-small text-muted-foreground">
              A line that has no cross, when you point at it, is only in this
              skill. Move it to another one before you remove the skill.
            </p>
          )}
        </div>
        {/* On a phone little room is left beside the list to press. */}
        {isNarrow ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute right-2 top-2 size-8 text-muted-foreground"
            aria-label={`Close ${name}`}
            onClick={() => onOpenChange(false)}
          >
            <X />
          </Button>
        ) : null}
        {onTakeOutMany && assignedTasks.length > 1 ? (
          <div className="pointer-coarse:min-h-11 mx-4 flex min-h-9 shrink-0 items-center gap-3 border-t">
            <Checkbox
              id={allId}
              checked={
                checkedTasks.length === assignedTasks.length ||
                (checkedTasks.length > 0 && 'indeterminate')
              }
              onCheckedChange={(value) =>
                setCheckedIds(
                  new Set(
                    value === true ? assignedTasks.map(({ id }) => id) : [],
                  ),
                )
              }
              className="pointer-coarse:after:absolute pointer-coarse:after:-inset-[15px] relative"
            />
            <label htmlFor={allId} className="type-small flex-1 py-2">
              Check all {assignedTasks.length.toLocaleString('en-US')}
            </label>
          </div>
        ) : null}
        {assignedTasks.length > 0 ? (
          <ul
            ref={listRef}
            aria-label={`Finished lines in ${name}`}
            {...listProps}
            className="min-h-32 scroll-p-1 divide-y overflow-y-auto border-t px-4"
          >
            {assignedTasks.map((task, index) => (
              <li
                key={task.id}
                className="group/row flex min-h-10 items-start gap-1 py-1.5"
                onClickCapture={({ target, currentTarget }) => {
                  if (!(target instanceof Element)) return
                  const buttons = [...currentTarget.querySelectorAll('button')]
                  const button = buttons.findIndex((candidate) =>
                    candidate.contains(target),
                  )
                  pressed.current = { row: index, button: Math.max(button, 0) }
                }}
              >
                {onTakeOutMany ? (
                  <Checkbox
                    id={`${allId}-${task.id}`}
                    checked={checkedIds.has(task.id)}
                    onCheckedChange={(value) => checkRow(index, value === true)}
                    aria-label={task.text}
                    aria-describedby={`${allId}-${task.id}-day`}
                    className="pointer-coarse:after:absolute pointer-coarse:after:-inset-[15px] relative mr-2 mt-1.5"
                  />
                ) : null}
                <label
                  htmlFor={onTakeOutMany ? `${allId}-${task.id}` : undefined}
                  className="min-w-0 flex-1 select-none py-1 text-sm"
                >
                  <span className="wrap-anywhere">{task.text}</span>
                  {task.completedAt ? (
                    <span
                      id={`${allId}-${task.id}-day`}
                      className="type-small block text-muted-foreground"
                    >
                      {formatCalendarDay(getLocalDay(task.completedAt))}
                    </span>
                  ) : null}
                </label>
                {canMove ? (
                  <SkillMenu
                    skills={skills}
                    onNewSkill={
                      onMoveToNew && ((): void => onMoveToNew([task]))
                    }
                    onSelect={(skillId) => onMove([task], skillId)}
                  >
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className={cn(
                        'size-8 shrink-0 text-muted-foreground',
                        ROW_BUTTON_CLASS,
                      )}
                      aria-label={`Move ${task.text} to another skill`}
                      title="Move to another skill"
                    >
                      <ArrowRightLeft />
                    </Button>
                  </SkillMenu>
                ) : null}
                {task.removableTodoId !== null ? (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className={cn(
                      'size-8 shrink-0 text-muted-foreground',
                      ROW_BUTTON_CLASS,
                    )}
                    aria-label={`Take ${task.text} out of ${name}`}
                    title="Take out of this skill"
                    onClick={() => onUnassign(task.removableTodoId!)}
                  >
                    <X />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
