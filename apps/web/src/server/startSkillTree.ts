import { asc, eq, inArray, notInArray, and } from 'drizzle-orm'

import {
  categoryTable,
  nodeAssignmentTable,
  nodeEdgeTable,
  skillNodeTable,
  skillTreeTable,
} from '@/db/schema'
import type { runTransaction } from '@/db/transaction'
import { normalizeSkillName } from '@/server/normalizeSkillName'
import { placeGroups, SKILL_LIMIT } from '@/server/skillPlaces'

/** What a new tree is called. */
export const SKILL_TREE_NAME = 'Skill Tree'
/** Trees from before #267 got the same 28 "Backend Developer Core" skills; this key marks them. */
export const OLD_TEMPLATE_KEY = 'backend-developer-core'

type Transaction = Parameters<Parameters<typeof runTransaction>[0]>[0]

/** Skills that stand together: a category and its children, or one kept skill. */
interface StartGroup {
  names: string[]
  /** Whether the first name is the parent of the others. */
  hasParent: boolean
}

/**
 * Fills a tree with one skill per category of its owner, and lines from a category to its children.
 *
 * The first visit of {@link getMyTree} and {@link convertTemplateTree} call it. The names are copied
 * once: afterwards the skills are the person's own list.
 * @param tx - The transaction that made or locked the tree.
 * @param tree - The tree and its owner.
 * @param keptSkills - Skills that are there already; they get new places after the categories.
 * @example await startSkillNodes(tx, tree, [])
 */
export async function startSkillNodes(
  tx: Transaction,
  tree: { id: number; userId: number },
  keptSkills: { id: number; name: string }[],
): Promise<void> {
  const categories = await tx
    .select({
      id: categoryTable.id,
      name: categoryTable.name,
      parentId: categoryTable.parentId,
    })
    .from(categoryTable)
    .where(eq(categoryTable.userId, tree.userId))
    .orderBy(asc(categoryTable.createdAt), asc(categoryTable.id))
  const groups = groupCategoryNames(
    categories,
    keptSkills.map(({ name }) => name),
  )
  const places = placeGroups([
    ...groups.map(({ names }) => names.length),
    ...keptSkills.map(() => 1),
  ])
  const names = groups.flatMap((group) => group.names)

  if (names.length > 0) {
    const created = await tx
      .insert(skillNodeTable)
      .values(
        names.map((name, index) => ({
          skillTreeId: tree.id,
          name,
          ...places[index]!,
        })),
      )
      .returning({ id: skillNodeTable.id, name: skillNodeTable.name })
    // Names are unique within the tree, so they find the new ids whatever the order of the answer.
    const idByName = new Map(created.map(({ id, name }) => [name, id]))
    const edges = groups
      .filter(({ hasParent }) => hasParent)
      .flatMap(({ names: [parent, ...children] }) =>
        children.map((child) => ({
          skillTreeId: tree.id,
          fromNodeId: idByName.get(parent!)!,
          toNodeId: idByName.get(child)!,
        })),
      )
    if (edges.length > 0) await tx.insert(nodeEdgeTable).values(edges)
  }

  for (const [index, { id }] of keptSkills.entries())
    await tx
      .update(skillNodeTable)
      .set(places[names.length + index]!)
      .where(eq(skillNodeTable.id, id))
}

/**
 * Sorts category names into groups, each name once and no more than the canvas can hold.
 * Top-level categories come first when a name or the room is short.
 * @param categories - The owner's categories in the order of the sidebar.
 * @param keptNames - Names that are skills already; they also use up room.
 * @returns One group per top-level category that has a name left.
 * @example groupCategoryNames([{ id: 1, name: 'Home', parentId: null }], []) // => [{ names: ['Home'], hasParent: true }]
 */
function groupCategoryNames(
  categories: { id: number; name: string; parentId: number | null }[],
  keptNames: string[],
): StartGroup[] {
  const seen = new Set(keptNames.map(normalizeSkillName))
  let room = SKILL_LIMIT - keptNames.length
  const take = (name: string): boolean => {
    if (room <= 0 || seen.has(normalizeSkillName(name))) return false
    seen.add(normalizeSkillName(name))
    room--
    return true
  }

  const roots = categories.filter(({ parentId }) => parentId === null)
  // Before any child: "Work" itself matters more than a "Work" inside "Home".
  const takenRoots = new Set(roots.filter(({ name }) => take(name)))

  return roots
    .map((root) => {
      const hasParent = takenRoots.has(root)
      const children = categories
        .filter(({ parentId, name }) => parentId === root.id && take(name))
        .map(({ name }) => name)
      return {
        names: hasParent ? [root.name, ...children] : children,
        hasParent,
      }
    })
    .filter(({ names }) => names.length > 0)
}

/**
 * Turns a tree with the old fixed skills into the owner's own, once.
 *
 * The skill procedures call it when they meet {@link OLD_TEMPLATE_KEY}, before they read or change a
 * skill. Skills with tasks stay with all of them; the untouched ones held nothing a person had made.
 * @param tx - The transaction that holds the lock on the tree's row.
 * @param tree - The locked tree.
 * @param changedSkillId - A skill the person is changing right now; it stays although it has no tasks.
 * @example await convertTemplateTree(tx, tree)
 */
export async function convertTemplateTree(
  tx: Transaction,
  tree: { id: number; userId: number },
  changedSkillId?: number,
): Promise<void> {
  // Locked, so a task that is being assigned right now is either seen below or refused.
  const skills = await tx
    .select({ id: skillNodeTable.id, name: skillNodeTable.name })
    .from(skillNodeTable)
    .where(eq(skillNodeTable.skillTreeId, tree.id))
    .orderBy(asc(skillNodeTable.id))
    .for('update')
  const used = await tx
    .selectDistinct({ nodeId: nodeAssignmentTable.nodeId })
    .from(nodeAssignmentTable)
    .where(
      inArray(
        nodeAssignmentTable.nodeId,
        skills.map(({ id }) => id),
      ),
    )
  const usedIds = new Set(used.map(({ nodeId }) => nodeId))
  const keptSkills = skills.filter(
    ({ id }) => usedIds.has(id) || id === changedSkillId,
  )

  // Lines first: their foreign keys do not cascade.
  await tx.delete(nodeEdgeTable).where(eq(nodeEdgeTable.skillTreeId, tree.id))
  await tx.delete(skillNodeTable).where(
    and(
      eq(skillNodeTable.skillTreeId, tree.id),
      notInArray(
        skillNodeTable.id,
        keptSkills.map(({ id }) => id),
      ),
    ),
  )
  await tx
    .update(skillTreeTable)
    .set({ name: SKILL_TREE_NAME, templateKey: null })
    .where(eq(skillTreeTable.id, tree.id))
  await startSkillNodes(tx, tree, keptSkills)
}
