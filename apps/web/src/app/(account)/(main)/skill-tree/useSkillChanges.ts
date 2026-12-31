import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, type Dispatch, type SetStateAction } from 'react'
import { toast } from 'sonner'

import { orpc } from '@/lib/orpc/client-query'

import { explainRefusal } from './components/SkillNameDialog'
import type { SkillTreeNotice } from './components/SkillNotice'
import { refreshSkillTree, startSkillChange } from './lib/changes'
import type { SkillNodeId, SkillNodeName } from './lib/domain-types'
import type { useSkillTreeQueries } from './useSkillTreeQueries'

/** Marks adding, renaming and removing a skill, whose answers all hold the whole tree. */
const SKILL_CHANGE_KEY = ['skill-tree', 'skill-change']

interface SkillChangesInput {
  tree: ReturnType<typeof useSkillTreeQueries>['tree']
  setNotice: Dispatch<SetStateAction<SkillTreeNotice | null>>
}

/** A skill as the dialogs know it. */
interface NamedSkill {
  id: SkillNodeId
  name: SkillNodeName
  /** The skill that it stands in, or null. */
  parentId: SkillNodeId | null
}

/**
 * Adds, renames, moves and removes the skills themselves.
 *
 * {@link SkillTreeView} calls it once. Every answer holds the whole tree, and the news about a change
 * have the way back.
 * @example const { addSkill, removeSkill } = useSkillChanges({ tree, setNotice })
 */
export function useSkillChanges({ tree, setNotice }: SkillChangesInput) {
  const queryClient = useQueryClient()
  /** Skills whose removal has no answer yet. */
  const removing = useRef(new Set<SkillNodeId>())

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
    onSettled: () => void refreshSkillTree(queryClient),
  } as const
  const addMutation = useMutation(
    orpc.skillTree.addSkill.mutationOptions(changeOptions),
  )
  const renameMutation = useMutation(
    orpc.skillTree.renameSkill.mutationOptions(changeOptions),
  )
  const restoreMutation = useMutation(
    orpc.skillTree.restoreSkill.mutationOptions({
      ...changeOptions,
      // The lines come back too, and only the answer knows which of them.
      onSuccess: async (restoredTree) => {
        const queryKey = orpc.skillTree.getMyTree.queryKey()
        await queryClient.cancelQueries({ queryKey })
        queryClient.setQueryData(queryKey, restoredTree)
      },
    }),
  )
  const startMutation = useMutation(
    orpc.skillTree.startFromCategories.mutationOptions(changeOptions),
  )
  const clearMutation = useMutation(
    orpc.skillTree.clearStartedSkills.mutationOptions(changeOptions),
  )
  const removeMutation = useMutation(
    orpc.skillTree.removeSkill.mutationOptions(changeOptions),
  )

  /** Takes back a change of the skills themselves. After a refusal the news and its button stay.
   * @example await undoChange(async () => removeMutation.mutateAsync({ nodeId: 9 }), 'Cooking is removed again.')
   */
  const undoChange = async (
    change: () => Promise<unknown>,
    text: string,
  ): Promise<void> => {
    try {
      await change()
      setNotice({ text })
    } catch (failure) {
      const problem = explainRefusal(failure)
      toast.error(problem)
      setNotice((current) => current && { ...current, problem })
    }
  }

  /** Adds a skill.
   * @returns The new skill, or null when another tab has removed it already.
   * @throws A refusal, for {@link SkillNameDialog} to explain.
   * @example await addSkill('Cooking', null)
   */
  const addSkill = async (
    name: SkillNodeName,
    parentId: SkillNodeId | null,
  ): Promise<SkillNodeId | null> => {
    const knownIds = new Set(tree?.nodes.map(({ id }) => id))
    const { nodes } = await addMutation.mutateAsync(
      parentId === null ? { name } : { name, parentId },
    )
    // Another tab can have added a skill too that this page does not know yet.
    const added = nodes.find(
      (node) => !knownIds.has(node.id) && node.name === name,
    )
    if (!added) return null
    setNotice({
      text: `${name} is added.`,
      onUndo: async () =>
        undoChange(
          // Refused when it holds something or was changed by now, so nothing else goes with it.
          async () =>
            removeMutation.mutateAsync({
              nodeId: added.id,
              onlyAsAdded: { name: added.name, parentId },
            }),
          `${name} is removed again.`,
        ),
    })
    return added.id
  }

  /** Gives a skill another name. Its place is not sent, because another tab can have changed it.
   * @throws A refusal, for {@link SkillNameDialog} to explain.
   * @example await renameSkill({ id: 3, name: 'Git', parentId: null }, 'Reviews')
   */
  const renameSkill = async (
    { id, name: oldName }: NamedSkill,
    name: SkillNodeName,
  ): Promise<void> => {
    await renameMutation.mutateAsync({ nodeId: id, name })
    setNotice({
      text: `${oldName} is called ${name} now.`,
      onUndo: async () =>
        undoChange(
          async () =>
            renameMutation.mutateAsync({
              nodeId: id,
              name: oldName,
              expected: { name },
            }),
          `${name} is called ${oldName} again.`,
        ),
    })
  }

  /** Puts a skill into another one, or lets it stand on its own.
   * @throws A refusal, for {@link SkillNameDialog} to explain.
   * @example await moveSkill({ id: 3, name: 'Git', parentId: null }, 1)
   */
  const moveSkill = async (
    { id, name, parentId: oldParentId }: NamedSkill,
    parentId: SkillNodeId | null,
  ): Promise<void> => {
    await renameMutation.mutateAsync({ nodeId: id, parentId })
    const parent = tree?.nodes.find((node) => node.id === parentId)
    setNotice({
      text: parent
        ? `${name} is inside ${parent.name} now.`
        : `${name} stands on its own now.`,
      onUndo: async () =>
        undoChange(
          async () =>
            renameMutation.mutateAsync({
              nodeId: id,
              parentId: oldParentId,
              expected: { parentId },
            }),
          `${name} is in its old place again.`,
        ),
    })
  }

  /** Removes one skill. Undo brings it back with its lines and the skills inside.
   * @param nodeId - The skill.
   * @param takeOutLines - Whether its lines may go back to the ones without a skill.
   * @returns Whether it is gone; a second press while the first is on its way changes nothing.
   * @example await removeSkill(3, true)
   */
  const removeSkill = async (
    nodeId: SkillNodeId,
    takeOutLines: boolean,
  ): Promise<boolean> => {
    // A second press would be told that the skill is gone.
    if (removing.current.has(nodeId)) return false
    removing.current.add(nodeId)
    const name =
      tree?.nodes.find(({ id }) => id === nodeId)?.name ?? 'The skill'
    setNotice({ text: `Removing ${name}…` })
    try {
      // The answer says what went away. This page can be older than the skill.
      const { removed } = await removeMutation.mutateAsync({
        nodeId,
        takeOutLines,
      })
      setNotice({
        text: `${removed?.name ?? name} is removed.`,
        onUndo: removed
          ? async (): Promise<void> =>
              undoChange(
                async () => restoreMutation.mutateAsync(removed),
                `${removed.name} is back.`,
              )
          : undefined,
      })
      return true
    } catch (failure) {
      const problem = explainRefusal(failure)
      toast.error(problem)
      setNotice({ skillId: nodeId, text: '', problem })
      return false
    } finally {
      removing.current.delete(nodeId)
    }
  }

  /** Makes one skill for each category, for a tree without any.
   * @returns Whether it worked; a refusal is shown on the page.
   * @example await startFromCategories()
   */
  const startFromCategories = async (): Promise<boolean> => {
    try {
      const { nodes } = await startMutation.mutateAsync(undefined)
      setNotice({
        text: `${nodes.length} ${nodes.length === 1 ? 'skill is' : 'skills are'} made from your categories.`,
        onUndo: async () =>
          undoChange(
            async () =>
              clearMutation.mutateAsync({ nodeIds: nodes.map(({ id }) => id) }),
            'The skills are gone again.',
          ),
      })
      return true
    } catch (failure) {
      setNotice({ text: '', problem: explainRefusal(failure) })
      return false
    }
  }

  return {
    addSkill,
    renameSkill,
    moveSkill,
    removeSkill,
    startFromCategories,
    isStarting: startMutation.isPending,
  }
}
