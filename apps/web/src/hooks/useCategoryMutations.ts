'use client'

import { ORPCError } from '@orpc/client'
import {
  onlineManager,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  broadcastCategorySync,
  invalidateCategoryViews,
} from '@/lib/category-sync-channel'
import { isAccountForgotten } from '@/lib/categoryNotice'
import { CATEGORY_OFFLINE } from '@/lib/categoryOffline'
import { orpc } from '@/lib/orpc/client-query'
import {
  CATEGORY_DELETE_NOT_FOUND_REASON,
  type CategoryDeleteNotFoundReason,
  type CategoryWithCount,
} from '@/server/schemas/category'

/**
 * Response structure for category list queries.
 * Must match CategoryListResponseSchema from server/schemas/category.
 */
interface CategoryListResponse {
  categories: CategoryWithCount[]
}

/** Shown when the failure never reached a handler, so no server sentence exists. */
let nextOptimisticCategoryId = -Date.now()

const CATEGORY_WRITE_FALLBACK_MESSAGE = "Couldn't save that change — try again."

/**
 * Refuses a change at once while the browser is offline.
 *
 * Without it the request waits for the connection without a word, and is sent when nobody expects it any more.
 * Every change calls it first, before a row shows something that is not saved.
 * @throws {@link CATEGORY_OFFLINE}
 * @example refuseWhenOffline()
 */
function refuseWhenOffline(): void {
  if (!onlineManager.isOnline()) throw CATEGORY_OFFLINE
}

/**
 * Explains a failed category write in the user's language, so an optimistic row
 * never just appears and vanishes. Called from every mutation's `onError`.
 * @param error - Whatever the mutation rejected with.
 * @returns Nothing; raises a toast.
 * @example
 * notifyCategoryWriteFailed(new ORPCError('CONFLICT', { message: 'Category "Work" already exists' }))
 * // => toast: 'Category "Work" already exists'
 */
const notifyCategoryWriteFailed = (error: unknown): void => {
  // Server messages are written for humans and oRPC transmits them by design;
  // a transport failure ("Failed to fetch") is not, so it gets our own words.
  if (error === CATEGORY_OFFLINE)
    toast.error('You are offline. Nothing was changed.')
  else
    toast.error(
      error instanceof ORPCError
        ? error.message
        : CATEGORY_WRITE_FALLBACK_MESSAGE,
    )
}

/**
 * Reads which category a failed `category.delete` could not find.
 *
 * Lets {@link useCategoryMutations} stay silent for a retried delete whose first
 * attempt already succeeded, and lets the delete dialog tell that case apart
 * from a vanished destination. Called from the delete mutation's `onError` and
 * the delete dialog's catch block.
 *
 * @param error - Whatever the delete mutation rejected with.
 * @returns The server-declared reason, or null for any other failure.
 * @example
 * getCategoryDeleteNotFoundReason(error) // => 'CATEGORY_NOT_FOUND'
 */
export function getCategoryDeleteNotFoundReason(
  error: unknown,
): CategoryDeleteNotFoundReason | null {
  if (!(error instanceof ORPCError) || error.code !== 'NOT_FOUND') return null
  const data: unknown = error.data
  if (typeof data !== 'object' || data === null || !('reason' in data))
    return null
  return data.reason === CATEGORY_DELETE_NOT_FOUND_REASON.source ||
    data.reason === CATEGORY_DELETE_NOT_FOUND_REASON.destination
    ? data.reason
    : null
}

/**
 * Serializes category writes per QueryClient and keeps every retrospective in sync.
 *
 * Follows the same optimistic update pattern as useTodoMutations:
 * 1. onMutate: Cancel queries -> Snapshot -> Apply optimistic update
 * 2. onError: Restore only the failed row, then explain it via {@link notifyCategoryWriteFailed}
 * 3. onSettled: Always invalidate to sync with server + broadcast
 *
 * Delete remains pessimistic: parent removal and child promotion appear together after confirmation.
 * @param isExplaining - Whether the caller is on screen and says itself why a change failed. Then there is no
 *   toast, so that one failure has one message. It is asked when the failure arrives.
 * @returns Create/update with guarded optimistic rows, delete with an atomic confirmed cache update, and
 *   restore, which takes a deletion back.
 *
 * @example
 * const { createMutation, updateMutation, deleteMutation } = useCategoryMutations()
 * createMutation.mutate({ name: 'Work', color: 'blue' })
 * updateMutation.mutate({ id: 1, data: { name: 'Personal' } })
 * deleteMutation.mutate({ id: 1 })
 */
export function useCategoryMutations({
  isExplaining = () => false,
}: { isExplaining?: () => boolean } = {}) {
  const queryClient = useQueryClient()

  // Query key for category list cache operations
  const categoryKey = orpc.category.list.queryOptions({}).queryKey

  // ============================================
  // CREATE MUTATION - Optimistic add to list
  // ============================================
  const createMutation = useMutation({
    ...orpc.category.create.mutationOptions({}),
    scope: { id: 'category-writes' },
    networkMode: 'always',
    onMutate: async (newCategory) => {
      refuseWhenOffline()
      await queryClient.cancelQueries({ queryKey: categoryKey })

      const previousCategories =
        queryClient.getQueryData<CategoryListResponse>(categoryKey)

      const optimisticCategory: CategoryWithCount = {
        id: nextOptimisticCategoryId--,
        name: newCategory.name,
        color:
          newCategory.color ??
          previousCategories?.categories.find(
            (category) => category.id === newCategory.parentId,
          )?.color ??
          'blue',
        parentId: newCategory.parentId ?? null,
        recordCount: 0,
        completionCount: 0,
        isDefault: false,
        userId: 0,
        _count: { todos: 0 },
        createdAt: new Date(),
        updatedAt: new Date(),
      }

      queryClient.setQueryData<CategoryListResponse>(categoryKey, (old) => {
        if (!old) return old
        return {
          ...old,
          categories: [...old.categories, optimisticCategory],
        }
      })

      return { previousCategories, optimisticId: optimisticCategory.id }
    },
    onSuccess: (created, _input, context) => {
      queryClient.setQueryData<CategoryListResponse>(categoryKey, (old) =>
        old
          ? {
              ...old,
              categories: old.categories.map((category) =>
                category.id === context?.optimisticId
                  ? {
                      ...created,
                      _count: { todos: 0 },
                      recordCount: 0,
                      completionCount: 0,
                    }
                  : category,
              ),
            }
          : old,
      )
    },
    onError: (error, _newCategory, context) => {
      if (context?.previousCategories) {
        queryClient.setQueryData<CategoryListResponse>(categoryKey, (old) =>
          old
            ? {
                ...old,
                categories: old.categories.filter(
                  (category) => category.id !== context.optimisticId,
                ),
              }
            : context.previousCategories,
        )
      }
      // After a sign-out nobody may read the name that is in the refusal.
      if (!isExplaining() && !isAccountForgotten(queryClient))
        notifyCategoryWriteFailed(error)
    },
    onSettled: () => {
      // In the background: the answer is here, and nobody waits for the other views.
      void invalidateCategoryViews(queryClient)
      broadcastCategorySync()
    },
  })

  // ============================================
  // UPDATE MUTATION - Rename/recolor in-place
  // ============================================
  const updateMutation = useMutation({
    ...orpc.category.update.mutationOptions({}),
    scope: { id: 'category-writes' },
    networkMode: 'always',
    onMutate: async ({ id, data }) => {
      refuseWhenOffline()
      await queryClient.cancelQueries({ queryKey: categoryKey })

      const previousCategories =
        queryClient.getQueryData<CategoryListResponse>(categoryKey)

      queryClient.setQueryData<CategoryListResponse>(categoryKey, (old) => {
        if (!old) return old
        return {
          ...old,
          categories: old.categories.map((c) =>
            c.id === id ? { ...c, ...data, updatedAt: new Date() } : c,
          ),
        }
      })

      return { previousCategories, id }
    },
    onError: (error, _input, context) => {
      if (context?.previousCategories) {
        const previous = context.previousCategories.categories.find(
          (category) => category.id === context.id,
        )
        queryClient.setQueryData<CategoryListResponse>(categoryKey, (old) =>
          old && previous
            ? {
                ...old,
                categories: old.categories.map((category) =>
                  category.id === context.id ? previous : category,
                ),
              }
            : old,
        )
      }
      // After a sign-out nobody may read the name that is in the refusal.
      if (!isExplaining() && !isAccountForgotten(queryClient))
        notifyCategoryWriteFailed(error)
    },
    onSettled: () => {
      // In the background: the answer is here, and nobody waits for the other views.
      void invalidateCategoryViews(queryClient)
      broadcastCategorySync()
    },
  })

  // ============================================
  // DELETE MUTATION - Apply confirmed parent removal and child promotion
  // ============================================
  const deleteMutation = useMutation({
    ...orpc.category.delete.mutationOptions({}),
    scope: { id: 'category-writes' },
    networkMode: 'always',
    onMutate: refuseWhenOffline,
    // Keep parent and children together until the server confirms the entire transaction.
    onSuccess: (response, { id }) => {
      queryClient.setQueryData<CategoryListResponse>(categoryKey, (old) => {
        if (!old) return old
        return {
          ...old,
          categories: old.categories
            .filter((category) => category.id !== id)
            .map((category) =>
              response.promotedCategoryIds.includes(category.id)
                ? { ...category, parentId: null }
                : category,
            ),
        }
      })
    },
    onError: (error) => {
      // A retried delete whose first attempt already succeeded finds nothing to
      // delete; the dialog closes quietly, so no failure toast.
      if (
        getCategoryDeleteNotFoundReason(error) ===
        CATEGORY_DELETE_NOT_FOUND_REASON.source
      )
        return
      // After a sign-out nobody may read the name that is in the refusal.
      if (!isExplaining() && !isAccountForgotten(queryClient))
        notifyCategoryWriteFailed(error)
    },
    onSettled: () => {
      // In the background: the answer is here, and nobody waits for the other views.
      void invalidateCategoryViews(queryClient)
      // Other windows hold their own category list; the delete reassigns
      // rows to the default category, so their copy is stale until told.
      broadcastCategorySync()
    },
  })

  // ============================================
  // RESTORE MUTATION - Undo of a deletion
  // ============================================
  const restoreMutation = useMutation({
    ...orpc.category.restore.mutationOptions({}),
    scope: { id: 'category-writes' },
    networkMode: 'always',
    onMutate: refuseWhenOffline,
    onError: (error) => {
      // After a sign-out nobody may read the name that is in the refusal.
      if (!isExplaining() && !isAccountForgotten(queryClient))
        notifyCategoryWriteFailed(error)
    },
    onSettled: () => {
      // In the background: the answer is here, and nobody waits for the other views.
      void invalidateCategoryViews(queryClient)
      broadcastCategorySync()
    },
  })

  return {
    createMutation,
    updateMutation,
    deleteMutation,
    restoreMutation,
  }
}
