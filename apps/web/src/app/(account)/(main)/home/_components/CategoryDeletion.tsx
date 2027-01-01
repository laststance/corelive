import { useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { match } from 'ts-pattern'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { buttonVariants } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import {
  getCategoryDeleteNotFoundReason,
  useCategoryMutations,
} from '@/hooks/useCategoryMutations'
import {
  createCategoryHierarchy,
  getCategoryPath,
} from '@/lib/categoryHierarchy'
import { setCategoryNotice } from '@/lib/categoryNotice'
import {
  CATEGORY_DELETE_NOT_FOUND_REASON,
  type CategoryWithCount,
  type DeletedCategory,
} from '@/server/schemas/category'

import { categoryFormError } from './categoryFormError'
import { describeDayCount } from './describeDayCount'
import { leaveCategory } from './journalLink'

/**
 * Asks before a category is deleted, and says where its lines go.
 *
 * {@link CategoryManageDialog} opens it. The news after it have an Undo, see {@link CategoryNoticeLine}. It can
 * be closed while the server works; the news come all the same. Writing in the Mac app is not touched: each
 * Mac keeps its own note and asks where to keep it.
 * @param onClose - The question goes away, and whether the category does too.
 * @example
 * <CategoryDeletion category={work} categories={categories} onClose={closeQuestion} />
 */
export function CategoryDeletion({
  category,
  categories,
  onClose,
}: {
  category: CategoryWithCount
  categories: CategoryWithCount[]
  onClose: (isDeleted: boolean) => void
}) {
  const destinationSelectId = useId()
  const queryClient = useQueryClient()
  const isOpenRef = useRef(true)
  useInitialEffect(() => {
    isOpenRef.current = true
    return (): void => {
      isOpenRef.current = false
    }
  })
  const { deleteMutation } = useCategoryMutations({
    isExplaining: () => isOpenRef.current,
  })
  const defaultId =
    category.parentId ??
    categories.find((candidate) => candidate.isDefault)?.id ??
    null
  const [state, setState] = useState<{
    destinationId: number | null
    error: string
  }>({ destinationId: defaultId, error: '' })
  const isSubmitting = useRef(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const children = categories.filter(
    (candidate) => candidate.parentId === category.id,
  )
  const childNames = new Intl.ListFormat('en').format(
    children.map((child) => child.name),
  )
  const conflicts = children.filter((child) =>
    categories.some(
      (candidate) =>
        candidate.id !== category.id &&
        candidate.id !== child.id &&
        candidate.parentId === null &&
        candidate.name === child.name,
    ),
  )
  const busy = deleteMutation.isPending
  const destination = categories.find(
    (candidate) =>
      candidate.id === state.destinationId &&
      candidate.id !== category.id &&
      candidate.id > 0,
  )
  const lineCount = category.completionCount
  const canDelete =
    conflicts.length === 0 && (lineCount === 0 || destination !== undefined)
  // The pressed button was off while the server worked, so after a failure the focus has no place.
  useUpdateEffect(() => {
    if (busy || !state.error) return
    contentRef.current
      ?.querySelector<HTMLElement>(
        canDelete ? '[data-confirm-delete]' : '[role="combobox"]',
      )
      ?.focus()
  }, [busy, state.error])
  const confirm = async (): Promise<void> => {
    if (isSubmitting.current || !canDelete) return
    isSubmitting.current = true
    setState((current) => ({ ...current, error: '' }))
    try {
      const { deleted } = await deleteMutation.mutateAsync({
        id: category.id,
        // Without lines nobody has chosen a place, so the server takes its own.
        ...(lineCount > 0 ? { targetCategoryId: destination?.id } : {}),
      })
      const shownAt = leaveCategory(category.id, deleted.destinationId)
      setCategoryNotice(queryClient, {
        text: describeDeletion(
          deleted,
          categories.find(({ id }) => id === deleted.destinationId),
          categories,
        ),
        undo: { kind: 'delete', deleted, shownAt },
      })
      onClose(true)
    } catch (failure) {
      const reason = getCategoryDeleteNotFoundReason(failure)
      // Another tab was faster, or the answer to the first try was lost.
      if (reason === CATEGORY_DELETE_NOT_FOUND_REASON.source) {
        setCategoryNotice(queryClient, {
          text: `${category.name} was deleted already.`,
        })
        onClose(true)
        return
      }
      const isDestinationGone =
        reason === CATEGORY_DELETE_NOT_FOUND_REASON.destination
      setState(({ destinationId }) => ({
        error:
          isDestinationGone && destination
            ? `${destination.name} is gone by now. Choose another category for the lines. Nothing was deleted.`
            : categoryFormError(failure),
        // Nobody has chosen another place yet, so none is filled in.
        destinationId: isDestinationGone ? null : destinationId,
      }))
    } finally {
      isSubmitting.current = false
    }
  }

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose(false)
      }}
    >
      <AlertDialogContent
        ref={contentRef}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onCloseAutoFocus={(event) => {
          // After Cancel; when the category is gone, the news take the place of its row.
          const next =
            document.querySelector<HTMLElement>(
              `[data-delete-category="${category.id}"]`,
            ) ??
            document.querySelector<HTMLElement>(
              '[role="dialog"] [data-category-notice]',
            )
          if (!next) return
          event.preventDefault()
          next.focus()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="wrap-anywhere">
            Delete “{getCategoryPath(category, categories)}”?
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>
                {lineCount > 0
                  ? `No line is deleted. The ${describeDayCount(lineCount)} ${children.length > 0 ? 'directly in it' : 'in it'} ${
                      destination
                        ? `${lineCount === 1 ? 'goes' : 'go'} to ${getCategoryPath(destination, categories)}`
                        : 'need another category'
                    }.`
                  : 'It has no finished lines.'}
              </p>
              {children.length > 0 ? (
                <p>
                  {childNames}{' '}
                  {children.length === 1
                    ? 'moves to the top level and keeps its lines.'
                    : 'move to the top level and keep their lines.'}
                </p>
              ) : null}
              <p>
                A note in this category stays on your Mac, and CoreLive asks you
                there where to keep it.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {conflicts.length > 0 && (
          <p role="alert" className="text-sm text-destructive">
            Rename these subcategories before deleting:{' '}
            {conflicts.map((child) => child.name).join(', ')}. The top level has
            these names already.
          </p>
        )}
        {lineCount > 0 ? (
          <div className="space-y-1.5">
            <Label htmlFor={destinationSelectId}>Move finished lines to</Label>
            <Select
              value={
                state.destinationId === null ? '' : String(state.destinationId)
              }
              onValueChange={(value) =>
                setState({ destinationId: Number(value), error: '' })
              }
              disabled={busy}
            >
              <SelectTrigger
                id={destinationSelectId}
                aria-label="Move finished lines to"
                className="w-full"
              >
                <SelectValue placeholder="Choose a category…" />
              </SelectTrigger>
              <SelectContent>
                {createCategoryHierarchy(categories)
                  .ordered.filter(
                    (candidate) =>
                      candidate.id > 0 && candidate.id !== category.id,
                  )
                  .map((candidate) => (
                    <SelectItem key={candidate.id} value={String(candidate.id)}>
                      {getCategoryPath(candidate, categories)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {state.error && (
          <p role="alert" className="text-sm text-destructive">
            {state.error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{busy ? 'Close' : 'Cancel'}</AlertDialogCancel>
          <AlertDialogAction
            data-confirm-delete
            onClick={(event) => {
              event.preventDefault()
              void confirm()
            }}
            disabled={busy || !canDelete}
            className={buttonVariants({ variant: 'destructive' })}
          >
            {busy ? 'Deleting…' : 'Delete'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Says that a category is deleted, and where its lines are. The numbers are the ones of the server, because a
 * Mac can have sent a line meanwhile. An open task of an old app moves without a word: no journal shows it.
 * @example describeDeletion(deleted, general, categories) // => 'Work is deleted. Its 86 finished lines are in General now.'
 */
function describeDeletion(
  { name, lineCount, childIds }: DeletedCategory,
  destination: CategoryWithCount | undefined,
  categories: CategoryWithCount[],
): string {
  if (lineCount === 0) return `${name} is deleted.`
  // A subcategory that takes the lines stands at the top level now, without the name of the deleted one.
  const place = match(destination)
    .with(undefined, () => 'another category')
    .when(
      ({ id }) => childIds.includes(id),
      (child) => child.name,
    )
    .otherwise((category) => getCategoryPath(category, categories))
  return `${name} is deleted. Its ${describeDayCount(lineCount)} ${lineCount === 1 ? 'is' : 'are'} in ${place} now.`
}
