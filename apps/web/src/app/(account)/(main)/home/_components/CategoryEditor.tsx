import { useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import { useCategoryMutations } from '@/hooks/useCategoryMutations'
import { getCategoryPath } from '@/lib/categoryHierarchy'
import { setCategoryNotice } from '@/lib/categoryNotice'
import { isFocusFree } from '@/lib/isFocusFree'
import type { CategoryWithCount } from '@/server/schemas/category'

import {
  CategoryColorPicker,
  CategoryNameField,
  CategoryParentSelect,
  categoryNameError,
  isCategoryComposing,
  isNameRefusal,
} from './CategoryCreationForm'
import { categoryFormError } from './categoryFormError'

/** The values of some fields of a category.
 * @example pick(work, ['name']) // => { name: 'Work' }
 */
function pick(
  values: Pick<CategoryWithCount, 'name' | 'color' | 'parentId'>,
  fields: readonly ('name' | 'color' | 'parentId')[],
): Partial<Pick<CategoryWithCount, 'name' | 'color' | 'parentId'>> {
  return Object.fromEntries(fields.map((field) => [field, values[field]]))
}

/**
 * Everything about one category, opened in the place of its row: name, color, parent, a new subcategory and
 * the way to delete it.
 *
 * {@link CategoryManageDialog} shows one at a time. It marks itself with `data-unsaved` while a change is not
 * saved, and then only Save and Cancel close it.
 * @param isAskedToFinish - Something else was pressed while this change is not saved.
 * @param onAddSubcategory - Opens the form for a new category inside this one. A subcategory has none.
 * @param onDelete - Opens the question of deletion. General has none, because it cannot be deleted.
 * @example
 * <CategoryEditor category={work} categories={categories} isAskedToFinish={false} onClose={close} />
 */
export function CategoryEditor({
  category,
  categories,
  isAskedToFinish,
  onAskToFinish,
  onClose,
  onAddSubcategory,
  onDelete,
}: {
  category: CategoryWithCount
  categories: CategoryWithCount[]
  isAskedToFinish: boolean
  /** Escape was pressed while a change is not saved. */
  onAskToFinish: () => void
  onClose: () => void
  onAddSubcategory?: () => void
  onDelete?: () => void
}) {
  const queryClient = useQueryClient()
  const isOpenRef = useRef(true)
  useInitialEffect(() => {
    isOpenRef.current = true
    return (): void => {
      isOpenRef.current = false
    }
  })
  const { updateMutation } = useCategoryMutations({
    isExplaining: () => isOpenRef.current,
  })
  const saveRef = useRef<HTMLButtonElement>(null)
  const [form, setForm] = useState({
    name: category.name,
    color: category.color,
    parentId: category.parentId,
    error: '',
    /** Whether the error is about the name and not about saving. */
    isNameWrong: false,
  })
  // The way out stands at the end of the form, and a phone may not show it.
  useUpdateEffect(() => {
    if (isAskedToFinish) saveRef.current?.focus()
  }, [isAskedToFinish])
  const hasChildren = categories.some(
    (candidate) => candidate.parentId === category.id,
  )
  // The same checks as for a new category, while the name is still being typed.
  const nameProblem = form.name.trim()
    ? categoryNameError(form.name, form.parentId, categories, category.id)
    : null
  const isUnsaved =
    form.name !== category.name ||
    form.color !== category.color ||
    form.parentId !== category.parentId
  const canSave =
    form.name.trim() !== '' && nameProblem === null && !updateMutation.isPending

  const save = async (): Promise<void> => {
    if (!canSave) return
    // Nothing to send, and nothing to take back.
    if (!isUnsaved) {
      onClose()
      return
    }
    setForm((current) => ({ ...current, error: '' }))
    const name = form.name.trim()
    // Only what was changed is sent, so a change that a Mac makes at the same time stays.
    const changed = (['name', 'color', 'parentId'] as const).filter(
      (field) => (field === 'name' ? name : form[field]) !== category[field],
    )
    const after = pick({ ...form, name }, changed)
    try {
      await updateMutation.mutateAsync({ id: category.id, data: after })
      setCategoryNotice(queryClient, {
        text: changed.includes('name')
          ? `${category.name} is called ${name} now.`
          : `${name} is saved.`,
        undo: {
          kind: 'edit',
          id: category.id,
          before: pick(category, changed),
          after,
        },
      })
      onClose()
    } catch (failure) {
      setForm((current) => ({
        ...current,
        error: categoryFormError(failure),
        isNameWrong: isNameRefusal(failure),
      }))
      if (saveRef.current && isFocusFree(saveRef.current))
        saveRef.current.focus()
    }
  }

  return (
    <div
      data-unsaved={isUnsaved ? '' : undefined}
      className="my-1 w-full space-y-3 rounded-lg border p-3"
      onKeyDown={(event) => {
        // An open list is outside this element and closes itself first.
        if (
          event.key !== 'Escape' ||
          isCategoryComposing(event) ||
          !(event.target instanceof Node) ||
          !event.currentTarget.contains(event.target)
        )
          return
        event.stopPropagation()
        if (isUnsaved) onAskToFinish()
        else onClose()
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
          // Typed on, it would be lost when the answer closes the form.
          readOnly={updateMutation.isPending}
          error={form.error || nameProblem}
          isNameWrong={form.error ? form.isNameWrong : nameProblem !== null}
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
      {category.isDefault ? (
        <p className="type-small text-muted-foreground">
          Lines without another category are kept here, so it keeps its name and
          cannot be deleted.
        </p>
      ) : (
        <div className="space-y-1.5">
          <p aria-hidden="true" className="text-sm font-medium">
            Inside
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
            <p className="type-small text-muted-foreground">
              It has categories inside, so it stays at the top level.
            </p>
          )}
          {form.parentId !== category.parentId && (
            <p className="type-small text-muted-foreground">
              Its finished lines move along.
            </p>
          )}
        </div>
      )}
      {category.isDefault && form.error ? (
        <p role="alert" className="text-sm text-destructive">
          {form.error}
        </p>
      ) : null}
      {isAskedToFinish && isUnsaved && !form.error ? (
        <p role="alert" className="text-sm text-destructive">
          This change is not saved. Save or cancel it first.
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          aria-label="Cancel editing"
        >
          Cancel
        </Button>
        <Button
          ref={saveRef}
          type="button"
          onClick={() => void save()}
          // Stays focusable, so that Escape still works after a failed try.
          aria-disabled={!canSave}
          className="aria-disabled:bg-primary/50 aria-disabled:cursor-not-allowed"
          aria-label="Save changes"
        >
          {updateMutation.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
      {onAddSubcategory || onDelete ? (
        <div className="flex flex-wrap gap-x-2 gap-y-1 border-t pt-2">
          {onAddSubcategory ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2"
              onClick={onAddSubcategory}
              aria-label={`Add subcategory to ${category.name}`}
            >
              <Plus aria-hidden="true" />
              Add subcategory
            </Button>
          ) : null}
          {onDelete ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={
                onAddSubcategory
                  ? 'ml-auto text-destructive'
                  : '-ml-2 text-destructive'
              }
              data-delete-category={category.id}
              onClick={onDelete}
              aria-label={`Delete ${getCategoryPath(category, categories)}`}
            >
              <Trash2 aria-hidden="true" />
              Delete
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
