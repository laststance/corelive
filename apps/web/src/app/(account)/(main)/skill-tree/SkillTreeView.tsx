'use client'

import {
  DragDropProvider,
  DragOverlay,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/react'
import {
  onlineManager,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'
import {
  useId,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import { toast } from 'sonner'

import { PageHeader } from '@/app/(account)/(main)/_components/PageHeader'
import { Button } from '@/components/ui/button'
import { useIsMobile } from '@/hooks/use-mobile'
import { skillTreeSensors } from '@/lib/dnd-kit-sensors'
import { orpc } from '@/lib/orpc/client-query'

import { ConstellationCanvas } from './components/ConstellationCanvas'
import { DragOverlayCard } from './components/DragOverlayCard'
import {
  explainRefusal,
  NO_CONNECTION,
  SkillNameDialog,
} from './components/SkillNameDialog'
import { UnassignedTasksPanel } from './components/UnassignedTasksPanel'
import { buildSkillTreeCanvasData } from './lib/buildSkillTreeCanvasData'
import { cacheAssignment, cacheRemoval } from './lib/cacheAssignment'
import type { SkillNodeId, SkillNodeName, TodoId } from './lib/domain-types'
import { listAssignedTasks } from './lib/listAssignedTasks'
import {
  applyAssignment,
  buildInitialState,
  type OptimisticState,
} from './lib/optimistic'
import { useSkillTreeQueries } from './useSkillTreeQueries'

/** Marks adding, renaming and removing a skill, whose answers all hold the whole tree. */
const SKILL_CHANGE_KEY = ['skill-tree', 'skill-change']

/**
 * Runs before a skill is added, renamed or removed.
 * @returns When it was sent, to tell a late answer from a newer one.
 * @throws `NO_CONNECTION` while the browser is offline. The request would first wait many seconds
 *   for a sign-in token and say nothing.
 * @example startSkillChange() // => 5312.4
 */
function startSkillChange(): number {
  if (!onlineManager.isOnline()) throw NO_CONNECTION
  return performance.now()
}

/**
 * The Skill Tree page: completed tasks gathered under the person's own skills.
 *
 * {@link SkillTreePage} renders it after the sign-in check. Assignments show at once and are
 * confirmed by the server afterwards. The page is as tall as the window; the canvas and the task
 * panel scroll on their own.
 * @example <SkillTreeView />
 */
export const SkillTreeView = function SkillTreeView() {
  const queryClient = useQueryClient()
  const isMobile = useIsMobile()
  const panelId = useId()
  const panelButtonRef = useRef<HTMLButtonElement>(null)
  const addButtonRef = useRef<HTMLButtonElement>(null)
  /** Skills whose removal has no answer yet. */
  const removing = useRef(new Set<SkillNodeId>())
  /** The skill whose name is being typed: `null` for a new one, undefined while no dialog is open. */
  const [namedSkill, setNamedSkill] = useState<
    { id: SkillNodeId; name: SkillNodeName } | null | undefined
  >()
  const [isPanelOpen, setIsPanelOpen] = useState(false)
  const [activeDragId, setActiveDragId] = useState<TodoId | null>(null)
  const [openNodeId, setOpenNodeId] = useState<SkillNodeId | null>(null)
  const [, startTransition] = useTransition()

  const { tree, pool, isLoading, isError } = useSkillTreeQueries()

  const baseState = getInitialAssignmentState(
    tree?.nodes,
    pool?.map((todo) => todo.id),
  )

  const [optimisticState, applyOptimistic] = useOptimistic(
    baseState,
    applyAssignment,
  )

  const assignMutation = useMutation({
    ...orpc.skillTree.assignTask.mutationOptions({}),
    onSuccess: (assignment) => cacheAssignment(queryClient, assignment),
    onError: () => {
      toast.error("Couldn't assign task — try again")
    },
  })

  const unassignMutation = useMutation({
    ...orpc.skillTree.unassignTask.mutationOptions({}),
    onSuccess: (assignment) => {
      // Null means that it was already gone; the refresh sorts that out.
      if (assignment) cacheRemoval(queryClient, assignment)
    },
    onError: () => {
      toast.error("Couldn't unassign task — try again")
    },
  })

  /**
   * Reads both lists again after a change, also after a failed one.
   * The optimistic state ends with its transition, so callers wait for this; otherwise the old
   * numbers would show until the answers arrive.
   * @example await refreshAssignments()
   */
  const refreshAssignments = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: orpc.skillTree.getMyTree.key(),
      }),
      queryClient.invalidateQueries({
        queryKey: orpc.skillTree.getUnassignedPool.key(),
      }),
    ])
  }

  /**
   * Shows the skills the server answered a change with.
   * A read that began before the change would bring the old skills back, so it is stopped. The
   * tasks stay as they are shown: one can have been assigned while the answer was on its way.
   * @example await showChangedTree(tree)
   */
  const showChangedTree = async (
    changedTree: NonNullable<typeof tree>,
  ): Promise<void> => {
    const queryKey = orpc.skillTree.getMyTree.queryKey()
    await queryClient.cancelQueries({ queryKey })
    queryClient.setQueryData(queryKey, (shownTree) => {
      const shownNodes = new Map(
        shownTree?.nodes.map((node) => [node.id, node]),
      )
      return {
        ...changedTree,
        nodes: changedTree.nodes.map((node) => ({
          ...node,
          assignments: shownNodes.get(node.id)?.assignments ?? node.assignments,
        })),
      }
    })
  }

  /** After every answer: another tab can have sorted tasks, and a refused change means an old list. */
  const changeOptions = {
    mutationKey: SKILL_CHANGE_KEY,
    // {@link startSkillChange} answers without a connection; TanStack Query would wait for one.
    networkMode: 'always',
    onMutate: startSkillChange,
    onSuccess: async (
      changedTree: NonNullable<typeof tree>,
      _input: unknown,
      sentAt: number,
    ): Promise<void> => {
      // An answer that was overtaken shows an older tree; the lists are read again anyway.
      const isOvertaken = queryClient
        .getMutationCache()
        .findAll({ mutationKey: SKILL_CHANGE_KEY, status: 'success' })
        .some(({ state }) => Number(state.context) > sentAt)
      if (!isOvertaken) await showChangedTree(changedTree)
    },
    onSettled: () => void refreshAssignments(),
  } as const
  const addMutation = useMutation(
    orpc.skillTree.addSkill.mutationOptions(changeOptions),
  )
  const renameMutation = useMutation(
    orpc.skillTree.renameSkill.mutationOptions(changeOptions),
  )
  const removeMutation = useMutation(
    orpc.skillTree.removeSkill.mutationOptions({
      ...changeOptions,
      onError: (error) => {
        toast.error(explainRefusal(error))
      },
    }),
  )

  /** Removes one skill without tasks; a refusal leaves its popover open.
   * @example await handleRemove(3)
   */
  const handleRemove = async (nodeId: SkillNodeId): Promise<void> => {
    // A second press would be told that the skill is gone.
    if (removing.current.has(nodeId)) return
    removing.current.add(nodeId)
    const pressedButton = document.activeElement
    try {
      await removeMutation.mutateAsync({ nodeId })
    } catch {
      // The mutation has already shown its error toast.
      return
    } finally {
      removing.current.delete(nodeId)
    }
    setOpenNodeId((current) => (current === nodeId ? null : current))
    // The skill's own circle is gone. Someone who went on meanwhile keeps their place.
    if (
      document.activeElement === pressedButton ||
      document.activeElement === document.body
    )
      addButtonRef.current?.focus()
  }

  /** Saves the name typed in {@link SkillNameDialog}, for a new skill or the one being renamed.
   * @example await saveSkillName('Cooking')
   */
  const saveSkillName = async (name: string): Promise<void> => {
    if (namedSkill)
      await renameMutation.mutateAsync({ nodeId: namedSkill.id, name })
    else await addMutation.mutateAsync({ name })
  }

  /**
   * Assigns tasks to one skill, showing all of them there at once.
   * A drop sends one task, the panel sends every checked one.
   * @param nodeId - Target skill.
   * @param todoIds - Tasks in the order to send them.
   * @returns The tasks the server accepted.
   * @example await assignTasks(3, [42, 57]) // => [42, 57]
   */
  const assignTasks = async (
    nodeId: SkillNodeId,
    todoIds: TodoId[],
  ): Promise<TodoId[]> =>
    new Promise((resolve) => {
      startTransition(async () => {
        for (const todoId of todoIds) {
          applyOptimistic({ type: 'assign', nodeId, todoId })
        }
        const assignedIds = await sendUntilFailure(todoIds, async (todoId) =>
          assignMutation.mutateAsync({ nodeId, todoId }),
        )
        await refreshAssignments()
        resolve(assignedIds)
      })
    })

  /**
   * Starts the drag overlay when a completed todo card begins dragging.
   * @param event - Latest dnd-kit drag-start event from DragDropProvider.
   * @returns
   * - No return value; non-todo drags are ignored.
   * @example
   * handleDragStart(event)
   */
  const handleDragStart = (event: DragStartEvent): void => {
    const todoId = parseTodoDragId(event.operation.source?.id)
    if (todoId !== null) {
      setActiveDragId(todoId)
    }
  }

  /**
   * Assigns a completed todo to the skill node that received the drop.
   * @param event - Latest dnd-kit drag-end event from DragDropProvider.
   * @returns
   * - No return value; canceled drags and invalid targets exit early.
   * @example
   * handleDragEnd(event)
   */
  const handleDragEnd = (event: DragEndEvent): void => {
    setActiveDragId(null)
    if (event.canceled) return

    const { source, target } = event.operation
    const todoId = parseTodoDragId(source?.id)
    const nodeId = parseNodeDropId(target?.id)
    if (todoId === null || nodeId === null) return

    void assignTasks(nodeId, [todoId])
  }

  const handleUnassign = (nodeId: SkillNodeId, todoId: TodoId): void => {
    startTransition(async () => {
      applyOptimistic({ type: 'unassign', nodeId, todoId })
      await sendUntilFailure([todoId], async () =>
        unassignMutation.mutateAsync({ nodeId, todoId }),
      )
      await refreshAssignments()
    })
  }

  const handlePanelClose = (): void => {
    // On a phone the button is inert until the panel is gone, so remove the panel first.
    flushSync(() => setIsPanelOpen(false))
    panelButtonRef.current?.focus()
  }

  const {
    todoTextById,
    canvasNodes,
    canvasEdges,
    poolTodos,
    hasAnyCompletedTodos,
    activeTodoText,
  } = buildSkillTreeCanvasData(tree, pool, optimisticState, activeDragId)

  const openNode = tree?.nodes.find((node) => node.id === openNodeId)

  if (isError || isLoading) {
    return (
      <SkillTreeMessage role={isError ? 'alert' : 'status'}>
        {isError
          ? 'Skill Tree could not load. Reload the page to try again.'
          : 'Loading Skill Tree…'}
      </SkillTreeMessage>
    )
  }

  // While a name is being typed the page stays, also when the last task leaves the lists.
  if (!hasAnyCompletedTodos && namedSkill === undefined) {
    return (
      <SkillTreeMessage>
        <span className="block font-medium text-foreground">
          Nothing to assign yet
        </span>
        Skill Tree lists tasks finished in the old web to-do list. Completions
        from CoreLive for Mac are in your Journal.
      </SkillTreeMessage>
    )
  }

  return (
    <DragDropProvider
      sensors={skillTreeSensors}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="flex h-svh flex-col">
        <PageHeader title="Skill Tree" />
        <div className="relative flex min-h-0 flex-1">
          {/* On a phone the panel covers the tree, so nothing behind it may take focus. */}
          <div
            className="flex min-w-0 flex-1 flex-col"
            inert={isMobile && isPanelOpen}
          >
            <div className="min-h-0 flex-1">
              {canvasNodes.length > 0 ? (
                <ConstellationCanvas
                  nodes={canvasNodes}
                  edges={canvasEdges}
                  openNodeId={openNodeId}
                  onOpenNodeChange={setOpenNodeId}
                  openNodeTasks={
                    openNode
                      ? listAssignedTasks(
                          openNode,
                          optimisticState,
                          todoTextById,
                        )
                      : []
                  }
                  onUnassign={handleUnassign}
                  onRename={({ id, name }) => {
                    setOpenNodeId(null)
                    setNamedSkill({ id, name })
                  }}
                  onRemove={(nodeId) => void handleRemove(nodeId)}
                />
              ) : (
                <div className="flex h-full items-center justify-center p-8">
                  <p className="max-w-sm text-center text-sm text-muted-foreground">
                    <span className="block font-medium text-foreground">
                      No skills yet.
                    </span>
                    Add one to gather your finished tasks.
                  </p>
                </div>
              )}
            </div>
            {/* Stays at zero tasks too: closing the panel returns focus to it. */}
            <div className="flex justify-center gap-2 border-t p-2">
              <Button
                ref={panelButtonRef}
                type="button"
                variant="outline"
                aria-expanded={isPanelOpen}
                aria-controls={isPanelOpen ? panelId : undefined}
                onClick={() => setIsPanelOpen(!isPanelOpen)}
              >
                {poolTodos.length} unassigned task
                {poolTodos.length === 1 ? '' : 's'}
              </Button>
              <Button
                ref={addButtonRef}
                type="button"
                variant="outline"
                onClick={() => setNamedSkill(null)}
              >
                Add skill
              </Button>
            </div>
          </div>
          {isPanelOpen ? (
            <UnassignedTasksPanel
              id={panelId}
              tasks={poolTodos}
              skills={canvasNodes}
              isDragging={activeDragId !== null}
              onAssign={assignTasks}
              onClose={handlePanelClose}
            />
          ) : null}
        </div>
      </div>
      {namedSkill === undefined ? null : (
        <SkillNameDialog
          currentName={namedSkill?.name ?? null}
          onSave={saveSkillName}
          onClose={() => setNamedSkill(undefined)}
          onReturnFocus={() => {
            const circle = document.querySelector<HTMLElement>(
              `[data-node-id="${namedSkill?.id}"] button`,
            )
            ;(circle ?? addButtonRef.current)?.focus()
          }}
        />
      )}
      <DragOverlay>
        {activeDragId !== null ? (
          <DragOverlayCard text={activeTodoText} />
        ) : null}
      </DragOverlay>
    </DragDropProvider>
  )
}

/**
 * Shows one centered message under the page title while there is no tree to draw.
 * {@link SkillTreeView} uses it for loading, failure and the empty account.
 * @param role - `status` or `alert` when the message should be announced.
 * @example <SkillTreeMessage role="status">Loading Skill Tree…</SkillTreeMessage>
 */
function SkillTreeMessage({
  role,
  children,
}: {
  role?: 'status' | 'alert'
  children: ReactNode
}) {
  return (
    <div className="flex h-svh flex-col">
      <PageHeader title="Skill Tree" />
      <div className="flex flex-1 items-center justify-center p-8">
        <p
          role={role}
          className="max-w-sm text-center text-sm text-muted-foreground"
        >
          {children}
        </p>
      </div>
    </div>
  )
}

/**
 * Sends one request per task and stops at the first failure, so a broken connection does not
 * produce one error message per task. {@link SkillTreeView} uses it for assigning and unassigning.
 * @param todoIds - Tasks in the order to send them.
 * @param send - Sends the request for one task; it reports its own error.
 * @returns The tasks that succeeded.
 * @example await sendUntilFailure([1, 2, 3], send) // => [1] when the second request fails
 */
async function sendUntilFailure(
  todoIds: TodoId[],
  send: (todoId: TodoId) => Promise<unknown>,
): Promise<TodoId[]> {
  const sentIds: TodoId[] = []
  for (const todoId of todoIds) {
    try {
      await send(todoId)
    } catch {
      // The mutation has already shown its error toast.
      break
    }
    sentIds.push(todoId)
  }
  return sentIds
}

/**
 * Parses a draggable DnD id of the form `todo-<number>` into its numeric todo id.
 * Rejects zero and negative ids because database autoincrement ids are always
 * positive integers — guards against `Number('')` coercing `"todo-"` to `0`.
 * @param id - The raw id from the latest dnd-kit drag source.
 * @returns
 * - The todo id as a positive integer when the id has the `todo-` prefix
 *   and the suffix is a positive integer.
 * - `null` when the prefix is missing or the suffix is empty, non-numeric,
 *   non-integer, zero, or negative.
 * @example
 * parseTodoDragId('todo-42')   // => 42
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
  return Number.isInteger(n) && n > 0 ? n : null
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
