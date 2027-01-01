'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Plus } from 'lucide-react'
import { useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import { useClerkQueryReady } from '@/hooks/useClerkQueryReady'
import { getColorDotClass } from '@/lib/category-colors'
import {
  createCategoryHierarchy,
  getCategoryPath,
} from '@/lib/categoryHierarchy'
import {
  forgetPlainNotice,
  setCategoryNotice,
  useCategoryDraft,
} from '@/lib/categoryNotice'
import { orpc } from '@/lib/orpc/client-query'
import type { CategoryWithCount } from '@/server/schemas/category'

import { CategoryCreationForm } from './CategoryCreationForm'
import { CategoryDeletion } from './CategoryDeletion'
import { CategoryEditor } from './CategoryEditor'
import { CategoryNoticeLine } from './CategoryNoticeLine'
import { useReturnFocus } from './useReturnFocus'

interface CategoryManageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The button that opens it. Safari gives a pressed button no focus, so nothing else knows where to go back. */
  openerRef?: RefObject<HTMLButtonElement | null>
}

/** The one form that is open: a category, or a new one. Each has a number, because the same one can be opened again
 * while the answer to the first time is still on its way. */
type OpenForm =
  | { kind: 'edit'; requestId: number; id: number }
  | { kind: 'create'; requestId: number; parentId: number | null }

/** A category in the list; a press opens everything about it in its place.
 * @example <CategoryRow category={work} path="Work" onOpen={open} />
 */
function CategoryRow({
  category,
  path,
  onOpen,
}: {
  category: CategoryWithCount
  path: string
  onOpen: () => void
}) {
  const dot = (
    <span
      aria-hidden="true"
      className={`size-2 shrink-0 rounded-full ${getColorDotClass(category.color)}`}
    />
  )
  // Without the number of the server nothing can be changed yet.
  if (category.id < 0)
    return (
      <div className="flex min-h-10 items-center gap-3 px-2 text-sm">
        {dot}
        <span className="min-w-0 break-words">
          {category.name}
          <span className="text-muted-foreground">{' — Creating…'}</span>
        </span>
      </div>
    )
  return (
    <button
      type="button"
      data-edit-category={category.id}
      aria-label={`Edit ${path}`}
      className="pointer-coarse:min-h-11 flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
      onClick={onOpen}
    >
      {dot}
      <span className="min-w-0 flex-1 break-words">{category.name}</span>
      <ChevronDown
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
    </button>
  )
}

/**
 * Lists the categories, and opens one of them, or a new one, in place.
 *
 * The sidebar opens it with "Manage categories". One form is open at a time, and a change that is not saved
 * is never thrown away by a press on something else, by Escape or by the cross. It does not change where
 * the Mac app writes.
 * @example
 * <CategoryManageDialog open onOpenChange={setOpen} />
 */
export function CategoryManageDialog({
  open,
  onOpenChange,
  openerRef,
}: CategoryManageDialogProps) {
  const ready = useClerkQueryReady()
  const queryClient = useQueryClient()
  const { data, isPending, isError, refetch } = useQuery({
    ...orpc.category.list.queryOptions({}),
    enabled: open && ready,
  })
  const categories = data?.categories ?? []
  const hierarchy = createCategoryHierarchy(categories)
  const [form, setForm] = useState<OpenForm | null>(null)
  /** The category that the question is about. It is remembered, so that the question stays when another tab was faster. */
  const [deleting, setDeleting] = useState<CategoryWithCount | null>(null)
  const nextRequestId = useRef(0)
  const draftRef = useCategoryDraft()
  const newButtonRef = useRef<HTMLButtonElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const returnFocus = useReturnFocus(openerRef)
  const [isAskedToFinish, setIsAskedToFinish] = useState(false)

  const isGone = (id: number): boolean =>
    !categories.some((category) => category.id === id)
  const editedId = form?.kind === 'edit' ? form.id : null
  const isEditedGone = editedId !== null && isGone(editedId)
  useUpdateEffect(() => {
    if (!isEditedGone) return
    // Our own question says what became of it. Else it was deleted in another tab or on a Mac.
    if (deleting !== null) return
    setForm(null)
    setCategoryNotice(queryClient, {
      text: 'This category is no longer available.',
    })
    requestAnimationFrame(() => newButtonRef.current?.focus())
    // Also when the question is closed without an answer.
  }, [isEditedGone, deleting])

  const hasUnsavedChange = (): boolean =>
    Boolean(contentRef.current?.querySelector('[data-unsaved]'))
  /** Does something else only when that throws no change away; else the open form says what is missing. */
  const unlessUnsaved = (start: () => void): void => {
    if (hasUnsavedChange()) setIsAskedToFinish(true)
    else start()
  }
  const openCreation = (parentId: number | null): void => {
    nextRequestId.current += 1
    setIsAskedToFinish(false)
    setForm({ kind: 'create', requestId: nextRequestId.current, parentId })
  }
  const formRef = useRef(form)
  useCycleEffect(() => {
    formRef.current = form
  }, [form])
  /** Closes the form of a category and goes back to its row. A late answer of the server closes only its own. */
  const closeEditor = ({
    id,
    requestId,
  }: Extract<OpenForm, { kind: 'edit' }>): void => {
    if (formRef.current?.requestId !== requestId) return
    setIsAskedToFinish(false)
    flushSync(() => setForm(null))
    document.querySelector<HTMLElement>(`[data-edit-category="${id}"]`)?.focus()
  }
  /** Closes whatever form is open and goes back to where it was opened. */
  const closeForm = (): void => {
    if (form?.kind === 'edit') {
      closeEditor(form)
      return
    }
    setIsAskedToFinish(false)
    flushSync(() => setForm(null))
    newButtonRef.current?.focus()
  }
  const close = (): void => {
    setIsAskedToFinish(false)
    setForm(null)
    forgetPlainNotice(queryClient)
    onOpenChange(false)
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(isOpen) => {
          if (!isOpen) unlessUnsaved(close)
        }}
      >
        <DialogContent
          {...returnFocus}
          ref={contentRef}
          onEscapeKeyDown={(event) => {
            if (event.isComposing || event.keyCode === 229) {
              event.preventDefault()
              return
            }
            // The first Escape closes the form, and the next one the window.
            if (form === null) return
            event.preventDefault()
            unlessUnsaved(closeForm)
          }}
          // Only the list scrolls; the header and the button below it stay in view. A phone and a short
          // window have no room for that, so there the whole dialog scrolls.
          className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-y-auto max-sm:grid-rows-[auto_auto_auto] sm:max-w-md [@media(max-height:36rem)]:grid-rows-[auto_auto_auto]"
        >
          <DialogHeader>
            <DialogTitle>Manage categories</DialogTitle>
            <DialogDescription>
              Press a category to change it. A finished line is never deleted
              with its category.
            </DialogDescription>
            <CategoryNoticeLine className="pt-2 text-left" />
          </DialogHeader>
          <div
            // Room for the focus ring, which a scrolling box cuts at its edge.
            className="-m-1 scroll-p-1 space-y-4 overflow-y-auto p-1"
          >
            {isPending && (
              <p className="text-sm text-muted-foreground">
                Loading categories…
              </p>
            )}
            {/* With a list on screen, the message beside the control is enough. */}
            {isError && hierarchy.ordered.length === 0 && (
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
                  className={category.parentId ? 'pl-5' : undefined}
                >
                  {form?.kind === 'edit' && form.id === category.id ? (
                    <CategoryEditor
                      category={category}
                      categories={categories}
                      isAskedToFinish={isAskedToFinish}
                      key={form.requestId}
                      onClose={() => closeEditor(form)}
                      onAddSubcategory={
                        category.parentId === null
                          ? (): void =>
                              unlessUnsaved(() => openCreation(category.id))
                          : undefined
                      }
                      onDelete={
                        category.isDefault
                          ? undefined
                          : (): void =>
                              unlessUnsaved(() => setDeleting(category))
                      }
                    />
                  ) : (
                    <CategoryRow
                      category={category}
                      path={getCategoryPath(category, categories)}
                      onOpen={() =>
                        unlessUnsaved(() => {
                          setIsAskedToFinish(false)
                          nextRequestId.current += 1
                          setForm({
                            kind: 'edit',
                            requestId: nextRequestId.current,
                            id: category.id,
                          })
                        })
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
          <div className="border-t pt-4">
            {form?.kind === 'create' ? (
              <div className="space-y-3">
                <h3 className="wrap-anywhere text-sm font-semibold">
                  {describeNewCategory(
                    categories.find(({ id }) => id === form.parentId),
                  )}
                </h3>
                <CategoryCreationForm
                  key={form.requestId}
                  categories={categories}
                  initialParentId={form.parentId}
                  autoFocus
                  draftRef={draftRef}
                  isAskedToFinish={isAskedToFinish}
                  onCancel={() => {
                    draftRef.current = null
                    closeForm()
                  }}
                  onCreated={() => {
                    // A form opened while this one was saving keeps what the person typed there.
                    flushSync(() =>
                      setForm((current) => (current === form ? null : current)),
                    )
                    newButtonRef.current?.focus()
                  }}
                />
              </div>
            ) : (
              <Button
                ref={newButtonRef}
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => unlessUnsaved(() => openCreation(null))}
              >
                <Plus aria-hidden="true" />
                New category
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {deleting && (
        <CategoryDeletion
          category={
            categories.find((category) => category.id === deleting.id) ??
            deleting
          }
          categories={categories}
          onClose={(isDeleted) => {
            setDeleting((current) =>
              current?.id === deleting.id ? null : current,
            )
            if (isDeleted)
              setForm((current) =>
                current?.kind === 'edit' && current.id === deleting.id
                  ? null
                  : current,
              )
          }}
        />
      )}
    </>
  )
}

/** The heading of the form for a new category; "+" beside a category opens it inside that one.
 * @example describeNewCategory(work) // => 'New category in Work'
 */
function describeNewCategory(parent: CategoryWithCount | undefined): string {
  return parent ? `New category in ${parent.name}` : 'New category'
}
