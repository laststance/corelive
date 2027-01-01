import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

import type {
  CategoryColor,
  DeletedCategory,
  RestoredCategory,
} from '@/server/schemas/category'

/** What a person can change about a category. */
type CategoryValues = Partial<{
  name: string
  color: CategoryColor
  parentId: number | null
}>

/** What takes the last change of a category back. */
export type CategoryUndo =
  | { kind: 'create'; id: number; after: CategoryValues & { name: string } }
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
      /** The address that the page went to, when the journal showed this category. */
      shownAt: string | null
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
  /** The Undo that waits for its answer. Every line that shows the news knows it, also on the next page. */
  undoing: CategoryStep | null
  /** Why the last Undo did not work; it can be pressed again. */
  refusal: { step: CategoryStep; reason: string } | null
}

const NO_NEWS: CategoryNews = {
  text: null,
  steps: [],
  undoing: null,
  refusal: null,
}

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
 * @example setCategoryNotice(queryClient, { text: 'Garden is added.', undo: { kind: 'create', id: 9, after: { name: 'Garden' } } })
 */
export function setCategoryNotice(
  queryClient: QueryClient,
  { text, undo }: { text: string; undo?: CategoryUndo },
): void {
  const news = readCategoryNews(queryClient)
  setNews(queryClient, {
    ...news,
    ...(undo
      ? { text: null, steps: [...news.steps, { text, undo }] }
      : { text }),
  })
}

/** Says that an Undo is on its way.
 * @example beginCategoryUndo(queryClient, step)
 */
export function beginCategoryUndo(
  queryClient: QueryClient,
  undoing: CategoryStep,
): void {
  setNews(queryClient, {
    ...readCategoryNews(queryClient),
    undoing,
    refusal: null,
  })
}

/** Says why an Undo did not work. The step stays, and can be taken back again.
 * @example refuseCategoryUndo(queryClient, step, 'CoreLive Dashboard could not be reached.')
 */
export function refuseCategoryUndo(
  queryClient: QueryClient,
  step: CategoryStep,
  reason: string,
): void {
  setNews(queryClient, {
    ...readCategoryNews(queryClient),
    undoing: null,
    refusal: { step, reason },
  })
}

/**
 * Takes a step away that is over, and says what became of it. The step before it is the next one.
 * @param restored - What came back, when the step was a deletion.
 * @example finishCategoryUndo(queryClient, step, 'Work is back with its 86 finished lines.', restored)
 */
export function finishCategoryUndo(
  queryClient: QueryClient,
  undone: CategoryStep,
  text: string,
  restored?: RestoredCategory,
): void {
  const steps = readCategoryNews(queryClient).steps.filter(
    (step) => step !== undone,
  )
  setNews(queryClient, {
    ...NO_NEWS,
    text,
    steps:
      restored && undone.undo.kind === 'delete'
        ? learnRevisions(steps, undone.undo.deleted.lines, restored.lines)
        : steps,
  })
}

/**
 * Tells the deletions before one that was undone the new numbers of its lines.
 *
 * Each deletion and each Undo gives a line its next revision, and the server puts a line back only when it
 * has the number that the deletion left. So the numbers before have to follow, or the lines of the first of
 * two deletions never come back. A line that a Mac has changed in between has a gap in its numbers, and
 * stays where the Mac wants it.
 * @example learnRevisions(steps, [[7, 3]], [[7, 4]]) // => a deletion that left line 7 at 2 has 3 now
 */
function learnRevisions(
  steps: CategoryStep[],
  undoneLines: DeletedCategory['lines'],
  restoredLines: RestoredCategory['lines'],
): CategoryStep[] {
  const restored = new Map(restoredLines)
  /** For each line: the number that the deletion before must have left, and how far all numbers move. */
  const links = new Map<number, { left: number; shift: number }>()
  for (const [id, revision] of undoneLines) {
    const now = restored.get(id)
    if (revision !== null && now)
      links.set(id, { left: revision - 1, shift: now - (revision - 1) })
  }
  return steps
    .toReversed()
    .map((step) => {
      if (step.undo.kind !== 'delete') return step
      const { deleted } = step.undo
      const lines = deleted.lines.map(
        ([id, revision]): [number, number | null] => {
          const link = links.get(id)
          if (!link || revision !== link.left) {
            links.delete(id)
            return [id, revision]
          }
          links.set(id, { ...link, left: revision - 1 })
          return [id, revision + link.shift]
        },
      )
      return { ...step, undo: { ...step.undo, deleted: { ...deleted, lines } } }
    })
    .toReversed()
}

/** Takes all news away, with every way back, because the person who read them says so.
 * @example putNewsAway(queryClient)
 */
export const putNewsAway = (queryClient: QueryClient): void =>
  setNews(queryClient, NO_NEWS)

/** Takes news away that offer nothing to press, when a person goes on to something else.
 * @example forgetPlainNotice(queryClient)
 */
export function forgetPlainNotice(queryClient: QueryClient): void {
  const news = newsByAccount.get(queryClient)
  if (news?.text) setNews(queryClient, { ...news, text: null })
}

/** Accounts that somebody has signed out of. The next one in this tab has a query client of its own. */
const forgottenAccounts = new WeakSet<QueryClient>()

/** Whether a person has signed out of the account that a request was sent with.
 * `useCategoryMutations` asks it before it shows a late refusal, which can name a category.
 * @example if (!isAccountForgotten(queryClient)) toast.error(message)
 */
export function isAccountForgotten(queryClient: QueryClient): boolean {
  return forgottenAccounts.has(queryClient)
}

/** Forgets all news and the typed name of an account, when a person signs out.
 * @example forgetCategoryNews(queryClient)
 */
export function forgetCategoryNews(queryClient: QueryClient): void {
  forgottenAccounts.add(queryClient)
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

/** Reads the news of an account once. {@link useCategoryNews} follows them.
 * @example readCategoryNews(queryClient).steps.at(-1)
 */
export function readCategoryNews(queryClient: QueryClient): CategoryNews {
  return newsByAccount.get(queryClient) ?? NO_NEWS
}

/** Reads the news about the categories of this account.
 * @returns The news; none on the server.
 * @example const { text, steps } = useCategoryNews()
 */
export function useCategoryNews(): CategoryNews {
  const queryClient = useQueryClient()
  return useSyncExternalStore(
    subscribe,
    () => readCategoryNews(queryClient),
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
