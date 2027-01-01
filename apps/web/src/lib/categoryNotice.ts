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

/** A change of a category, with the way back. */
interface CategoryStep {
  text: string
  undo: CategoryUndo
}

/** What the changes of this visit have to say. */
interface CategoryNews {
  /** Something without a way back, such as what an Undo did. The next change takes its place. */
  text: string | null
  /** The changes that can still be taken back, oldest first. */
  steps: readonly CategoryStep[]
}

const NO_NEWS: CategoryNews = { text: null, steps: [] }

/**
 * The news of each account. An account has a query client of its own, so the next person in this tab never sees
 * a name of the one before, also when an answer arrives after the sign-out.
 */
const newsByAccount = new WeakMap<QueryClient, CategoryNews>()
const listeners = new Set<() => void>()

/** Keeps the news of an account and tells everybody who shows them. */
function setNews(queryClient: QueryClient, news: CategoryNews): void {
  newsByAccount.set(queryClient, news)
  for (const listener of listeners) listener()
}

/**
 * Says what became of a change of the categories.
 *
 * The forms call it after the server has answered. The news live outside of them, because each form is gone
 * by then: `CategoryNoticeLine` shows them in "Manage categories" and at the end of the sidebar.
 * @param queryClient - The one that the change was sent with.
 * @param notice - The news. With `undo` it is one more step that can be taken back.
 * @example setCategoryNotice(queryClient, { text: 'Garden is added.', undo: { kind: 'create', id: 9, name: 'Garden' } })
 */
export function setCategoryNotice(
  queryClient: QueryClient,
  { text, undo }: { text: string; undo?: CategoryUndo },
): void {
  const { steps } = newsByAccount.get(queryClient) ?? NO_NEWS
  setNews(
    queryClient,
    undo ? { text: null, steps: [...steps, { text, undo }] } : { text, steps },
  )
}

/** Takes a step away that was taken back, and says what that did. The step before it is the next one.
 * @example finishCategoryUndo(queryClient, step, 'Work is back with its lines.')
 */
export function finishCategoryUndo(
  queryClient: QueryClient,
  undone: CategoryStep,
  text: string,
): void {
  const { steps } = newsByAccount.get(queryClient) ?? NO_NEWS
  setNews(queryClient, { text, steps: steps.filter((step) => step !== undone) })
}

/** Takes news away that offer nothing to press, when a person goes on to something else.
 * @example forgetPlainNotice(queryClient)
 */
export function forgetPlainNotice(queryClient: QueryClient): void {
  const news = newsByAccount.get(queryClient)
  if (news?.text) setNews(queryClient, { ...news, text: null })
}

/** Forgets all news and the typed name of an account, when a person signs out.
 * @example forgetCategoryNews(queryClient)
 */
export function forgetCategoryNews(queryClient: QueryClient): void {
  drafts.delete(queryClient)
  setNews(queryClient, NO_NEWS)
}

/** Subscribes {@link useCategoryNews}. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return (): void => {
    listeners.delete(listener)
  }
}

/** Reads the news about the categories of this account.
 * @returns The news; none on the server.
 * @example const { text, steps } = useCategoryNews()
 */
export function useCategoryNews(): CategoryNews {
  const queryClient = useQueryClient()
  return useSyncExternalStore(
    subscribe,
    () => newsByAccount.get(queryClient) ?? NO_NEWS,
    () => NO_NEWS,
  )
}

const drafts = new WeakMap<QueryClient, { current: string | null }>()

/**
 * A name for a new category that was typed and not saved, for the next time a form opens.
 *
 * The form of the sidebar goes away with the sidebar of a phone, so the name cannot live in it. "Manage
 * categories" has the same one.
 * @returns A box that a form reads and writes; null means that nothing was typed.
 * @example const draftRef = useCategoryDraft()
 */
export function useCategoryDraft(): { current: string | null } {
  const queryClient = useQueryClient()
  const draft = drafts.get(queryClient) ?? { current: null }
  drafts.set(queryClient, draft)
  return draft
}
