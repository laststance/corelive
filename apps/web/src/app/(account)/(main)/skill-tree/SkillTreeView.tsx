'use client'

import { Accessibility } from '@dnd-kit/dom'
import {
  DragDropProvider,
  DragOverlay,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/react'
import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { describeDayCount } from '@/app/(account)/(main)/home/_components/describeDayCount'
import { MacDownloadLink } from '@/components/MacDownloadLink'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { skillTreeSensors } from '@/lib/dnd-kit-sensors'
import { isServerFailure } from '@/lib/orpc/isServerFailure'

import { DragOverlayCard } from './components/DragOverlayCard'
import { NoSkills } from './components/NoSkills'
import {
  RemoveSkillDialog,
  type SkillRemoval,
} from './components/RemoveSkillDialog'
import { SkillColorKey } from './components/SkillColorKey'
import { SkillGroups } from './components/SkillGroups'
import { SkillNameDialog } from './components/SkillNameDialog'
import { SkillNodeCircle } from './components/SkillNodeCircle'
import { SkillNotice, type SkillTreeNotice } from './components/SkillNotice'
import { SkillTreeActions } from './components/SkillTreeActions'
import {
  SkillTreeFailure,
  SkillTreeFrame,
  SkillTreePlaceholder,
} from './components/SkillTreeFrame'
import { UnassignedTasksPanel } from './components/UnassignedTasksPanel'
import { buildSkillTreeCanvasData } from './lib/buildSkillTreeCanvasData'
import type { SkillNodeId, SkillNodeName, TodoId } from './lib/domain-types'
import { groupSkills, listSkills } from './lib/groupSkills'
import { listAssignedTasks, type AssignedTask } from './lib/listAssignedTasks'
import { buildInitialState, type OptimisticState } from './lib/optimistic'
import { useLineChanges } from './useLineChanges'
import { useSkillChanges } from './useSkillChanges'
import { useSkillTreeQueries } from './useSkillTreeQueries'
import { useLineSearch, type UnsortedItem } from './useUnsortedLines'

/** The open dialog about a skill, and which skill it is about. */
type SkillDialog =
  | {
      mode: 'add'
      /** Lines of a skill that go into the new one. */
      lines?: { fromId: SkillNodeId; tasks: AssignedTask[] }
    }
  | {
      mode: 'rename' | 'move'
      skill: {
        id: SkillNodeId
        name: SkillNodeName
        parentId: SkillNodeId | null
      }
    }

/**
 * The Skill Tree page: what a person finished, gathered under their own skills.
 *
 * {@link SkillTreePage} renders it after the sign-in check. Lines come from CoreLive for Mac, and tasks
 * from the old web to-do list. {@link useLineChanges} and {@link useSkillChanges} do the changes. The
 * page is as tall as the window; the tree and the panel scroll on their own.
 * @example <SkillTreeView />
 */
export const SkillTreeView = function SkillTreeView() {
  const isPanelOverTree = useMediaQuery('(max-width: 1023px)')
  const panelId = useId()
  const panelButtonRef = useRef<HTMLButtonElement>(null)
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const [dialog, setDialog] = useState<SkillDialog | null>(null)
  /** The skill that the question of removal is about. It stays while the question fades away. */
  const [removal, setRemoval] = useState<SkillRemoval | null>(null)
  const [isPanelOpen, setIsPanelOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [checked, setChecked] = useState<ReadonlyMap<TodoId, UnsortedItem>>(
    new Map(),
  )
  /** What was checked when it was added. After an undo it is checked again, most likely for another skill. */
  const lastAdded = useRef(new Map<TodoId, UnsortedItem>())
  const [chosenSkillId, setChosenSkillId] = useState<SkillNodeId | null>(null)
  /** News about the last change. With `skillId` it belongs into the list of that skill. */
  const [notice, setNotice] = useState<SkillTreeNotice | null>(null)
  const [activeDragId, setActiveDragId] = useState<TodoId | null>(null)
  const [openNodeId, setOpenNodeId] = useState<SkillNodeId | null>(null)

  const { tree, pool, isLoading, isError, error, refetch } =
    useSkillTreeQueries()
  const { lines, items, search } = useLineSearch(searchText, { tree, pool })

  const baseState = getInitialAssignmentState(
    tree?.nodes,
    pool && items.map(({ id }) => id),
  )

  const {
    optimisticState,
    assignTasks,
    takeOutTasks,
    moveTasks,
    sortAll,
    isSortingAll,
    addedAll,
  } = useLineChanges({
    tree,
    baseState,
    setNotice,
    onAnswered: (todoIds) => {
      for (const todoId of todoIds) {
        const item = checked.get(todoId)
        if (item) lastAdded.current.set(todoId, item)
        // It was not checked this time, so the undo of this change must not check it.
        else lastAdded.current.delete(todoId)
      }
      setChecked(
        (current) =>
          new Map([...current].filter(([todoId]) => !todoIds.includes(todoId))),
      )
    },
    onTakenBack: (todoIds) => {
      const items = todoIds.flatMap((todoId) => {
        const item = lastAdded.current.get(todoId)
        return item ? [[todoId, item] as const] : []
      })
      setChecked((current) => new Map([...current, ...items]))
    },
  })
  const {
    addSkill,
    renameSkill,
    moveSkill,
    removeSkill,
    startFromCategories,
    isStarting,
  } = useSkillChanges({
    tree,
    setNotice,
  })

  const { todoTextById, canvasNodes, canvasEdges, poolTodos, activeTodoText } =
    buildSkillTreeCanvasData(tree, items, optimisticState, activeDragId)
  const itemById = new Map(items.map((item) => [item.id, item]))
  const unsorted = poolTodos.map((task) => ({
    ...itemById.get(task.id),
    ...task,
  }))
  // The server counts lines that are not loaded; the difference is what just moved.
  const unsortedCount = Math.max(
    lines.total +
      (pool?.length ?? 0) +
      poolTodos.length -
      baseState.unassignedTodoIds.length,
    0,
  )
  // A checked line can get a skill by another way: a drag, "Add all by category", another tab.
  const assignedKeys = new Set(
    Object.values(optimisticState.assignmentsByNode).flatMap((assignments) =>
      assignments.map(({ todoId }) => todoId),
    ),
  )
  const checkedUnsorted = new Map(
    [...checked].filter(([todoId]) => !assignedKeys.has(todoId)),
  )
  const openNode = tree?.nodes.find((node) => node.id === openNodeId)
  const getSkillsInside = (nodeId: SkillNodeId) =>
    canvasNodes.filter(({ id }) =>
      canvasEdges.some(
        ({ fromNodeId, toNodeId }) => fromNodeId === nodeId && toNodeId === id,
      ),
    )
  const getSkillName = (nodeId: SkillNodeId | null): SkillNodeName =>
    canvasNodes.find(({ id }) => id === nodeId)?.name ?? 'the skill'

  const getParentId = (nodeId: SkillNodeId): SkillNodeId | null =>
    canvasEdges.find(({ toNodeId }) => toNodeId === nodeId)?.fromNodeId ?? null

  /** Saves what was typed or chosen in {@link SkillNameDialog}.
   * @example await saveDialog('Cooking', null)
   */
  const saveDialog = async (
    name: SkillNodeName,
    parentId: SkillNodeId | null,
  ): Promise<void> => {
    if (dialog?.mode === 'rename') return renameSkill(dialog.skill, name)
    if (dialog?.mode === 'move') return moveSkill(dialog.skill, parentId)
    const addedId = await addSkill(name, parentId)
    if (addedId === null) return
    if (dialog?.mode === 'add' && dialog.lines)
      moveTasks(dialog.lines.fromId, dialog.lines.tasks, { id: addedId, name })
    // The panel can ask for a new skill, and then the checked lines are meant for it.
    if (isPanelOpen) setChosenSkillId(addedId)
    // It can stand below the edge of a long tree.
    requestAnimationFrame(() =>
      document
        .querySelector(`[data-node-id="${addedId}"]`)
        ?.scrollIntoView({ block: 'nearest' }),
    )
  }

  /** Removes a skill and gives the focus a place, because the circle that was pressed is gone.
   * @example await handleRemove(3, true)
   */
  const handleRemove = async (
    nodeId: SkillNodeId,
    takeOutLines: boolean,
  ): Promise<void> => {
    const pressedButton = document.activeElement
    const isRemoved = await removeSkill(nodeId, takeOutLines)
    if (!isRemoved) return
    setOpenNodeId((current) => (current === nodeId ? null : current))
    // Someone who went on meanwhile keeps their place.
    if (
      document.activeElement === pressedButton ||
      document.activeElement === document.body
    )
      addButtonRef.current?.focus()
  }

  const handleDragStart = (event: DragStartEvent): void => {
    setActiveDragId(parseTodoDragId(event.operation.source?.id))
  }

  /** Assigns the dragged line to the skill below it; a cancelled drag and a drop beside a skill change nothing. */
  const handleDragEnd = (event: DragEndEvent): void => {
    setActiveDragId(null)
    if (event.canceled) return

    const { source, target } = event.operation
    const todoId = parseTodoDragId(source?.id)
    const nodeId = parseNodeDropId(target?.id)
    if (todoId === null || nodeId === null) return

    void assignTasks(nodeId, getDraggedIds(todoId))
  }
  /** A checked line takes the other checked ones along. */
  const getDraggedIds = (todoId: TodoId): TodoId[] =>
    checkedUnsorted.has(todoId) ? [...checkedUnsorted.keys()] : [todoId]

  const handlePanelClose = (): void => {
    // On a phone the button is inert until the panel is gone, so remove the panel first.
    flushSync(() => setIsPanelOpen(false))
    panelButtonRef.current?.focus()
  }

  if (isError || lines.isError)
    return (
      <SkillTreeFrame>
        <SkillTreeFailure
          isServerError={isServerFailure(isError ? error : lines.error)}
          onRetry={async () => Promise.all([refetch(), lines.refetch()])}
        />
      </SkillTreeFrame>
    )
  if (isLoading || lines.isLoading)
    return (
      <SkillTreeFrame>
        <p role="status" className="sr-only">
          Loading Skill Tree…
        </p>
        <SkillTreePlaceholder />
      </SkillTreeFrame>
    )

  const hasLines =
    unsortedCount > 0 || canvasNodes.some(({ taskCount }) => taskCount > 0)
  const groups = groupSkills(
    canvasNodes.map((node) => ({
      ...node,
      belowCount: getSkillsInside(node.id).reduce(
        (total, { taskCount }) => total + taskCount,
        0,
      ),
    })),
    canvasEdges,
  )
  /** The skills in the order of the page, for every menu. */
  const skills = listSkills(groups).map(({ skill, depth }) => ({
    id: skill.id,
    name: skill.name,
    depth,
  }))
  const openDialog = (
    mode: 'rename' | 'move',
    { id, name }: { id: SkillNodeId; name: SkillNodeName },
  ): void => {
    setOpenNodeId(null)
    setDialog({ mode, skill: { id, name, parentId: getParentId(id) } })
  }
  const dialogSkill = dialog && 'skill' in dialog ? dialog.skill : null
  // News stand in the list of their skill, and on the page as soon as that list is closed.
  const listNotice =
    notice?.skillId !== undefined && notice.skillId === openNodeId
      ? notice
      : null
  const pageNotice = listNotice ? null : notice
  // The news about it have the same undo themselves.
  const earlierUndo = pageNotice?.isAboutAll ? null : addedAll

  return (
    <DragDropProvider
      sensors={skillTreeSensors}
      // It would read out ids of the database. The notice says in words what a drop did.
      plugins={(defaults) =>
        defaults.filter((plugin) => plugin !== Accessibility)
      }
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <SkillTreeFrame
        // On a phone and a tablet the panel covers the tree, so nothing behind it may take focus.
        isCovered={isPanelOverTree && isPanelOpen}
        panel={
          isPanelOpen ? (
            <UnassignedTasksPanel
              id={panelId}
              tasks={unsorted}
              total={unsortedCount}
              skills={skills}
              hasLines={hasLines}
              checked={checkedUnsorted}
              canDrag={!isPanelOverTree}
              search={search}
              onCheckedChange={(tasks, isChecked) =>
                setChecked((current) => {
                  const next = new Map(current)
                  for (const task of tasks)
                    if (isChecked) next.set(task.id, task)
                    else next.delete(task.id)
                  return next
                })
              }
              skillId={chosenSkillId}
              onSkillChange={setChosenSkillId}
              onNewSkill={() => setDialog({ mode: 'add' })}
              onSearch={setSearchText}
              isDragging={activeDragId !== null}
              onAssign={assignTasks}
              notice={pageNotice}
              addedAll={earlierUndo}
              onClose={handlePanelClose}
            />
          ) : null
        }
      >
        <div className="space-y-3">
          {/* The panel shows the news while it is open. */}
          <SkillNotice
            notice={isPanelOpen ? null : pageNotice}
            addedAll={isPanelOpen ? null : earlierUndo}
          >
            {canvasNodes.length > 0 ? (
              <p>
                Skills start as your categories. Rename them to what you got
                better at.
                {unsortedCount > 0
                  ? ' Add all by category puts each line into the skill of its category, also after a new name.'
                  : null}
              </p>
            ) : null}
          </SkillNotice>
          <SkillTreeActions
            unsortedCount={unsortedCount}
            canAddAll={hasLines && canvasNodes.length > 0}
            isAddingAll={isSortingAll}
            onAddAll={() => void sortAll()}
            onNothingToAdd={() =>
              setNotice((current) => ({
                // The news about the same button keep their undo, and get the new words.
                ...(current?.isAboutAll ? current : null),
                text: 'Every finished line has a skill already.',
              }))
            }
            panelId={isPanelOpen ? panelId : null}
            isListOpen={openNodeId !== null}
            panelButtonRef={panelButtonRef}
            onPanelToggle={() => setIsPanelOpen(!isPanelOpen)}
            addButtonRef={addButtonRef}
            onAddSkill={() => setDialog({ mode: 'add' })}
          />
          {hasLines ? null : (
            <p className="text-sm">
              Nothing is finished yet. A line that you finish in{' '}
              <MacDownloadLink variant="text" /> shows up here.
            </p>
          )}
        </div>
        {canvasNodes.length > 0 ? (
          <>
            <SkillGroups
              groups={groups}
              renderSkill={(node, isTop) => (
                <SkillNodeCircle
                  node={node}
                  isTop={isTop}
                  isOpen={node.id === openNodeId}
                  onOpenChange={(open) => setOpenNodeId(open ? node.id : null)}
                  assignedTasks={
                    openNode && node.id === openNodeId
                      ? listAssignedTasks(
                          openNode,
                          optimisticState,
                          todoTextById,
                        )
                      : []
                  }
                  skills={skills.map((skill) => ({
                    ...skill,
                    isHere: skill.id === node.id,
                  }))}
                  notice={node.id === openNodeId ? listNotice : null}
                  onMove={(tasks, target) =>
                    moveTasks(node.id, tasks, {
                      id: target,
                      name: getSkillName(target),
                    })
                  }
                  onMoveToNew={(tasks) => {
                    setOpenNodeId(null)
                    setDialog({
                      mode: 'add',
                      lines: { fromId: node.id, tasks },
                    })
                  }}
                  onUnassign={(todoId) =>
                    void takeOutTasks(node.id, [todoId], { skillId: node.id })
                  }
                  onTakeOutMany={(todoIds) =>
                    void takeOutTasks(node.id, todoIds, { skillId: node.id })
                  }
                  onAddLines={
                    unsortedCount > 0
                      ? (): void => {
                          setChosenSkillId(node.id)
                          setOpenNodeId(null)
                          setIsPanelOpen(true)
                        }
                      : undefined
                  }
                  onRename={() => openDialog('rename', node)}
                  onMoveSkill={() => openDialog('move', node)}
                  onRemove={() => {
                    const inside = getSkillsInside(node.id)
                    if (node.taskCount > 0 || inside.length > 0)
                      setRemoval({
                        skill: node,
                        insideNames: inside.map((skill) => skill.name),
                        isAsking: true,
                      })
                    else void handleRemove(node.id, false)
                  }}
                />
              )}
            />
            <SkillColorKey />
          </>
        ) : (
          <NoSkills
            isStarting={isStarting}
            onStart={() =>
              void startFromCategories().then((hasStarted) => {
                // The pressed button is gone with the empty page.
                if (hasStarted) panelButtonRef.current?.focus()
              })
            }
          />
        )}
      </SkillTreeFrame>
      {dialog === null ? null : (
        <SkillNameDialog
          mode={dialog.mode}
          currentName={dialogSkill?.name ?? null}
          currentParentId={dialogSkill?.parentId}
          holdsSkills={
            dialogSkill !== null && getSkillsInside(dialogSkill.id).length > 0
          }
          // One level inside a skill, like for categories; a skill that holds others stays where it is.
          parents={
            dialogSkill && getSkillsInside(dialogSkill.id).length > 0
              ? []
              : canvasNodes.filter(
                  ({ id }) =>
                    id !== dialogSkill?.id && getParentId(id) === null,
                )
          }
          onSave={saveDialog}
          onClose={() => setDialog(null)}
          onReturnFocus={() => {
            const circle = document.querySelector<HTMLElement>(
              `[data-node-id="${dialogSkill?.id}"] button`,
            )
            // From the panel, the next step is the button that adds the lines.
            const opener = isPanelOpen
              ? (document.querySelector<HTMLElement>(
                  `#${CSS.escape(panelId)} [role="combobox"]`,
                ) ?? document.getElementById(panelId))
              : addButtonRef.current
            ;(circle ?? opener)?.focus()
          }}
        />
      )}
      <RemoveSkillDialog
        removal={removal}
        onClose={() =>
          setRemoval((current) => current && { ...current, isAsking: false })
        }
        onRemove={({ id, taskCount }) => void handleRemove(id, taskCount > 0)}
      />
      {/* The row that the card would fly back to leaves the list with the drop. */}
      <DragOverlay dropAnimation={null}>
        {activeDragId !== null ? (
          <DragOverlayCard
            text={
              getDraggedIds(activeDragId).length > 1
                ? describeDayCount(getDraggedIds(activeDragId).length)
                : activeTodoText
            }
            getSkillName={(dropId) => {
              const nodeId = parseNodeDropId(dropId)
              return nodeId === null ? undefined : getSkillName(nodeId)
            }}
          />
        ) : null}
      </DragOverlay>
    </DragDropProvider>
  )
}

/**
 * Parses a draggable DnD id of the form `todo-<number>` into its numeric todo id.
 * A line from the Mac has a negative key; see {@link toLineKey}. Zero is refused, because
 * `Number('')` turns `"todo-"` into `0`.
 * @param id - The raw id from the latest dnd-kit drag source.
 * @returns
 * - The key when the id has the `todo-` prefix and the suffix is an integer other than zero.
 * - `null` when the prefix is missing or the suffix is empty, non-numeric, non-integer or zero.
 * @example
 * parseTodoDragId('todo-42')   // => 42
 * parseTodoDragId('todo--42')  // => -42, a line from the Mac
 * parseTodoDragId('todo-')     // => null
 * parseTodoDragId('todo-abc')  // => null
 * parseTodoDragId('todo-0')    // => null
 * parseTodoDragId('node-3')    // => null
 */
function parseTodoDragId(
  id: string | number | null | undefined,
): TodoId | null {
  const s = String(id)
  if (!s.startsWith('todo-')) return null
  const n = Number(s.slice('todo-'.length))
  return Number.isInteger(n) && n !== 0 ? n : null
}

/**
 * Parses a droppable DnD id of the form `node-<number>` into its numeric node id.
 * Rejects zero and negative ids because database autoincrement ids are always
 * positive integers — guards against `Number('')` coercing `"node-"` to `0`.
 * @param id - The raw id from the latest dnd-kit drop target.
 * @returns
 * - The node id as a positive integer when the id has the `node-` prefix
 *   and the suffix is a positive integer.
 * - `null` when the prefix is missing or the suffix is empty, non-numeric,
 *   non-integer, zero, or negative.
 * @example
 * parseNodeDropId('node-3')    // => 3
 * parseNodeDropId('node-')     // => null
 * parseNodeDropId('node-0')    // => null
 * parseNodeDropId('todo-42')   // => null
 */
function parseNodeDropId(
  id: string | number | null | undefined,
): SkillNodeId | null {
  const s = String(id)
  if (!s.startsWith('node-')) return null
  const n = Number(s.slice('node-'.length))
  return Number.isInteger(n) && n > 0 ? n : null
}

/** Keeps optimistic assignments empty until both queries needed by {@link SkillTreeView} are available.
 * @param nodes - Loaded tree nodes, or undefined while loading.
 * @param todoIds - Loaded unassigned task IDs, or undefined while loading.
 * @returns The original all-or-nothing initial assignment state.
 * @example getInitialAssignmentState(undefined, undefined)
 */
function getInitialAssignmentState(
  nodes: Parameters<typeof buildInitialState>[0] | undefined,
  todoIds: TodoId[] | undefined,
): OptimisticState {
  if (!nodes || !todoIds)
    return { assignmentsByNode: {}, unassignedTodoIds: [] }
  return buildInitialState(nodes, todoIds)
}
