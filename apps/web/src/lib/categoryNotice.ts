import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

import type { CategoryColor, DeletedCategory } from '@/server/schemas/category'

/** What a person can change about a category. */
type CategoryValues = Partial<{
  name: string
  color: CategoryColor
  parentId: number | null
}>

/** What takes the last change of a category back. */
export type CategoryUndo =
  | { kind: 'create'; id: number; name: string }
  | {
      kind: 'edit'
      id: number
      /** What was changed, as it was before. */
      before: CategoryValues
      /** What was changed, as it is now. Undo leaves it alone when somebody else has changed it since. */
      after: CategoryValues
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

/**
 * The news of each account. An account has a query client of its own, so the next person in this tab never sees
 * a name of the one before, also when an answer arrives after the sign-out.
 */
const notices = new WeakMap<QueryClient, CategoryNotice>()
const listeners = new Set<() => void>()

/**
 * Says what became of a change of the categories.
 *
 * The forms call it after the server has answered. The news live outside of them, because each form is gone
 * by then: `CategoryNoticeLine` shows them in "Manage categories" and, after that, in the sidebar.
 * @param queryClient - The one that the change was sent with.
 * @param next - The news, or null to take them away.
 * @example setCategoryNotice(queryClient, { text: 'Garden is added.', undo: { kind: 'create', id: 9, name: 'Garden' } })
 */
export function setCategoryNotice(
  queryClient: QueryClient,
  next: CategoryNotice | null,
): void {
  if (next) notices.set(queryClient, next)
  else notices.delete(queryClient)
  for (const listener of listeners) listener()
}

/** Takes news away that offer nothing to press, when the place they were said in closes.
 * @example forgetPlainNotice(queryClient)
 */
export function forgetPlainNotice(queryClient: QueryClient): void {
  const notice = notices.get(queryClient)
  if (notice && !notice.undo) setCategoryNotice(queryClient, null)
}

/** Subscribes {@link useCategoryNotice} to {@link setCategoryNotice}. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return (): void => {
    listeners.delete(listener)
  }
}

/** Reads the news about the last change of a category in this account.
 * @returns The news, or null; always null on the server.
 * @example const notice = useCategoryNotice()
 */
export function useCategoryNotice(): CategoryNotice | null {
  const queryClient = useQueryClient()
  return useSyncExternalStore(
    subscribe,
    () => notices.get(queryClient) ?? null,
    () => null,
  )
}
