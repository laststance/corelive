import { useSyncExternalStore } from 'react'

import type { CategoryColor, DeletedCategory } from '@/server/schemas/category'

/** What takes the last change of a category back. */
export type CategoryUndo =
  | { kind: 'create'; id: number; name: string }
  | {
      kind: 'edit'
      id: number
      /** How it was before. */
      data: { name?: string; color: CategoryColor; parentId?: number | null }
    }
  | {
      kind: 'delete'
      deleted: DeletedCategory
      /** The journal showed this category, and shows the one with its lines since. */
      wasShown: boolean
    }

/** News about the last change of a category, with its way back when there is one. */
interface CategoryNotice {
  text: string
  undo?: CategoryUndo
}

let notice: CategoryNotice | null = null
const listeners = new Set<() => void>()

/**
 * Says what became of a change of the categories.
 *
 * The forms call it after the server has answered. The news live outside of them, because each form is gone
 * by then: {@link CategoryNoticeLine} shows them in "Manage categories" and, after that, in the sidebar.
 * @param next - The news, or null to take them away.
 * @example setCategoryNotice({ text: 'Garden is added.', undo: { kind: 'create', id: 9, name: 'Garden' } })
 */
export function setCategoryNotice(next: CategoryNotice | null): void {
  notice = next
  for (const listener of listeners) listener()
}

/** Takes news away that offer nothing to press, when the place they were said in closes.
 * @example forgetPlainNotice()
 */
export function forgetPlainNotice(): void {
  if (notice && !notice.undo) setCategoryNotice(null)
}

/** Subscribes {@link useCategoryNotice} to {@link setCategoryNotice}. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return (): void => {
    listeners.delete(listener)
  }
}

/** Reads the news about the last change of a category.
 * @returns The news, or null; always null on the server.
 * @example const notice = useCategoryNotice()
 */
export function useCategoryNotice(): CategoryNotice | null {
  return useSyncExternalStore(
    subscribe,
    () => notice,
    () => null,
  )
}
