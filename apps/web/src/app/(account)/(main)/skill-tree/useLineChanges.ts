import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  useOptimistic,
  useState,
  useTransition,
  type Dispatch,
  type SetStateAction,
} from 'react'
import { toast } from 'sonner'
import { match } from 'ts-pattern'

import { describeDayCount } from '@/app/(account)/(main)/home/_components/describeDayCount'
import { keepUndo, readKeptUndo } from '@/lib/keptUndo'
import { orpc } from '@/lib/orpc/client-query'
import type { SkillNode } from '@/server/schemas/skillTree'

import { explainRefusal, NO_CONNECTION } from './components/SkillNameDialog'
import type { SkillTreeNotice } from './components/SkillNotice'
import { cacheAssignments, cacheRemovals } from './lib/cacheAssignment'
import {
  explainLineFailure,
  refreshSkillTree,
  startSkillChange,
} from './lib/changes'
import type { SkillNodeId, SkillNodeName, TodoId } from './lib/domain-types'
import { getSourceKey } from './lib/lineKey'
import { getTaskId, type AssignedTask } from './lib/listAssignedTasks'
import { applyAssignment, type OptimisticState } from './lib/optimistic'
import { splitKeys, toBatches } from './lib/toBatches'
import type { useSkillTreeQueries } from './useSkillTreeQueries'

/** Where a change was made, and whether it takes another one back. */
interface ChangeOptions {
  /** The skill whose list shows the news. */
  skillId?: SkillNodeId
  /** An undo has no undo itself, and the news about the change stay until it worked. */
  isUndo?: boolean
}

interface LineChangesInput {
  tree: ReturnType<typeof useSkillTreeQueries>['tree']
  /** What the server has confirmed. */
  baseState: OptimisticState
  setNotice: Dispatch<SetStateAction<SkillTreeNotice | null>>
  /** Told which lines the server has answered about, so they are no choice any more. */
  onAnswered: (todoIds: readonly TodoId[]) => void
  /** Told which lines an undo has taken out of a skill again. */
  onTakenBack: (todoIds: readonly TodoId[]) => void
}

/**
 * Adds, takes out and moves the finished lines of the Skill Tree.
 *
 * {@link SkillTreeView} calls it once. A change shows at once, the server confirms it, and the news say
 * what the server did, with the way back.
 * @example const { optimisticState, assignTasks } = useLineChanges({ tree, baseState, setNotice, onAnswered, onTakenBack })
 */
export function useLineChanges({
  tree,
  baseState,
  setNotice,
  onAnswered,
  onTakenBack,
}: LineChangesInput) {
  const queryClient = useQueryClient()
  const [, startTransition] = useTransition()
  const [isSortingAll, setIsSortingAll] = useState(false)
  const [changedIds, setChangedIds] = useState<number[] | null>(null)
  /** What "Add all by category" added and what is still there. No later change takes this way back. */
  const addedIds = tree
    ? listPresentIds(tree, changedIds ?? readKeptUndo(tree.userId))
    : []
  const setAddedIds = (ids: number[]): void => {
    setChangedIds(ids)
    if (tree) keepUndo(tree.userId, ids)
  }
  const [optimisticState, applyOptimistic] = useOptimistic(
    baseState,
    applyAssignment,
  )

  /** Every change of lines says so at once when there is no connection, and then changes nothing. */
  const lineChangeOptions = {
    networkMode: 'always',
    onMutate: startSkillChange,
    onError: (error: Error): void => {
      toast.error(
        error === NO_CONNECTION
          ? explainRefusal(error)
          : 'That did not work. Try again.',
      )
    },
  } as const
  const assignMutation = useMutation({
    ...orpc.skillTree.assignTask.mutationOptions(lineChangeOptions),
    onSuccess: (assignment) => cacheAssignments(queryClient, [assignment]),
  })
  const sortMutation = useMutation({
    ...orpc.skillTree.sortLines.mutationOptions(lineChangeOptions),
    onSuccess: (assignments) => cacheAssignments(queryClient, assignments),
  })
  const takeOutMutation = useMutation(
    orpc.skillTree.takeOut.mutationOptions(lineChangeOptions),
  )
  const moveMutation = useMutation({
    ...orpc.skillTree.moveAssignments.mutationOptions(lineChangeOptions),
    onSuccess: (assignments, { assignmentIds }) =>
      cacheAssignments(queryClient, assignments, assignmentIds),
  })
  const sortAllMutation = useMutation(
    orpc.skillTree.sortByCategory.mutationOptions(lineChangeOptions),
  )

  const getSkillName = (nodeId: SkillNodeId): SkillNodeName =>
    tree?.nodes.find(({ id }) => id === nodeId)?.name ?? 'the skill'

  /** Shows a change at once, sends it, and resolves when the lists hold what the server did.
   * @param steps - What the page shows until then.
   * @param isUndo - Whether the news stay until it worked, because their button is the way back.
   * @example await changeAtOnce(steps, false, async () => { await send(change) })
   */
  const changeAtOnce = async (
    steps: ReturnType<typeof listSteps>,
    isUndo: boolean,
    change: () => Promise<void>,
  ): Promise<void> => {
    if (!isUndo) setNotice(null)
    return new Promise((resolve, reject) => {
      startTransition(async () => {
        for (const step of steps) applyOptimistic(step)
        await change().then(resolve, reject)
      })
    })
  }

  /** Says beside the control why nothing changed. The way back that stood there stays.
   * @example showFailure(failure, 3)
   */
  const showFailure = (failure: unknown, skillId?: SkillNodeId): void =>
    setNotice((current) => ({
      text: '',
      ...(current?.skillId === skillId ? current : null),
      skillId,
      problem: explainLineFailure(failure),
    }))

  /** Sends one batch of {@link toBatches}.
   * @param isUndo - Whether it puts back what was taken out. A task that has another skill by now then
   *   stays there; adding one that is checked moves it, as it always has.
   * @returns The new assignments; a line that was undone on a Mac meanwhile has none.
   * @example await sendBatch(3, [-42, -57], false)
   */
  const sendBatch = async (
    nodeId: SkillNodeId,
    batch: TodoId[],
    isUndo: boolean,
  ): Promise<Assignment[]> => {
    const { completedIds, todoIds } = splitKeys(batch)
    return isUndo || completedIds.length > 0
      ? sortMutation.mutateAsync({ nodeId, completedIds, todoIds })
      : [await assignMutation.mutateAsync({ nodeId, todoId: batch[0]! })]
  }

  /**
   * Assigns lines and tasks to one skill, showing all of them there at once.
   * A drop sends one, the panel sends every checked one.
   * @param nodeId - Target skill.
   * @param todoIds - What to send, in this order.
   * @example await assignTasks(3, [42, -57])
   */
  const assignTasks = async (
    nodeId: SkillNodeId,
    todoIds: TodoId[],
    { skillId, isUndo = false }: ChangeOptions = {},
  ): Promise<void> => {
    const name = getSkillName(nodeId)
    const steps = listSteps('assign', nodeId, todoIds)
    return changeAtOnce(steps, isUndo, async () => {
      const {
        answers: assigned,
        sentIds,
        failure,
      } = await sendUntilFailure(toBatches(todoIds, isUndo), async (batch) =>
        sendBatch(nodeId, batch, isUndo),
      )
      await refreshSkillTree(queryClient)
      // What was not sent stays checked for another try. What the server left out is no choice any more.
      onAnswered(sentIds)
      if (isUndo && failure !== undefined && assigned.length === 0) {
        showFailure(failure, skillId)
        return
      }
      const unsentIds = todoIds.filter((todoId) => !sentIds.includes(todoId))
      setNotice({
        skillId,
        text:
          assigned.length > 0
            ? `${describeDayCount(assigned.length)} added to ${name}.`
            : '',
        problem: describeRest(todoIds.length - assigned.length, failure),
        onUndo: match({ isUndo, hasRest: unsentIds.length > 0 })
          // The rest of an undo that stopped halfway.
          .with(
            { isUndo: true, hasRest: true },
            () => async (): Promise<void> =>
              assignTasks(nodeId, unsentIds, { skillId, isUndo }),
          )
          .with({ isUndo: true }, () => undefined)
          .otherwise(() =>
            assigned.length > 0
              ? async (): Promise<void> =>
                  takeOutAssignments(nodeId, assigned, {
                    skillId,
                    isUndo: true,
                  })
              : undefined,
          ),
      })
    })
  }

  /** Takes lines and tasks out of a skill by their keys.
   * @example await takeOutTasks(3, [-42], { skillId: 3 })
   */
  const takeOutTasks = async (
    nodeId: SkillNodeId,
    todoIds: TodoId[],
    options: ChangeOptions,
  ): Promise<void> =>
    takeOutAssignments(
      nodeId,
      (tree?.nodes.find(({ id }) => id === nodeId)?.assignments ?? []).filter(
        (assignment) => {
          const key = getSourceKey(assignment)
          return key !== null && todoIds.includes(key)
        },
      ),
      options,
    )

  /**
   * Takes assignments out of their skill in one request, showing their lines without a skill at once.
   *
   * They are named by their own numbers. An undo then never takes away what another tab has added since,
   * also when it is the same line in the same skill.
   * @example await takeOutAssignments(3, assignments, { skillId: 3 })
   */
  const takeOutAssignments = async (
    nodeId: SkillNodeId,
    assignments: readonly Assignment[],
    { skillId, isUndo = false }: ChangeOptions,
  ): Promise<void> => {
    const name = getSkillName(nodeId)
    const steps = listSteps('unassign', nodeId, listKeys(assignments))
    return changeAtOnce(steps, isUndo, async () => {
      const { answers: takenIds, failure } = await sendUntilFailure(
        [assignments.map(({ id }) => id)],
        async (assignmentIds) =>
          (await takeOutMutation.mutateAsync({ assignmentIds })).assignmentIds,
      )
      const taken = assignments.filter(({ id }) => takenIds.includes(id))
      cacheRemovals(queryClient, taken)
      await refreshSkillTree(queryClient)
      if (failure !== undefined) {
        showFailure(failure, skillId)
        return
      }
      const keys = listKeys(taken)
      if (isUndo) onTakenBack(keys)
      setNotice({
        skillId,
        text:
          taken.length > 0
            ? `${describeDayCount(taken.length)} taken out of ${name}.`
            : `It was not in ${name} any more.`,
        onUndo:
          isUndo || keys.length === 0
            ? undefined
            : async (): Promise<void> =>
                assignTasks(nodeId, keys, { skillId, isUndo: true }),
      })
    })
  }

  /** Moves entries to another skill, also tasks whose source is gone.
   * @param to - The target with its name; a skill that was just added is not in the tree of this page yet.
   * @example moveTasks(3, [task], { id: 4, name: 'APIs' })
   */
  const moveTasks = (
    fromId: SkillNodeId,
    tasks: readonly AssignedTask[],
    to: { id: SkillNodeId; name: SkillNodeName },
  ): void => {
    const taskIds = new Set(tasks.map(({ id }) => id))
    const assignments =
      tree?.nodes
        .find(({ id }) => id === fromId)
        ?.assignments.filter((candidate) =>
          taskIds.has(getTaskId(candidate)),
        ) ?? []
    if (assignments.length === 0) return
    const keys = listKeys(assignments)
    const move = async (
      assignmentIds: number[],
      [source, target]: [SkillNodeId, SkillNodeId],
      isUndo: boolean,
    ): Promise<void> => {
      const steps = [
        ...listSteps('unassign', source, keys),
        ...listSteps('assign', target, keys),
      ]
      return changeAtOnce(steps, isUndo, async () => {
        const { answers: movedIds, failure } = await sendUntilFailure(
          [assignmentIds],
          async (ids) =>
            (
              await moveMutation.mutateAsync({
                assignmentIds: ids,
                nodeId: target,
              })
            ).map(({ id }) => id),
        )
        await refreshSkillTree(queryClient)
        if (failure !== undefined) {
          showFailure(failure, fromId)
          return
        }
        const what =
          tasks.length === 1
            ? `“${tasks[0]!.text}” is`
            : `${describeDayCount(movedIds.length)} ${movedIds.length === 1 ? 'is' : 'are'}`
        setNotice({
          skillId: fromId,
          text:
            movedIds.length > 0
              ? `${what} in ${target === to.id ? to.name : getSkillName(target)} now.`
              : `${what} not in a skill any more.`,
          // The entries have new numbers since the move.
          onUndo:
            isUndo || movedIds.length === 0
              ? undefined
              : async (): Promise<void> =>
                  move(movedIds, [target, source], true),
        })
      })
    }
    void move(
      assignments.map(({ id }) => id),
      [fromId, to.id],
      false,
    )
  }

  /** Puts everything into the skill with the name of its category. */
  const sortAll = async (): Promise<void> => {
    // The numbers are the old ones until the lists are read, so the button waits for that too.
    if (isSortingAll) return
    setIsSortingAll(true)
    setNotice(null)
    try {
      const { assignmentIds, skillCount, leftCount, leftCategories } =
        await sortAllMutation.mutateAsync(undefined)
      // The news stand beside the numbers, so they must not be there before them.
      await refreshSkillTree(queryClient)
      const sortedText = `${describeDayCount(assignmentIds.length)} added to ${skillCount} ${skillCount === 1 ? 'skill' : 'skills'}.`
      const leftText = `${describeDayCount(leftCount)} ${leftCount === 1 ? 'stays' : 'stay'} without one, because no skill is called ${listNames(leftCategories)}.`
      // A second press adds what is new since the first. One undo takes back both.
      const allIds = [...addedIds, ...assignmentIds]
      setAddedIds(allIds)
      setNotice({
        isAboutAll: assignmentIds.length > 0,
        text: [
          ...(assignmentIds.length > 0 ? [sortedText] : []),
          ...(leftCount > 0 ? [leftText] : []),
        ].join(' '),
        onUndo:
          assignmentIds.length > 0
            ? async (): Promise<void> => undoSortAll(allIds)
            : undefined,
      })
    } catch (failure) {
      // The answer can also be lost on its way back; the lists then show what the server did.
      await refreshSkillTree(queryClient)
      showFailure(failure)
    }
    setIsSortingAll(false)
  }

  /** Takes back exactly what {@link sortAll} did. Its news stay until that worked. */
  const undoSortAll = async (assignmentIds: number[]): Promise<void> => {
    try {
      const {
        assignmentIds: { length: count },
      } = await takeOutMutation.mutateAsync({ assignmentIds })
      await refreshSkillTree(queryClient)
      setAddedIds([])
      setNotice({
        text: `${describeDayCount(count)} ${count === 1 ? 'has' : 'have'} no skill again.`,
      })
    } catch (failure) {
      await refreshSkillTree(queryClient)
      showFailure(failure)
    }
  }

  return {
    optimisticState,
    assignTasks,
    takeOutTasks,
    moveTasks,
    sortAll,
    isSortingAll,
    /** The way back for "Add all by category", also after other changes. */
    addedAll:
      addedIds.length > 0
        ? {
            onUndo: async (): Promise<void> => undoSortAll(addedIds),
          }
        : null,
  }
}

/** Leaves out assignments that are gone, or that have a new number because somebody moved them.
 * @example listPresentIds(tree, [81, 82]) // => [82]
 */
function listPresentIds(
  tree: { nodes: SkillNode[] },
  assignmentIds: readonly number[],
): number[] {
  if (assignmentIds.length === 0) return []
  const presentIds = new Set(
    tree.nodes.flatMap(({ assignments }) => assignments.map(({ id }) => id)),
  )
  return assignmentIds.filter((id) => presentIds.has(id))
}

/** An assignment as the server answers with it. */
type Assignment = SkillNode['assignments'][number]

/** Lists the keys of assignments; a task whose source is gone has none.
 * @example listKeys(assignments) // => [-42, 7]
 */
function listKeys(assignments: readonly Assignment[]): TodoId[] {
  return assignments.map(getSourceKey).filter((key) => key !== null)
}

/** Names the categories that have no skill; many of them would fill the page.
 * @example listNames(['Reading', 'Sports']) // => 'Reading or Sports'
 */
function listNames(names: readonly string[]): string {
  const shown = names.length > 3 ? names.slice(0, 2) : names
  const rest = names.length - shown.length
  return new Intl.ListFormat('en', { type: 'disjunction' }).format([
    ...shown,
    ...(rest > 0 ? [`one of ${rest} more names`] : []),
  ])
}

/** Lists what {@link applyAssignment} has to show for several lines.
 * @example listSteps('assign', 3, [-42]) // => [{ type: 'assign', nodeId: 3, todoId: -42 }]
 */
function listSteps(
  type: 'assign' | 'unassign',
  nodeId: SkillNodeId,
  todoIds: readonly TodoId[],
) {
  return todoIds.map((todoId) => ({ type, nodeId, todoId }))
}

/** Says what happened to the lines that did not get into the skill.
 * @param count - How many there are.
 * @param failure - Why sending stopped; without one, the server left them out.
 * @returns The sentence, or undefined when every line got there.
 * @example describeRest(1, undefined) // => '1 finished line is not added: undone on a Mac, or in another skill by now.'
 */
function describeRest(count: number, failure: unknown): string | undefined {
  if (count === 0) return undefined
  return failure === undefined
    ? `${describeDayCount(count)} ${count === 1 ? 'is' : 'are'} not added: undone on a Mac, or in another skill by now.`
    : `${describeDayCount(count)} could not be added. ${explainLineFailure(failure)}`
}

/**
 * Sends one request per batch and stops at the first failure, so a broken connection does not
 * produce one error message per batch. {@link useLineChanges} uses it for every change of lines.
 * @param batches - What to send, in this order.
 * @param send - Sends the request for one batch and says what the server did; it reports its own error.
 * @returns What the server did, which ids it has answered, and why it stopped, if it did.
 * @example await sendUntilFailure([[1], [2, 3]], send) // => { answers: [1], sentIds: [1], failure }
 */
async function sendUntilFailure<Answer>(
  batches: number[][],
  send: (batch: number[]) => Promise<Answer[]>,
): Promise<{ answers: Answer[]; sentIds: number[]; failure?: unknown }> {
  const answers: Answer[] = []
  const sentIds: number[] = []
  for (const batch of batches) {
    try {
      answers.push(...(await send(batch)))
      sentIds.push(...batch)
    } catch (failure) {
      // The mutation has already shown its error toast.
      return { answers, sentIds, failure }
    }
  }
  return { answers, sentIds }
}
