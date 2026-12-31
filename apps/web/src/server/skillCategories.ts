import { eq, sql } from 'drizzle-orm'

import { categoryTable, nodeEdgeTable, skillNodeTable } from '@/db/schema'
import type { runTransaction } from '@/db/transaction'
import { normalizeSkillName } from '@/server/normalizeSkillName'

type Transaction = Parameters<Parameters<typeof runTransaction>[0]>[0]

/** A tree and the categories of its owner, as far as the two belong together. */
interface SkillCategories {
  categories: { id: number; name: string; parentId: number | null }[]
  /** `categoryId` is the category that a skill started from, as far as it is known. */
  skills: { id: number; name: string; categoryId: number | null }[]
  edges: { fromNodeId: number; toNodeId: number }[]
}

/**
 * Reads what {@link matchSkills} compares. `sortByCategory` and `renameSkill` call it in their transaction.
 * @example const tree = await readSkillCategories(tx, treeId, userId)
 */
export async function readSkillCategories(
  tx: Transaction,
  treeId: number,
  userId: number,
): Promise<SkillCategories> {
  const skills = await tx
    .select({
      id: skillNodeTable.id,
      name: skillNodeTable.name,
      categoryId: skillNodeTable.categoryId,
    })
    .from(skillNodeTable)
    .where(eq(skillNodeTable.skillTreeId, treeId))
  const categories = await tx
    .select({
      id: categoryTable.id,
      name: categoryTable.name,
      parentId: categoryTable.parentId,
    })
    .from(categoryTable)
    .where(eq(categoryTable.userId, userId))
  const edges = await tx
    .select({
      fromNodeId: nodeEdgeTable.fromNodeId,
      toNodeId: nodeEdgeTable.toNodeId,
    })
    .from(nodeEdgeTable)
    .where(eq(nodeEdgeTable.skillTreeId, treeId))
  return { categories, skills, edges }
}

/**
 * Finds the skill that stands for each category. `sortByCategory` asks it once for all lines.
 *
 * The name decides first, because a person who adds a skill "Work" wants the lines of "Work" there. Without such a
 * name it is the skill that started from the category: the page itself asks people to rename their skills. That
 * counts only as long as the present name is the one of no category, or the skill would stand for two.
 *
 * "Work / Meetings" and "Home / Meetings" are two categories, but a tree has each name once. The skill
 * belongs to the one whose parent it stands below. The other one, and a category without a skill of its
 * own, use the skill of their parent, so no line lands in a part of the tree where it does not belong.
 * @returns `skillByCategory` has the skill of each category that has one. `ownCategories` has the category of each
 * skill that stands for exactly one itself.
 * @example matchSkills({ categories, skills, edges }).skillByCategory.get(12) // => 3
 */
export function matchSkills({ categories, skills, edges }: SkillCategories): {
  skillByCategory: Map<number | null, number>
  ownCategories: Map<number, number>
} {
  const skillByName = new Map(
    skills.map((skill) => [normalizeSkillName(skill.name), skill]),
  )
  const categoryNames = new Set(
    categories.map(({ name }) => normalizeSkillName(name)),
  )
  const skillByOrigin = new Map(
    skills.flatMap((skill) =>
      skill.categoryId === null ||
      categoryNames.has(normalizeSkillName(skill.name))
        ? []
        : [[skill.categoryId, skill] as const],
    ),
  )
  const parentOf = new Map(
    edges.map(({ fromNodeId, toNodeId }) => [toNodeId, fromNodeId]),
  )
  const rootNames = new Set(
    categories
      .filter(({ parentId }) => parentId === null)
      .map(({ name }) => normalizeSkillName(name)),
  )
  const matches = new Map<number | null, number>()
  for (const category of categories) {
    if (category.parentId !== null) continue
    const skill =
      skillByName.get(normalizeSkillName(category.name)) ??
      skillByOrigin.get(category.id)
    if (skill) matches.set(category.id, skill.id)
  }
  const children = categories.filter(({ parentId }) => parentId !== null)
  const matchesOfChildren = new Map<number, number>()
  const ownMatches = new Map(matches)
  /** Categories whose skill stands below the one of their parent. No other category has a better claim to it. */
  const inParent = new Set<number>()
  for (const category of children) {
    const name = normalizeSkillName(category.name)
    const skill = skillByName.get(name)
    const parentSkill = matches.get(category.parentId)
    const skillAbove = skill && parentOf.get(skill.id)
    const namesakes = children.filter(
      (other) => normalizeSkillName(other.name) === name,
    )
    const isInParent = skillAbove !== undefined && skillAbove === parentSkill
    const isOwn =
      skill !== undefined &&
      (isInParent ||
        (!rootNames.has(name) &&
          // Without a second category of this name, a person can put the skill anywhere, or rename the one above.
          (namesakes.length === 1 ||
            // A skill that was added by hand stands in no other one, and then only its name counts.
            skillAbove === undefined ||
            // The skill above has another name now: only the category that lost its parent in this way fits.
            (parentSkill === undefined &&
              !namesakes.some(
                ({ parentId }) => matches.get(parentId) === skillAbove,
              )))))
    const ownSkill = isOwn ? skill.id : skillByOrigin.get(category.id)?.id
    if (ownSkill !== undefined) ownMatches.set(category.id, ownSkill)
    if (isInParent) inParent.add(category.id)
    const match = ownSkill ?? parentSkill
    if (match !== undefined) matchesOfChildren.set(category.id, match)
  }
  const ownCategories = new Map<number, number>()
  for (const { id: skillId } of skills) {
    const candidates = [...ownMatches].flatMap(([categoryId, matchedId]) =>
      categoryId !== null && matchedId === skillId ? [categoryId] : [],
    )
    const [best, ...others] = candidates.filter(
      (categoryId) => candidates.length === 1 || inParent.has(categoryId),
    )
    // One name can fit two categories, below two parents. Then nobody can say which one is meant.
    if (best !== undefined && others.length === 0)
      ownCategories.set(skillId, best)
  }
  return {
    skillByCategory: new Map([...matches, ...matchesOfChildren]),
    ownCategories,
  }
}

/**
 * Writes down which category a skill stands for, before its name or the one of the category changes.
 *
 * Trees from before the column know nothing about it. They learn it at the next new name of a skill and at the next
 * "Add all by category"; a category that gets another name before that is lost to them. What is known already
 * stays, unless the skill that is about to change has borne the name of another category since: the last name that
 * somebody chose says best what it holds. A category that another skill of the tree started from is
 * left out, so that each has one skill at most. The caller holds the lock on the tree.
 * @param ownCategories - From {@link matchSkills}, or the one category that a restored skill brings along.
 * @param onlyId - The skill that is about to change; without it, all of them learn.
 * @example await rememberCategories(tx, tree.skills, matchSkills(tree).ownCategories, nodeId)
 */
export async function rememberCategories(
  tx: Transaction,
  skills: SkillCategories['skills'],
  ownCategories: ReadonlyMap<number, number>,
  onlyId?: number,
): Promise<void> {
  const remembered = new Set(skills.map(({ categoryId }) => categoryId))
  for (const { id, categoryId } of skills) {
    const ownCategory = ownCategories.get(id)
    if (ownCategory === undefined || remembered.has(ownCategory)) continue
    if (onlyId === undefined ? categoryId !== null : id !== onlyId) continue
    remembered.add(ownCategory)
    await tx
      .update(skillNodeTable)
      // It can be deleted at this very moment, and then there is nothing to remember.
      .set({
        categoryId: sql`(SELECT "id" FROM "Category" WHERE "id" = ${ownCategory} FOR KEY SHARE)`,
      })
      .where(eq(skillNodeTable.id, id))
  }
}
