'use client'

import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import type { SkillGroup } from '../lib/groupSkills'

import type { CanvasNode } from './SkillNodeCircle'

/**
 * Draws the skills as a tree: one block for each skill at the top, with the ones below it on a branch.
 *
 * {@link SkillTreeView} renders it. The blocks fill the width they get, from one column on a phone to
 * three or four on a wide screen, so every skill is in view and none stands beside the page.
 * @param groups - The skills in their groups.
 * @param renderSkill - Draws one skill; the page knows what is open and what happens on a press.
 * @example <SkillGroups groups={groupSkills(skills, edges)} renderSkill={(skill) => <SkillNodeCircle node={skill} />} />
 */
export function SkillGroups({
  groups,
  renderSkill,
}: {
  groups: SkillGroup<CanvasNode>[]
  renderSkill: (skill: CanvasNode, isTop: boolean) => ReactNode
}) {
  return (
    <ul
      aria-label="Skills"
      className="grid items-start gap-x-10 gap-y-8 [grid-template-columns:repeat(auto-fill,minmax(min(100%,17rem),1fr))]"
    >
      {groups.map((group) => (
        <li key={group.skill.id} className="min-w-0">
          <div className="relative">
            {renderSkill(group.skill, true)}
            {group.children.length > 0 ? (
              // A long name makes the row higher; the line then still starts at the circle.
              <span
                aria-hidden="true"
                className="pointer-coarse:top-10 absolute bottom-0 left-6 top-[2.375rem] border-l border-muted-foreground"
              />
            ) : null}
          </div>
          <Branch groups={group.children} renderSkill={renderSkill} />
        </li>
      ))}
    </ul>
  )
}

/** The skills below another one, each at the end of a line that comes from it.
 * @example <Branch groups={group.children} renderSkill={renderSkill} />
 */
function Branch({
  groups,
  renderSkill,
}: {
  groups: SkillGroup<CanvasNode>[]
  renderSkill: (skill: CanvasNode, isTop: boolean) => ReactNode
}) {
  if (groups.length === 0) return null
  return (
    // The middle of the circle above: 8px of padding and half of its 32px.
    <ul className="ml-6">
      {groups.map((group, index) => (
        <li key={group.skill.id} className="relative pl-3">
          <span
            aria-hidden="true"
            className={cn(
              'absolute left-0 top-0 border-l border-muted-foreground',
              // The last line ends where its branch turns off.
              index === groups.length - 1
                ? 'pointer-coarse:h-[1.375rem] h-5'
                : 'h-full',
            )}
          />
          <span
            aria-hidden="true"
            className="pointer-coarse:top-[1.375rem] absolute left-0 top-5 w-4 border-t border-muted-foreground"
          />
          {renderSkill(group.skill, false)}
          <Branch groups={group.children} renderSkill={renderSkill} />
        </li>
      ))}
    </ul>
  )
}
