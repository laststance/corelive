import type { LocalCategory } from '@corelive/desktop-contract/offline-workspace-v2'
import { Button } from '@corelive/live-editor/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@corelive/live-editor/ui/popover'
import { useState, type ComponentProps } from 'react'

import { CategoryList } from './editor/CategoryList'

/**
 * The button "Change category" of a finished line, with the categories below it and the current one checked.
 *
 * {@link FinishedLineRow} shows it. Nothing is chosen before: the menu starts on the category that the line has,
 * so Return changes nothing. Categories for notes are left out, because nothing is finished there.
 * @param currentId - The category of the line, or null when CoreLive does not know it.
 * @param onChoose - Gets another category than the current one.
 * @example <CategoryMenu categories={categories} currentId={line.categoryId} onChoose={move} disabled={false} />
 */
export function CategoryMenu({
  categories,
  currentId,
  onChoose,
  ...button
}: {
  categories: LocalCategory[]
  currentId: string | null
  onChoose: (categoryId: string) => Promise<void>
} & ComponentProps<typeof Button>) {
  const [isOpen, setIsOpen] = useState(false)
  /** How often the menu was opened. Each time has a new list, see {@link CategoryList}. */
  const [opening, setOpening] = useState(0)
  /** A list can have a thousand rows, so a menu is only made for the row that somebody asks. */
  const [isNeeded, setIsNeeded] = useState(false)
  // A category that only holds old lines is no place to go to, but a line can leave it.
  const places = categories.filter(
    ({ id, removed, historical, notesOnly }) =>
      !removed && !historical && (!notesOnly || id === currentId),
  )
  if (!places.some(({ id }) => id !== currentId)) return null
  if (!isNeeded)
    return (
      <Button
        {...button}
        aria-haspopup="dialog"
        aria-expanded={false}
        onClick={() => {
          setIsNeeded(true)
          setIsOpen(true)
        }}
      >
        Change category
      </Button>
    )
  return (
    <Popover
      open={isOpen}
      onOpenChange={(open) => {
        setIsOpen(open)
        if (open) setOpening((count) => count + 1)
      }}
    >
      <PopoverTrigger asChild>
        <Button {...button}>Change category</Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        className="max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-1rem)] p-0"
      >
        <CategoryList
          key={opening}
          categories={places}
          currentId={currentId}
          currentLabel="Current category"
          onChoose={(id) => {
            setIsOpen(false)
            if (id !== currentId) void onChoose(id)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
