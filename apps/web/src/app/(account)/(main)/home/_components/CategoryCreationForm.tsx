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
import { match } from 'ts-pattern'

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
import { useUpdateEffect } from '@/hooks/use-update-effect'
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

/** The longest name of a category. */
const NAME_LENGTH = 30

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
  triggerId,
  disabled = false,
}: {
  categories: CategoryWithCount[]
  value: number | null
  /** Connects a visible label, so that a press on it opens the control. */
  triggerId?: string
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
      <SelectTrigger id={triggerId} aria-label="Inside" className="w-full">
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
 * @example <CategoryNameField label="Name" value="Work" error={null} onNameChange={setName} />
 */
export function CategoryNameField({
  label,
  error,
  onNameChange,
  ...props
}: Omit<React.ComponentProps<typeof Input>, 'id' | 'onChange'> & {
  label: string
  error: string | null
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
        maxLength={NAME_LENGTH}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onNameChange(event.target.value)}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {/* The field takes no more, and a pasted name would end without a word. */}
      {String(props.value).length >= NAME_LENGTH ? (
        <p className="type-small text-muted-foreground">
          A name has {NAME_LENGTH} characters at most.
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
      className="grid grid-cols-6 gap-1 pointer-coarse:grid-cols-3"
    >
      {CATEGORY_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          disabled={disabled}
          onClick={() => onChange(color)}
          className={cn(
            'flex h-9 cursor-pointer items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:h-11',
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

/** Says what the color of a category is for, on the page whose circles have a color of another meaning.
 * @example <CircleColorNote />
 */
export function CircleColorNote() {
  return (
    <p className="type-small text-muted-foreground">
      For the dot beside the name. The color of a circle shows how many lines it
      has.
    </p>
  )
}

/**
 * Checks local form input before submitting, leaving spelling and case untouched.
 * @returns A human-readable issue or null when the server can validate the write.
 * @example
 * categoryNameError('work', null, categories) // 'There is a category called Work at the top level already.'
 */
export function categoryNameError(
  name: string,
  parentId: number | null,
  categories: CategoryWithCount[],
  excludingId?: number,
): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Enter a category name.'
  if (trimmed.length > NAME_LENGTH) return 'Use 30 characters or fewer.'
  const taken = categories.find(
    (category) =>
      category.id !== excludingId &&
      category.name.toLowerCase() === trimmed.toLowerCase() &&
      (category.parentId ?? null) === parentId,
  )
  if (!taken) return null
  // As it is written there, or nobody finds "work" in a list that has "Work".
  return parentId === null
    ? `There is a category called ${taken.name} at the top level already.`
    : `There is a category called ${taken.name} in there already.`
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
 * @param onCancel - Throws the typed name away and closes the form.
 * @param askedToFinish - How often something else was pressed while a name is typed; the form then says what is missing.
 * @param isAlone - It stands alone in the window of EXP+, and says what its color is for there.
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
  askedToFinish = 0,
  isAlone = false,
}: {
  categories: CategoryWithCount[]
  initialParentId?: number | null
  autoFocus?: boolean
  draftRef?: RefObject<string | null>
  onCreated: (category: CategoryWithCount) => void
  onCancel?: () => void
  askedToFinish?: number
  isAlone?: boolean
}) {
  const formId = useId()
  const queryClient = useQueryClient()
  const isOpenRef = useRef(true)
  const { createMutation } = useCategoryMutations({
    // A form that was closed meanwhile cannot say it.
    isExplaining: () => isOpenRef.current,
  })
  const formRef = useRef<HTMLFormElement>(null)
  /** Cancel was pressed while the name was on its way; a late failure must not bring it back. */
  const isThrownAway = useRef(false)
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
  /** The color that is on its way; the list has the new category already and would suggest the next one. */
  const [sentColor, setSentColor] = useState<CategoryColor | null>(null)
  const color =
    (createMutation.isPending ? sentColor : null) ??
    form.pickedColor ??
    parent?.color ??
    pickUnusedCategoryColor(categories)
  const nameError = createMutation.isPending
    ? null
    : (!form.isNameFine && form.error) ||
      (form.name.trim()
        ? categoryNameError(form.name, form.parentId, categories)
        : null)
  /** What is not about the name stands beside the buttons. */
  const failure = match({
    isPending: createMutation.isPending,
    isParentAvailable,
  })
    .with({ isPending: true }, () => null)
    .with(
      { isParentAvailable: false },
      () =>
        'The category under “Inside” cannot be used any more. Choose another one.',
    )
    .otherwise(() => (form.isNameFine && form.error) || null)
  const canCreate =
    isParentAvailable &&
    !createMutation.isPending &&
    categoryNameError(form.name, form.parentId, categories) === null
  const cancelRef = useRef<HTMLButtonElement>(null)
  const createRef = useRef<HTMLButtonElement>(null)
  // The way out stands at the end of the form, and a phone may not show it. A name that cannot be used comes first.
  // After a failure another try may fail too, so Cancel is the next step.
  useUpdateEffect(() => {
    if (askedToFinish === 0) return
    if (form.error || !isParentAvailable) cancelRef.current?.focus()
    else if (canCreate) createRef.current?.focus()
    else
      formRef.current
        ?.querySelector<HTMLElement>('[data-new-category-name]')
        ?.focus()
  }, [askedToFinish])
  const submit = async (): Promise<void> => {
    const validation = categoryNameError(form.name, form.parentId, categories)
    if (validation || createMutation.isPending || !isParentAvailable) {
      if (validation) setForm((current) => ({ ...current, error: validation }))
      return
    }
    setForm((current) => ({ ...current, error: '', isNameFine: false }))
    setSentColor(color)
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
        undo: {
          kind: 'create',
          id: category.id,
          after: {
            name: category.name,
            color: category.color,
            parentId: category.parentId,
          },
        },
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
      if (draftRef && !isThrownAway.current) draftRef.current ??= form.name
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
      // On its way to the server, nothing is lost by going on.
      data-unsaved={
        form.name.trim() && !createMutation.isPending ? '' : undefined
      }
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
        label="Name"
        data-new-category-name
        autoFocus={autoFocus}
        value={form.name}
        error={nameError}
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
        <p className="text-sm font-medium">Color</p>
        <CategoryColorPicker
          value={color}
          disabled={createMutation.isPending}
          onChange={(pickedColor) =>
            setForm((current) => ({ ...current, pickedColor }))
          }
        />
        {isAlone ? <CircleColorNote /> : null}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${formId}-parent`}>Inside</Label>
        <CategoryParentSelect
          triggerId={`${formId}-parent`}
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
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      {askedToFinish > 0 && form.name.trim() && !createMutation.isPending ? (
        <p role="alert" className="text-sm text-destructive">
          {canCreate
            ? 'This category is not created yet. Create or cancel it first.'
            : 'This category cannot be created like this. Change it, or cancel.'}
        </p>
      ) : null}
      <div className="flex gap-2">
        {onCancel ? (
          <Button
            ref={cancelRef}
            type="button"
            variant="outline"
            className="flex-1"
            onClick={() => {
              isThrownAway.current = true
              onCancel()
            }}
          >
            Cancel
          </Button>
        ) : null}
        <Button
          ref={createRef}
          type="submit"
          className="flex-1"
          disabled={!canCreate}
        >
          {createMutation.isPending ? 'Creating…' : 'Create'}
        </Button>
      </div>
    </form>
  )
}
