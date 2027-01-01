'use client'

import { ORPCError } from '@orpc/client'
import { useQueryClient } from '@tanstack/react-query'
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
import { setCategoryNotice } from '@/lib/categoryNotice'
import { pickUnusedCategoryColor } from '@/lib/pickUnusedCategoryColor'
import { cn } from '@/lib/utils'
import {
  CATEGORY_COLORS,
  type CategoryColor,
  type CategoryWithCount,
} from '@/server/schemas/category'

import { categoryFormError } from './categoryFormError'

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
        aria-label={id ? undefined : 'Inside'}
        className="w-full"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="root">Top level</SelectItem>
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
 * Whether the server refused the name itself, so that the field turns red. A good name that could not be
 * saved stays as it is. Creating and editing a category ask it.
 * @example isNameRefusal(new ORPCError('CONFLICT')) // => true
 */
export function isNameRefusal(error: unknown): boolean {
  return (
    error instanceof ORPCError &&
    (error.code === 'CONFLICT' || error.code === 'BAD_REQUEST')
  )
}

/**
 * Shared create form preserves input on failure and only reports a confirmed server category.
 * The "+" in the sidebar and "Manage categories" show the same form.
 * @param draftRef - Keeps a typed name while the form is closed, for a form that goes away with its popover.
 * @param onCreated - The sidebar closes its popover; management goes back to its button.
 * @param onCancel - Shows a Cancel button. The popover of the sidebar has none: a press beside it closes it.
 * @example
 * <CategoryCreationForm categories={categories} onCreated={closePopover} />
 */
export function CategoryCreationForm({
  categories,
  initialParentId = null,
  autoFocus = initialParentId !== null,
  draftRef,
  onCreated,
  onCancel,
}: {
  categories: CategoryWithCount[]
  initialParentId?: number | null
  autoFocus?: boolean
  draftRef?: RefObject<string | null>
  onCreated: (category: CategoryWithCount) => void
  onCancel?: () => void
}) {
  const formId = useId()
  const queryClient = useQueryClient()
  const isOpenRef = useRef(true)
  const { createMutation } = useCategoryMutations({
    // A form that was closed meanwhile cannot say it.
    isExplaining: () => isOpenRef.current,
  })
  const formRef = useRef<HTMLFormElement>(null)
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
      setCategoryNotice(queryClient, {
        text: `${category.name} is added.`,
        undo: { kind: 'create', id: category.id, name: category.name },
      })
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
        isNameFine: !isNameRefusal(failure),
      }))
      // The fields were off while it was sent, so the focus has no place. The name can be typed on.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body)
          formRef.current
            ?.querySelector<HTMLElement>('[data-new-category-name]')
            ?.focus()
      })
    }
  }

  return (
    <form
      ref={formRef}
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
        <Label htmlFor={`${formId}-parent`}>Inside</Label>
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
      <div className="flex gap-2">
        {onCancel ? (
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : null}
        <Button
          type="submit"
          className="flex-1"
          disabled={
            !form.name.trim() ||
            !isParentAvailable ||
            Boolean(categoryNameError(form.name, form.parentId, categories)) ||
            createMutation.isPending
          }
        >
          {createMutation.isPending ? 'Creating…' : 'Create'}
        </Button>
      </div>
    </form>
  )
}
