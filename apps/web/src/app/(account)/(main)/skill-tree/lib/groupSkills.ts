import type { SkillNodeId } from './domain-types'

/** A skill with the ones below it. */
export interface SkillGroup<Skill> {
  skill: Skill
  children: SkillGroup<Skill>[]
}

/**
 * Sorts the skills of a tree into groups: every skill without a line to it from above, with all that hang below.
 *
 * {@link SkillGroups} draws one block for each. Lines that lead in a circle, which only broken data
 * could have, end where they meet a skill again, so no skill is ever missing or double.
 * @param skills - All skills, in the order to show them.
 * @param edges - Lines from a skill to the ones below it.
 * @returns The groups in the order of `skills`.
 * @example groupSkills([work, site], [{ fromNodeId: work.id, toNodeId: site.id }]) // => [{ skill: work, children: [{ skill: site, children: [] }] }]
 */
export function groupSkills<Skill extends { id: SkillNodeId }>(
  skills: readonly Skill[],
  edges: readonly { fromNodeId: SkillNodeId; toNodeId: SkillNodeId }[],
): SkillGroup<Skill>[] {
  const seen = new Set<SkillNodeId>()
  const toGroup = (skill: Skill): SkillGroup<Skill> => {
    seen.add(skill.id)
    const childIds = new Set(
      edges
        .filter(({ fromNodeId }) => fromNodeId === skill.id)
        .map(({ toNodeId }) => toNodeId),
    )
    const children: SkillGroup<Skill>[] = []
    for (const child of skills)
      if (childIds.has(child.id) && !seen.has(child.id))
        children.push(toGroup(child))
    return { skill, children }
  }

  const belowOthers = new Set(edges.map(({ toNodeId }) => toNodeId))
  const roots = skills.filter(({ id }) => !belowOthers.has(id))
  const groups = roots.map(toGroup)
  for (const skill of skills)
    if (!seen.has(skill.id)) groups.push(toGroup(skill))
  return groups
}

/**
 * Lists the skills of a tree from top to bottom, each with how deep it stands. Menus of skills use it, so
 * they have the order of the page.
 * @example listSkills(groups) // => [{ skill: work, depth: 0 }, { skill: site, depth: 1 }]
 */
export function listSkills<Skill>(
  groups: readonly SkillGroup<Skill>[],
  depth = 0,
): { skill: Skill; depth: number }[] {
  return groups.flatMap(({ skill, children }) => [
    { skill, depth },
    ...listSkills(children, depth + 1),
  ])
}
