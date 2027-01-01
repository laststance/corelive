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
import { cn } from '@/lib/utils'
import type { CategoryWithCount } from '@/server/schemas/category'

import {
  CategoryColorPicker,
  CircleColorNote,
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

/** Says what a change did, the most telling part first. It names every part, because Undo takes all of them back.
 * @param name - The name before the change.
 * @param after - What was changed, as it is now.
 * @example describeChange('Garden', { parentId: 2 }, categories) // => 'Garden is in Work now.'
 * @example describeChange('Garden', { name: 'Yard', color: 'rose' }, categories) // => 'Garden is called Yard now. It has a new color.'
 */
function describeChange(
  name: string,
  after: ReturnType<typeof pick>,
  categories: readonly CategoryWithCount[],
): string {
  const parent = categories.find(({ id }) => id === after.parentId)
  // Without a change there is no notice, so the words for that are never read.
  const [first = 'is as it was', ...others] = [
    after.name !== undefined && `is called ${after.name} now`,
    after.parentId !== undefined &&
      (parent ? `is in ${parent.name} now` : 'is at the top level now'),
    after.color !== undefined && 'has a new color',
  ].filter((part) => part !== false)
  return others.length > 0
    ? `${name} ${first}. It ${others.join(' and ')}.`
    : `${name} ${first}.`
}

/**
 * Everything about one category, opened in the place of its row: name, color, parent, a new subcategory and
 * the way to delete it.
 *
 * {@link CategoryManageDialog} shows one at a time. It marks itself with `data-unsaved` while a change is not
 * saved, and then only Save and Cancel close it.
 * @param askedToFinish - How often something else was pressed while this change is not saved.
 * @param isAlone - It stands alone in the window of EXP+. So it needs no frame, and says what its color is for there.
 * @param onAddSubcategory - Opens the form for a new category inside this one. A subcategory has none.
 * @param onDelete - Opens the question of deletion. General has none, because it cannot be deleted.
 * @example
 * <CategoryEditor category={work} categories={categories} askedToFinish={0} onClose={close} />
 */
export function CategoryEditor({
  category,
  categories,
  askedToFinish,
  isAlone = false,
  onClose,
  onAddSubcategory,
  onDelete,
}: {
  category: CategoryWithCount
  categories: CategoryWithCount[]
  askedToFinish: number
  isAlone?: boolean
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
  const cancelRef = useRef<HTMLButtonElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [form, setForm] = useState({
    name: category.name,
    color: category.color,
    parentId: category.parentId,
    error: '',
    /** Whether the error is about the name and not about saving. */
    isNameWrong: false,
  })
  /** How the category was when the form opened. A Mac can change it meanwhile, and that is no change of this person. */
  const [opened] = useState(category)
  const hasChildren = categories.some(
    (candidate) => candidate.parentId === category.id,
  )
  // The same checks as for a new category, while the name is still being typed.
  const nameProblem = form.name.trim()
    ? categoryNameError(form.name, form.parentId, categories, category.id)
    : null
  const isUnsaved =
    form.name !== opened.name ||
    form.color !== opened.color ||
    form.parentId !== opened.parentId
  const canSave =
    form.name.trim() !== '' && nameProblem === null && !updateMutation.isPending

  // The way out stands at the end of the form, and a phone may not show it. A name that cannot be saved
  // comes first. After a failure another try may fail too, so Cancel is the next step.
  useUpdateEffect(() => {
    if (askedToFinish === 0) return
    const next = canSave ? saveRef : nameRef
    ;(form.error ? cancelRef : next).current?.focus()
  }, [askedToFinish])
  // The last category opens below the edge of the list.
  useInitialEffect(() => {
    rootRef.current?.scrollIntoView({ block: 'nearest' })
  })

  const save = async (): Promise<void> => {
    if (!form.name.trim())
      setForm((current) => ({
        ...current,
        error: categoryNameError('', null, categories) ?? '',
        isNameWrong: true,
      }))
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
      (field) => (field === 'name' ? name : form[field]) !== opened[field],
    )
    // Only spaces were typed.
    if (changed.length === 0) {
      onClose()
      return
    }
    const after = pick({ ...form, name }, changed)
    const before = pick(opened, changed)
    try {
      await updateMutation.mutateAsync({
        id: category.id,
        data: after,
        // What a Mac has changed meanwhile is not written over, and Undo has the right values to go back to.
        expected: before,
      })
      setCategoryNotice(queryClient, {
        text: describeChange(category.name, after, categories),
        undo: {
          kind: 'edit',
          id: category.id,
          before,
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
      ref={rootRef}
      data-unsaved={isUnsaved ? '' : undefined}
      className={cn(
        'w-full scroll-m-1 space-y-3',
        !isAlone && 'my-1 rounded-lg border p-3',
      )}
    >
      {category.isDefault ? (
        <p className="text-sm font-medium">{category.name}</p>
      ) : (
        <CategoryNameField
          ref={nameRef}
          label="Name"
          autoFocus
          value={form.name}
          // Typed on, it would be lost when the answer closes the form.
          readOnly={updateMutation.isPending}
          error={(form.isNameWrong && form.error) || nameProblem}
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
        {isAlone ? <CircleColorNote /> : null}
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
          {form.parentId !== opened.parentId && (
            <p className="type-small text-muted-foreground">
              Its finished lines move along.
            </p>
          )}
        </div>
      )}
      {/* Not about the name, so it stands beside Save. */}
      {form.error && !form.isNameWrong ? (
        <p role="alert" className="text-sm text-destructive">
          {form.error}
        </p>
      ) : null}
      {askedToFinish > 0 && isUnsaved && !updateMutation.isPending ? (
        <p role="alert" className="text-sm text-destructive">
          {canSave
            ? 'This change is not saved. Save or cancel it first.'
            : 'This change cannot be saved like this. Change the name, or cancel.'}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button
          ref={cancelRef}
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
          className="aria-disabled:cursor-not-allowed aria-disabled:bg-primary/50"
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
