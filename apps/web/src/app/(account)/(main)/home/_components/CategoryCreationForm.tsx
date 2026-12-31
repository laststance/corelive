'use client'

import { ORPCError } from '@orpc/client'
import { Check } from 'lucide-react'
import type * as React from 'react'
import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useCategoryMutations } from '@/hooks/useCategoryMutations'
import { getColorDotClass } from '@/lib/category-colors'
import { pickUnusedCategoryColor } from '@/lib/pickUnusedCategoryColor'
import { cn } from '@/lib/utils'
import {
  CATEGORY_COLORS,
  type CategoryColor,
  type CategoryWithCount,
} from '@/server/schemas/category'

/**
 * Blocks composition control keys before forms or cmdk treat them as commands.
 * @returns Whether the browser is composing, including Safari's 229 fallback.
 * @example
 * if (isCategoryComposing(event)) return
 */
export function isCategoryComposing(event: KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229
}

/**
 * Offers root destinations for organization forms, preventing third-level nesting.
 * @example
 * <CategoryParentSelect categories={categories} value={null} onChange={setParent} />
 */
export function CategoryParentSelect({
  categories,
  value,
  onChange,
  id,
  disabled = false,
}: {
  categories: CategoryWithCount[]
  value: number | null
  /** Connects a visible label; without one the control names itself. */
  id?: string
  onChange: (value: number | null) => void
  disabled?: boolean
}) {
  return (
    <Select
      value={value === null ? 'root' : String(value)}
      onValueChange={(selected) =>
        onChange(selected === 'root' ? null : Number(selected))
      }
      disabled={disabled}
    >
      <SelectTrigger
        id={id}
        aria-label={id ? undefined : 'Parent category'}
        className="w-full"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="root">None — main category</SelectItem>
        {categories
          .filter((category) => category.id > 0 && category.parentId === null)
          .map((category) => (
            <SelectItem key={category.id} value={String(category.id)}>
              {category.name}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  )
}

/**
 * The name of a category with its label and, right below, the reason why it cannot be saved.
 * Creating and editing a category use it, so both check and explain in the same way.
 * @param error - What is wrong with the name, or why it was not saved, or nothing.
 * @param isNameWrong - False when a good name could not be saved; then the field is not red.
 * @example <CategoryNameField label="Name" value="Work" error={null} onNameChange={setName} />
 */
export function CategoryNameField({
  label,
  error,
  isNameWrong = error !== null,
  onNameChange,
  ...props
}: Omit<React.ComponentProps<typeof Input>, 'id' | 'onChange'> & {
  label: string
  error: string | null
  isNameWrong?: boolean
  onNameChange: (name: string) => void
}) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        {...props}
        id={id}
        autoComplete="off"
        maxLength={30}
        aria-invalid={error && isNameWrong ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onNameChange(event.target.value)}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/**
 * Shows the six colors side by side. Creating and editing a category use it.
 * @example
 * <CategoryColorPicker value="blue" onChange={setColor} />
 */
export function CategoryColorPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: CategoryColor
  onChange: (color: CategoryColor) => void
  disabled?: boolean
}) {
  return (
    // Two rows on a touch screen, so that every color is wide enough for a finger.
    <div
      role="group"
      aria-label="Category color"
      className="pointer-coarse:grid-cols-3 grid grid-cols-6 gap-1"
    >
      {CATEGORY_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          disabled={disabled}
          onClick={() => onChange(color)}
          className={cn(
            'pointer-coarse:h-11 flex h-9 cursor-pointer items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
            value === color && 'bg-accent',
          )}
          title={color}
          aria-label={`Select ${color} color`}
          aria-pressed={value === color}
        >
          <span
            aria-hidden="true"
            className={cn(
              'flex size-5 items-center justify-center rounded-full',
              getColorDotClass(color),
            )}
          >
            {value === color ? (
              // The page color stands out on all six colors in light and in dark.
              <Check className="size-3.5 text-background" strokeWidth={3} />
            ) : null}
          </span>
        </button>
      ))}
    </div>
  )
}

/**
 * Checks local form input before submitting, leaving spelling and case untouched.
 * @returns A human-readable issue or null when the server can validate the write.
 * @example
 * categoryNameError('Work', null, categories) // 'A main category named "Work" already exists.'
 */
export function categoryNameError(
  name: string,
  parentId: number | null,
  categories: CategoryWithCount[],
  excludingId?: number,
): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Enter a category name.'
  if (trimmed.length > 30) return 'Use 30 characters or fewer.'
  if (
    categories.some(
      (category) =>
        category.id !== excludingId &&
        category.name.toLowerCase() === trimmed.toLowerCase() &&
        (category.parentId ?? null) === parentId,
    )
  )
    return `A ${parentId === null ? 'main category' : 'subcategory'} named "${trimmed}" already exists.`
  return null
}

/**
 * Displays server conflict messages while keeping transport errors actionable.
 * @returns User-facing explanation without implying an uncertain write rolled back.
 * @example
 * categoryFormError(new Error('fetch')) // 'Could not confirm the change. Check the refreshed list and retry.'
 */
export function categoryFormError(error: unknown): string {
  return error instanceof ORPCError
    ? error.message
    : 'Could not confirm the change. Check the refreshed list and retry.'
}

/**
 * Shared create form preserves input on failure and only reports a confirmed server category.
 * The "+" in the sidebar and "Manage categories" show the same form.
 * @param draftRef - Keeps a typed name while the form is closed, for a form that goes away with its popover.
 * @param onCreated - The sidebar closes its popover; management opens a fresh form.
 * @example
 * <CategoryCreationForm categories={categories} onCreated={closePopover} />
 */
export function CategoryCreationForm({
  categories,
  initialParentId = null,
  autoFocus = initialParentId !== null,
  draftRef,
  onCreated,
}: {
  categories: CategoryWithCount[]
  initialParentId?: number | null
  autoFocus?: boolean
  draftRef?: RefObject<string | null>
  onCreated: (category: CategoryWithCount) => void
}) {
  const formId = useId()
  const { createMutation } = useCategoryMutations()
  const isOpenRef = useRef(true)
  useInitialEffect(() => {
    isOpenRef.current = true
    return (): void => {
      isOpenRef.current = false
    }
  })
  const [form, setForm] = useState(() => ({
    name: draftRef?.current ?? '',
    parentId: initialParentId,
    // Null until the visitor picks one; the suggestion then follows the parent and the list.
    pickedColor: null as CategoryColor | null,
    error: '',
    // Whether the error is about saving and not about the name.
    isNameFine: false,
  }))
  const parent = categories.find(
    ({ id, parentId }) => id === form.parentId && parentId === null,
  )
  // Another tab can delete the chosen parent or move it below another category meanwhile.
  const isParentAvailable = form.parentId === null || parent !== undefined
  const color =
    form.pickedColor ?? parent?.color ?? pickUnusedCategoryColor(categories)
  const error = createMutation.isPending
    ? ''
    : (isParentAvailable ? '' : 'Choose an available main category.') ||
      form.error ||
      (form.name.trim()
        ? categoryNameError(form.name, form.parentId, categories)
        : null)
  const submit = async (): Promise<void> => {
    const validation = categoryNameError(form.name, form.parentId, categories)
    if (validation || createMutation.isPending || !isParentAvailable) {
      if (validation) setForm((current) => ({ ...current, error: validation }))
      return
    }
    setForm((current) => ({ ...current, error: '', isNameFine: false }))
    // It is on its way, so the next form starts empty. After a failure it waits again.
    if (draftRef) draftRef.current = null
    try {
      const category = await createMutation.mutateAsync({
        name: form.name.trim(),
        parentId: form.parentId,
        color,
      })
      // Server IDs alone can be used as writing destinations. A form that was closed meanwhile has no
      // say any more: a new one may be open in its place.
      if (category.id > 0 && isOpenRef.current) {
        onCreated({
          ...category,
          _count: { todos: 0 },
          recordCount: 0,
          completionCount: 0,
        })
        setForm((current) => ({
          ...current,
          name: '',
          pickedColor: null,
          error: '',
        }))
      }
    } catch (failure) {
      // Somebody who has typed or emptied the next form meanwhile has decided.
      if (draftRef) draftRef.current ??= form.name
      setForm((current) => ({
        ...current,
        error: categoryFormError(failure),
        isNameFine: !(
          failure instanceof ORPCError &&
          (failure.code === 'CONFLICT' || failure.code === 'BAD_REQUEST')
        ),
      }))
    }
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      onKeyDownCapture={(event) => {
        if (
          isCategoryComposing(event) &&
          (event.key === 'Enter' ||
            event.key === 'Escape' ||
            event.keyCode === 229)
        ) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
    >
      <CategoryNameField
        label="Category name"
        data-new-category-name
        autoFocus={autoFocus}
        value={form.name}
        error={error}
        isNameWrong={!form.isNameFine}
        disabled={createMutation.isPending}
        onNameChange={(name) => {
          if (draftRef) draftRef.current = name
          setForm((current) => ({
            ...current,
            name,
            error: '',
            isNameFine: false,
          }))
        }}
      />
      <div className="space-y-1.5">
        <Label htmlFor={`${formId}-parent`}>Parent category</Label>
        <CategoryParentSelect
          id={`${formId}-parent`}
          categories={categories}
          value={form.parentId}
          disabled={createMutation.isPending}
          onChange={(parentId) =>
            setForm((current) => ({
              ...current,
              parentId,
              error: '',
              isNameFine: false,
            }))
          }
        />
      </div>
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Color</p>
        <CategoryColorPicker
          value={color}
          disabled={createMutation.isPending}
          onChange={(pickedColor) =>
            setForm((current) => ({ ...current, pickedColor }))
          }
        />
      </div>
      <Button
        type="submit"
        className="w-full"
        disabled={
          !form.name.trim() ||
          !isParentAvailable ||
          Boolean(categoryNameError(form.name, form.parentId, categories)) ||
          createMutation.isPending
        }
      >
        {createMutation.isPending ? 'Creating…' : 'Create'}
      </Button>
    </form>
  )
}
