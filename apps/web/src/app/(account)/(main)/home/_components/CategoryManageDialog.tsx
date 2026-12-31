'use client'

import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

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
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useIsMobile } from '@/hooks/use-mobile'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import {
  getCategoryDeleteNotFoundReason,
  useCategoryMutations,
} from '@/hooks/useCategoryMutations'
import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { getColorDotClass } from '@/lib/category-colors'
import {
  createCategoryHierarchy,
  getCategoryPath,
} from '@/lib/categoryHierarchy'
import { orpc } from '@/lib/orpc/client-query'
import {
  CATEGORY_DELETE_NOT_FOUND_REASON,
  type CategoryWithCount,
} from '@/server/schemas/category'

import {
  CategoryColorPicker,
  CategoryCreationForm,
  CategoryNameField,
  CategoryParentSelect,
  categoryFormError,
  categoryNameError,
  isCategoryComposing,
} from './CategoryCreationForm'
import { describeDayCount } from './describeDayCount'
import { useReturnFocus } from './useReturnFocus'

interface CategoryManageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Keeps rename, recolor and reparent changes in one retained inline editor.
 * It marks itself with `data-unsaved` while a change is not saved; see {@link hasUnsavedChange}.
 * @example
 * <CategoryEditor category={work} categories={categories} onClose={cancelEditing} />
 */
function CategoryEditor({
  category,
  categories,
  isAskedToFinish,
  onClose,
}: {
  category: CategoryWithCount
  categories: CategoryWithCount[]
  /** Whether something else was pressed while this change is not saved. */
  isAskedToFinish: boolean
  onClose: () => void
}) {
  const { updateMutation } = useCategoryMutations()
  const [form, setForm] = useState({
    name: category.name,
    color: category.color,
    parentId: category.parentId,
    error: '',
  })
  const hasChildren = categories.some(
    (candidate) => candidate.parentId === category.id,
  )
  // The same checks as for a new category, while the name is still being typed.
  const error =
    form.error ||
    (form.name.trim()
      ? categoryNameError(form.name, form.parentId, categories, category.id)
      : null)
  const save = async (): Promise<void> => {
    const validation = categoryNameError(
      form.name,
      form.parentId,
      categories,
      category.id,
    )
    if (validation || updateMutation.isPending) {
      if (validation) setForm((current) => ({ ...current, error: validation }))
      return
    }
    try {
      await updateMutation.mutateAsync({
        id: category.id,
        data: category.isDefault
          ? { color: form.color }
          : {
              name: form.name.trim(),
              color: form.color,
              parentId: form.parentId,
            },
      })
      onClose()
    } catch (failure) {
      setForm((current) => ({ ...current, error: categoryFormError(failure) }))
    }
  }
  const isUnsaved =
    form.name !== category.name ||
    form.color !== category.color ||
    form.parentId !== category.parentId
  return (
    <div
      data-unsaved={isUnsaved ? '' : undefined}
      className="my-1 w-full space-y-3 rounded-lg border p-3"
      onKeyDown={(event) => {
        // An open list is outside this element and closes itself first.
        if (
          event.key === 'Escape' &&
          !isCategoryComposing(event) &&
          event.target instanceof Node &&
          event.currentTarget.contains(event.target)
        ) {
          event.stopPropagation()
          onClose()
        }
      }}
    >
      {category.isDefault ? (
        <p className="text-sm font-medium">{category.name}</p>
      ) : (
        <CategoryNameField
          label="Name"
          aria-label="Rename category"
          autoFocus
          value={form.name}
          error={error}
          onNameChange={(name) =>
            setForm((current) => ({ ...current, name, error: '' }))
          }
          onKeyDown={(event) => {
            if (isCategoryComposing(event)) {
              if (
                event.key === 'Enter' ||
                event.key === 'Escape' ||
                event.keyCode === 229
              ) {
                event.preventDefault()
                event.stopPropagation()
              }
              return
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              void save()
            }
          }}
        />
      )}
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Color</p>
        <CategoryColorPicker
          value={form.color}
          disabled={updateMutation.isPending}
          onChange={(color) => setForm((current) => ({ ...current, color }))}
        />
      </div>
      {category.isDefault ? null : (
        <div className="space-y-1.5">
          <p aria-hidden="true" className="text-sm font-medium">
            Parent category
          </p>
          <CategoryParentSelect
            categories={categories.filter(
              (candidate) => candidate.id !== category.id,
            )}
            value={form.parentId}
            disabled={hasChildren || updateMutation.isPending}
            onChange={(parentId) =>
              setForm((current) => ({ ...current, parentId, error: '' }))
            }
          />
          {hasChildren && (
            <p className="text-xs text-muted-foreground">
              This category has subcategories, so it stays a main category.
            </p>
          )}
          {form.parentId !== category.parentId && (
            <p className="text-xs text-muted-foreground">
              Its finished lines move along to the new parent.
            </p>
          )}
        </div>
      )}
      {category.isDefault && form.error ? (
        <p role="alert" className="text-sm text-destructive">
          {form.error}
        </p>
      ) : null}
      {isAskedToFinish && isUnsaved ? (
        <p role="alert" className="text-sm text-destructive">
          This change is not saved. Save or cancel it first.
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={updateMutation.isPending}
          aria-label="Cancel editing"
        >
          Cancel
        </Button>
        <Button
          type="button"
          onClick={() => void save()}
          disabled={!form.name.trim() || updateMutation.isPending}
          aria-label="Save changes"
        >
          {updateMutation.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  )
}

/**
 * Holds destructive confirmation until the server delete transaction succeeds.
 * Writing in the desktop app is not touched here: each Mac keeps its own draft and asks where to keep it after it syncs.
 * @example
 * <CategoryDeletion category={work} categories={categories} onClose={closeConfirmation} />
 */
function CategoryDeletion({
  category,
  categories,
  onClose,
  onDeleted,
}: {
  category: CategoryWithCount
  categories: CategoryWithCount[]
  onClose: () => void
  /** Runs before the list loses the category, with what became of its lines. */
  onDeleted: (notice: string) => void
}) {
  const destinationSelectId = useId()
  const { deleteMutation } = useCategoryMutations()
  const defaultId =
    category.parentId ??
    categories.find((candidate) => candidate.isDefault)?.id ??
    null
  const [state, setState] = useState({
    // null means "use the freshest default", e.g. after the chosen destination vanished.
    destinationId: defaultId,
    error: '',
  })
  const isSubmitting = useRef(false)
  const children = categories.filter(
    (candidate) => candidate.parentId === category.id,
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
  const selectedDestinationId = state.destinationId ?? defaultId
  const destination = categories.find(
    (candidate) =>
      candidate.id === selectedDestinationId &&
      candidate.id !== category.id &&
      candidate.id > 0,
  )
  const confirm = async (): Promise<void> => {
    if (isSubmitting.current || !destination || conflicts.length) return
    isSubmitting.current = true
    setState((current) => ({ ...current, error: '' }))
    try {
      await deleteMutation.mutateAsync({
        id: category.id,
        targetCategoryId: destination.id,
      })
      onDeleted(
        // Records that no journal shows, such as an open task of an old app, move without a word.
        category.completionCount > 0
          ? `${category.name} is deleted. Its ${describeDayCount(category.completionCount)} ${category.completionCount === 1 ? 'is' : 'are'} in ${getCategoryPath(destination, categories)} now.`
          : `${category.name} is deleted.`,
      )
    } catch (failure) {
      const reason = getCategoryDeleteNotFoundReason(failure)
      // The first attempt already deleted it (lost response): nothing left to do.
      if (reason === CATEGORY_DELETE_NOT_FOUND_REASON.source) {
        onClose()
        return
      }
      setState((current) => ({
        ...current,
        error: categoryFormError(failure),
        // The destination vanished: fall back to the refreshed default; any other failure keeps the choice for retry.
        destinationId:
          reason === CATEGORY_DELETE_NOT_FOUND_REASON.destination
            ? null
            : current.destinationId,
      }))
    } finally {
      isSubmitting.current = false
    }
  }
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <AlertDialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onCloseAutoFocus={(event) => {
          // After Cancel; when the category is gone, the message takes the place of its row.
          const opener = document.querySelector<HTMLElement>(
            `[data-delete-category="${category.id}"]`,
          )
          if (!opener) return
          event.preventDefault()
          opener.focus()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            Delete “{getCategoryPath(category, categories)}”?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {`${describeDayCount(category.completionCount)} of its own will move to ${
              destination
                ? getCategoryPath(destination, categories)
                : 'your selected category'
            }. You cannot undo this. What you are writing in CoreLive for Mac stays there, and each Mac asks where to keep it after the next sync.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {children.length > 0 && (
          <p className="text-sm">
            {children.map((child) => child.name).join(', ')} will become main
            categories and keep their finished lines.
          </p>
        )}
        {conflicts.length > 0 && (
          <p role="alert" className="text-sm text-destructive">
            Rename these subcategories before deleting:{' '}
            {conflicts.map((child) => child.name).join(', ')}. Their names
            conflict with existing main categories.
          </p>
        )}
        <Label htmlFor={destinationSelectId}>Move finished lines to</Label>
        <Select
          value={
            selectedDestinationId === null ? '' : String(selectedDestinationId)
          }
          onValueChange={(value) =>
            setState((current) => ({
              ...current,
              destinationId: Number(value),
              error: '',
            }))
          }
          disabled={busy}
        >
          <SelectTrigger
            id={destinationSelectId}
            aria-label="Move finished lines to"
            className="w-full"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {createCategoryHierarchy(categories)
              .ordered.filter(
                (candidate) => candidate.id > 0 && candidate.id !== category.id,
              )
              .map((candidate) => (
                <SelectItem key={candidate.id} value={String(candidate.id)}>
                  {getCategoryPath(candidate, categories)}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        {state.error && (
          <p role="alert" className="text-sm text-destructive">
            {state.error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault()
              void confirm()
            }}
            disabled={busy || !destination || conflicts.length > 0}
            className={buttonVariants({ variant: 'destructive' })}
          >
            {deleteMutation.isPending ? 'Deleting…' : 'Delete'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * Shared hierarchy manager organizes categories without changing the active writing destination.
 * @example
 * <CategoryManageDialog open onOpenChange={setOpen} />
 */
export function CategoryManageDialog({
  open,
  onOpenChange,
}: CategoryManageDialogProps) {
  const ready = useClerkQueryReady()
  const { data, isPending, isError, refetch } = useQuery({
    ...orpc.category.list.queryOptions({}),
    enabled: open && ready,
  })
  const categories = data?.categories ?? []
  const hierarchy = createCategoryHierarchy(categories)
  const [state, setState] = useState<{
    editingId: number | null
    deletingId: number | null
    /** Each press of a "+" button is a new request, so the same parent can be chosen again. */
    creation: { requestId: number; parentId: number | null }
    notice?: string
  }>({
    editingId: null,
    deletingId: null,
    creation: { requestId: 0, parentId: null },
  })
  const deleteTarget = categories.find(
    (category) => category.id === state.deletingId,
  )
  useUpdateEffect(() => {
    const editingRemoved =
      state.editingId !== null &&
      !categories.some((category) => category.id === state.editingId)
    const deletingRemoved =
      state.deletingId !== null &&
      !categories.some((category) => category.id === state.deletingId)
    if (editingRemoved || deletingRemoved) {
      setState((current) => ({
        ...current,
        editingId: editingRemoved ? null : current.editingId,
        deletingId: deletingRemoved ? null : current.deletingId,
        // Deleted in another tab or on a Mac; our own delete says more, right after this.
        notice: 'This category is no longer available.',
      }))
    }
  }, [categories, state.editingId, state.deletingId])
  // The form with the focus is gone, and the one for a new category is visible again.
  useUpdateEffect(() => {
    if (state.notice)
      document.querySelector<HTMLElement>('[data-new-category-name]')?.focus()
  }, [state.notice])

  const returnFocus = useReturnFocus()
  const [isCreationOpen, setIsCreationOpen] = useState(false)
  const isMobile = useIsMobile()
  const [isAskedToFinish, setIsAskedToFinish] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const hasUnsavedChange = (): boolean =>
    contentRef.current?.querySelector('[data-unsaved]') !== null
  /** Starts something else only when that throws no change away; else the open form says what is missing. */
  const unlessUnsaved = (start: () => void): void => {
    if (hasUnsavedChange()) setIsAskedToFinish(true)
    else start()
  }
  const requestCreation = (parentId: number | null): void => {
    setIsCreationOpen(true)
    setState((current) => ({
      ...current,
      creation: { requestId: current.creation.requestId + 1, parentId },
      editingId: null,
    }))
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          {...returnFocus}
          ref={contentRef}
          // A press beside it must not throw a typed name away. The cross and Cancel still do.
          onInteractOutside={(event) => {
            const typedName =
              contentRef.current?.querySelector<HTMLInputElement>(
                '[data-new-category-name]',
              )?.value
            if (typedName?.trim()) event.preventDefault()
            if (!hasUnsavedChange()) return
            event.preventDefault()
            setIsAskedToFinish(true)
          }}
          onEscapeKeyDown={(event) => {
            if (
              event.isComposing ||
              event.keyCode === 229 ||
              (state.editingId !== null &&
                categories.some((category) => category.id === state.editingId))
            )
              event.preventDefault()
          }}
          // Only the list scrolls; the header and the create form stay in view. A phone and a short
          // window have no room for that, so there the whole dialog scrolls.
          className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-y-auto max-sm:grid-rows-[auto_auto_auto] sm:max-w-md [@media(max-height:36rem)]:grid-rows-[auto_auto_auto]"
        >
          <DialogHeader>
            <DialogTitle>Manage categories</DialogTitle>
            <DialogDescription>
              Add, edit or delete a category. No finished line is ever deleted
              with it.
            </DialogDescription>
          </DialogHeader>
          <div
            // Room for the focus ring, which a scrolling box cuts at its edge.
            className="-m-1 scroll-p-1 space-y-4 overflow-y-auto p-1"
          >
            {isPending && (
              <p role="status" className="text-sm text-muted-foreground">
                Loading categories…
              </p>
            )}
            {isError && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm"
              >
                Categories could not load. Nothing was changed.
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void refetch()}
                >
                  Retry categories
                </Button>
              </div>
            )}
            <ul>
              {hierarchy.ordered.map((category) => (
                <li
                  key={category.id}
                  className={category.parentId ? 'pl-6' : undefined}
                >
                  {state.editingId === category.id ? (
                    <CategoryEditor
                      category={category}
                      categories={categories}
                      isAskedToFinish={isAskedToFinish}
                      onClose={() => {
                        setIsAskedToFinish(false)
                        flushSync(() =>
                          setState((current) => ({
                            ...current,
                            editingId: null,
                          })),
                        )
                        // Back to the pencil that opened the form.
                        document
                          .querySelector<HTMLElement>(
                            `[data-edit-category="${category.id}"]`,
                          )
                          ?.focus()
                      }}
                    />
                  ) : (
                    <div className="flex min-h-10 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={`size-2 shrink-0 rounded-full ${getColorDotClass(category.color)}`}
                      />
                      <span className="min-w-0 flex-1 break-words text-sm">
                        {category.name}
                        {category.id < 0 && (
                          <span className="text-muted-foreground">
                            {' — Creating…'}
                          </span>
                        )}
                      </span>
                      {category.id > 0 && (
                        <>
                          {category.parentId === null && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="shrink-0"
                              onClick={() =>
                                unlessUnsaved(() =>
                                  requestCreation(category.id),
                                )
                              }
                              aria-label={`Add subcategory to ${category.name}`}
                              title={`Add subcategory to ${category.name}`}
                            >
                              <Plus className="size-4" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="shrink-0"
                            onClick={() =>
                              unlessUnsaved(() =>
                                setState((current) => ({
                                  ...current,
                                  editingId: category.id,
                                })),
                              )
                            }
                            data-edit-category={category.id}
                            title={`Edit ${category.name}`}
                            aria-label={`Edit ${getCategoryPath(category, categories)}`}
                          >
                            <Pencil className="size-4" />
                          </Button>
                          {category.isDefault ? (
                            // General cannot be deleted; the gap keeps the other icons in their columns.
                            <span
                              aria-hidden="true"
                              className="pointer-coarse:size-11 size-9 shrink-0"
                            />
                          ) : (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="shrink-0 text-destructive"
                              onClick={() =>
                                setState((current) => ({
                                  ...current,
                                  deletingId: category.id,
                                }))
                              }
                              data-delete-category={category.id}
                              title={`Delete ${category.name}`}
                              aria-label={`Delete ${getCategoryPath(category, categories)}`}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {!isPending && !isError && categories.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No categories yet. Add your first one below.
              </p>
            )}
            {state.notice && (
              <p role="status" className="text-sm">
                {state.notice}
              </p>
            )}
          </div>
          {/* One form at a time. Hidden and not removed, so that a typed name stays. */}
          <div
            className="space-y-3 border-t pt-4"
            hidden={state.editingId !== null}
          >
            {/* On a phone the form would take the place of the list, so it waits behind its button. */}
            {isMobile && !isCreationOpen ? (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => requestCreation(null)}
              >
                <Plus aria-hidden="true" />
                New category
              </Button>
            ) : (
              <>
                <h3 className="text-sm font-semibold">New category</h3>
                <CategoryCreationForm
                  // Every request starts a fresh form with its name field focused.
                  key={state.creation.requestId}
                  categories={categories}
                  initialParentId={state.creation.parentId}
                  // On a phone its button was pressed for it.
                  autoFocus={
                    state.creation.parentId !== null ||
                    (isMobile && isCreationOpen)
                  }
                  onCreated={() => {
                    const finishedId = state.creation.requestId
                    // A form opened while this one was saving keeps what the visitor typed there.
                    setState((current) =>
                      current.creation.requestId === finishedId
                        ? {
                            ...current,
                            creation: {
                              requestId: finishedId + 1,
                              parentId: null,
                            },
                          }
                        : current,
                    )
                  }}
                />
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {deleteTarget && (
        <CategoryDeletion
          category={deleteTarget}
          categories={categories}
          onClose={() =>
            setState((current) => ({ ...current, deletingId: null }))
          }
          onDeleted={(notice) =>
            setState((current) => ({ ...current, deletingId: null, notice }))
          }
        />
      )}
    </>
  )
}
