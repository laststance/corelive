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

/** A skill to place: one that is there already has its id, a new one only its name. */
interface StartSkill {
  id?: number
  name: string
  /** The category that a new one stands for. */
  categoryId?: number
}

/** Skills that stand together: a category and its children, or one kept skill. */
interface StartGroup {
  skills: StartSkill[]
  /** Whether the first skill is the parent of the others. */
  hasParent: boolean
}

/**
 * Fills a tree with one skill per category of its owner, and lines from a category to its children.
 *
 * The first visit of {@link getMyTree} and {@link convertTemplateTree} call it. The names are copied
 * once: afterwards the skills are the person's own list.
 * @param tx - The transaction that made or locked the tree.
 * @param tree - The tree and its owner.
 * @param keptSkills - Skills that are there already; they get new places, and the lines of a category with the same name.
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
    // The skills point to them, so none may go before this is done.
    .for('key share')
  const groups = groupSkills(categories, keptSkills)
  const places = placeGroups(groups.map(({ skills }) => skills.length))
  const placedSkills = groups
    .flatMap(({ skills }) => skills)
    .map((skill, index) => ({ ...skill, ...places[index]! }))
  const newSkills = placedSkills.filter(({ id }) => id === undefined)

  const created =
    newSkills.length > 0
      ? await tx
          .insert(skillNodeTable)
          .values(
            newSkills.map(({ name, categoryId, x, y }) => ({
              skillTreeId: tree.id,
              categoryId,
              name,
              x,
              y,
            })),
          )
          .returning({ id: skillNodeTable.id, name: skillNodeTable.name })
      : []
  for (const { id, x, y } of placedSkills)
    if (id !== undefined)
      await tx
        .update(skillNodeTable)
        .set({ x, y })
        .where(eq(skillNodeTable.id, id))

  // New names are unique within the tree, so they find their ids whatever the order of the answer.
  const idByName = new Map(created.map(({ id, name }) => [name, id]))
  const idOf = ({ id, name }: StartSkill): number => id ?? idByName.get(name)!
  const edges = groups
    .filter(({ hasParent }) => hasParent)
    .flatMap(({ skills: [parent, ...children] }) =>
      children.map((child) => ({
        skillTreeId: tree.id,
        fromNodeId: idOf(parent!),
        toNodeId: idOf(child),
      })),
    )
  if (edges.length > 0) await tx.insert(nodeEdgeTable).values(edges)
}

/**
 * Sorts the owner's categories and the kept skills into groups, each name once and no more than the canvas can hold.
 * Top-level categories come first when a name or the room is short. A kept skill stands in for the
 * category with its name, so its tasks stay next to that category's children.
 * @param categories - The owner's categories in the order of the sidebar.
 * @param keptSkills - Skills that are there already; none of them is left out.
 * @returns One group per top-level category that has a name left, then the other kept skills one by one.
 * @example groupSkills([{ id: 1, name: 'Home', parentId: null }], []) // => [{ skills: [{ name: 'Home' }], hasParent: true }]
 */
function groupSkills(
  categories: { id: number; name: string; parentId: number | null }[],
  keptSkills: { id: number; name: string }[],
): StartGroup[] {
  const seen = new Set<string>()
  let room = SKILL_LIMIT - keptSkills.length
  /** Returns the skill for a category, or nothing when its name or the room is used up. */
  const take = (category: { id: number; name: string }): StartSkill[] => {
    const name = normalizeSkillName(category.name)
    if (seen.has(name)) return []
    const keptSkill = keptSkills.find(
      (skill) => normalizeSkillName(skill.name) === name,
    )
    // Kept skills have their room already.
    if (!keptSkill && room <= 0) return []
    seen.add(name)
    if (keptSkill) return [keptSkill]
    room--
    return [{ name: category.name, categoryId: category.id }]
  }

  // Before any child: "Work" itself matters more than a "Work" inside "Home".
  const groups = categories
    .filter(({ parentId }) => parentId === null)
    .map((root) => ({ root, parent: take(root) }))
    .map(({ root, parent }) => ({
      skills: [
        ...parent,
        ...categories
          .filter(({ parentId }) => parentId === root.id)
          .flatMap(take),
      ],
      hasParent: parent.length > 0,
    }))
    .filter(({ skills }) => skills.length > 0)
  const placedIds = new Set(
    groups.flatMap(({ skills }) => skills.map(({ id }) => id)),
  )
  return [
    ...groups,
    ...keptSkills
      .filter(({ id }) => !placedIds.has(id))
      .map((skill) => ({ skills: [skill], hasParent: false })),
  ]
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
