import type { ReactNode } from 'react'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

import type { SkillNodeId, SkillNodeName } from '../lib/domain-types'

/** One entry of {@link SkillMenu}. */
export interface MenuSkill {
  id: SkillNodeId
  name: SkillNodeName
  depth: number
  isHere: boolean
}

/**
 * Asks to which skill something goes, in the order of the tree.
 * {@link NodePopover} opens it for one line and for all checked ones.
 * @param skills - All skills; `depth` is 1 for one that stands in another. The one marked `isHere` holds
 *   the lines already. It cannot be chosen, but without it the ones inside it would stand below another.
 * @param onSelect - Called with the chosen skill.
 * @param onNewSkill - Asks for a new skill, which then gets the lines.
 * @param children - The button that opens the menu.
 * @example <SkillMenu skills={skills} onSelect={move}><Button>Move</Button></SkillMenu>
 */
export function SkillMenu({
  skills,
  onSelect,
  onNewSkill,
  children,
}: {
  skills: MenuSkill[]
  onSelect: (skillId: SkillNodeId) => void
  onNewSkill?: () => void
  children: ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        collisionPadding={16}
        // Half a row at the end shows that the menu goes on.
        className="pointer-coarse:max-h-[20.25rem] max-h-[19.25rem] max-w-64 overflow-y-auto"
      >
        <DropdownMenuLabel>Move to</DropdownMenuLabel>
        {skills.map((skill) => (
          <DropdownMenuItem
            key={skill.id}
            disabled={skill.isHere}
            className={cn(skill.depth > 0 && 'pl-6')}
            onSelect={() => onSelect(skill.id)}
          >
            <span className="truncate">{skill.name}</span>
          </DropdownMenuItem>
        ))}
        {onNewSkill ? (
          <DropdownMenuItem onSelect={onNewSkill}>New skill…</DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
