'use client'

import { CATEGORY_COLORS } from '@corelive/desktop-contract/category'
import {
  CATEGORY_NAME_MAX_LENGTH,
  normalizeCategoryName,
} from '@corelive/desktop-contract/category-validator'
import type { WorkspaceCommand } from '@corelive/desktop-contract/offline-workspace-v2'
import { createCategoryHierarchy } from '@corelive/live-editor/categoryHierarchy'
import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { pickUnusedCategoryColor } from '@corelive/live-editor/pickUnusedCategoryColor'
import { Button } from '@corelive/live-editor/ui/button'
import { useCallback, useId, useRef, useState } from 'react'

import { SelectField } from '../SelectField'

import {
  DEFAULT_CATEGORY_DESCRIPTION,
  categoryRefusalCopy,
  nameTakenCopy,
  type CategoryCommandOutcome,
} from './categoryCopy'
import { ColorDot } from './ColorDot'
import { focusOnMount } from './focusOnMount'
import { finishKeys } from './isApplePlatform'

/** The slice of a category the form needs. */
interface ManagedCategory {
  id: string
  name: string
  color: CategoryColor
  isDefault: boolean
  notesOnly: boolean
  parentId: string | null
  removed?: boolean
}

type CategoryColor = (typeof CATEGORY_COLORS)[number]
/** What the writer can choose in the form. */
interface CategoryFields {
  name: string
  color: CategoryColor
  parentId: string | null
  notesOnly: boolean
}
type CreateCommand = Extract<WorkspaceCommand, { type: 'categoryCreate' }>

/** What main accepts; the workspace then asks for 30 at most and says so. */
const NAME_LIMIT = 255

/** Reasons after which a command can have been saved all the same. */
const UNANSWERED: ReadonlySet<string> = new Set([
  'storage-failed',
  'worker-unavailable',
  'invalid-reply',
])

/** Reads the fields a saved command has set.
 * @example fieldsOf({ type: 'categoryRename', name: 'Plans', commandId, categoryId }) // => { name: 'Plans' }
 */
function fieldsOf(command: WorkspaceCommand): Partial<CategoryFields> {
  switch (command.type) {
    case 'categoryCreate': {
      const { name, color, parentId, notesOnly = false } = command
      return { name, color, parentId, notesOnly }
    }
    case 'categoryRename':
      return { name: command.name }
    case 'categoryRecolor':
      return { color: command.color }
    case 'categoryReparent':
      return { parentId: command.parentId }
    case 'categorySetNotesOnly':
      return { notesOnly: command.notesOnly }
    default:
      return {}
  }
}

/** Tells whether the writer changed a field since it was shown or saved.
 * @example isDifferent({ ...shown, name: 'Plans' }, shown) // => true
 */
const isDifferent = (now: CategoryFields, shown: CategoryFields): boolean =>
  now.name !== shown.name ||
  now.color !== shown.color ||
  now.parentId !== shown.parentId ||
  now.notesOnly !== shown.notesOnly

export type CategoryPanelMode =
  { kind: 'create'; initialName: string } | { kind: 'edit'; categoryId: string }

interface CategoryManagementPanelProps {
  mode: CategoryPanelMode
  categories: ManagedCategory[]
  /** Sends one command through main; resolves with the outcome, never throws for a refusal. */
  onCommand: (command: WorkspaceCommand) => Promise<CategoryCommandOutcome>
  /** Closes the form, also after a successful save when there is no {@link onSaved}. */
  onDone: () => void
  /** The last change was saved.
   * @param message - What became of a deleted category, which nobody can see in the list.
   */
  onSaved?: (message?: string) => void
  /** Says whether the form has a change that is not saved, so that nobody closes it over that change. */
  onChanged?: (isChanged: boolean) => void
}

/**
 * Create / edit / delete form for one category, shown in the picker footer.
 *
 * Works offline: each field becomes a main-process command. A refusal renders inline under the
 * form with `role="alert"`, keeps the form open and keeps the typed value. The default category
 * hides rename, move and delete and shows its description instead.
 *
 * @param props - Mode, the category list, the command sender and the close callback.
 * @example
 * <CategoryManagementPanel mode={{ kind: 'create', initialName: '' }} categories={list} onCommand={send} onDone={close} />
 */
export function CategoryManagementPanel({
  mode,
  categories,
  onCommand,
  onDone,
  onSaved = (): void => onDone(),
  onChanged,
}: CategoryManagementPanelProps) {
  /** The id of the category that Create makes, the same one for every try. */
  const [newId] = useState(() => crypto.randomUUID())
  /** A create whose answer never came. Only the same command again cannot make a second category. */
  const [unanswered, setUnanswered] = useState<CreateCommand | null>(null)
  // Set once Create has made the category: a second try then edits it.
  const [isCreated, setIsCreated] = useState(false)
  const targetId =
    mode.kind === 'edit' ? mode.categoryId : isCreated ? newId : null
  const target = categories.find((category) => category.id === targetId)
  const formId = useId()
  const [name, setName] = useState(
    mode.kind === 'create'
      ? mode.initialName.slice(0, NAME_LIMIT)
      : (target?.name ?? ''),
  )
  const [color, setColor] = useState(
    () => target?.color ?? pickUnusedCategoryColor(categories),
  )
  const [parentId, setParentId] = useState<string | null>(
    target?.parentId ?? null,
  )
  const [notesOnly, setNotesOnly] = useState(target?.notesOnly ?? false)
  /** What the form showed when it opened, or what it saved since. A field that differs is the writer's change. */
  const [shown, setShown] = useState<CategoryFields>({
    name,
    color: color,
    parentId,
    notesOnly,
  })
  const [destinationId, setDestinationId] = useState<string | null>(null)
  const [error, setError] = useState<{ text: string; isName: boolean } | null>(
    null,
  )
  const nameField = useRef<HTMLInputElement>(null)
  /**
   * Kinds of change without an answer. The store may still deliver such a command later, so the
   * next save sends that field again, even when the writer went back to the old value.
   */
  const [unsettled, setUnsettled] = useState<
    ReadonlySet<WorkspaceCommand['type']>
  >(new Set())
  const [busy, setBusy] = useState(false)
  /** The form replaces the button that opened it, so it takes the focus once. */
  const openWithFocus = useCallback((field: HTMLInputElement | null) => {
    nameField.current = field
    focusOnMount(field)
  }, [])
  const live = categories.filter((category) => !category.removed)
  const roots = live.filter(
    (category) => category.parentId === null && category.id !== target?.id,
  )
  const isDefault = target?.isDefault === true
  const hasChildren = live.some((category) => category.parentId === target?.id)
  const { ordered, paths } = createCategoryHierarchy(live)
  const destinations = ordered.filter((category) => category.id !== target?.id)
  // A category that was chosen can be deleted while the form is open. The lists do not show it any more.
  const destination = destinations.find(({ id }) => id === destinationId)
  const chosenParentId =
    parentId === shown.parentId || roots.some(({ id }) => id === parentId)
      ? parentId
      : null

  const isChanged = isDifferent({ name, color, parentId, notesOnly }, shown)
  useCycleEffect(() => onChanged?.(isChanged), [isChanged])

  /** Finds the category that has the typed name in the chosen place, whatever its capitals, like the website.
   * Two such names can be there already, for example from another Mac. So a name and a place that the writer
   * left alone are never refused. The workspace itself only refuses the same capitals. What the writer left
   * alone can also have changed elsewhere since, and Save keeps that.
   * @example const taken = findTaken() // => the category “General” for a new “general”
   */
  const findTaken = (): ManagedCategory | undefined => {
    const fold = (text: string): string =>
      normalizeCategoryName(text).toLowerCase()
    const isNameKept =
      targetId !== null &&
      normalizeCategoryName(name) === normalizeCategoryName(shown.name)
    const isPlaceKept = targetId !== null && chosenParentId === shown.parentId
    if (isNameKept && isPlaceKept) return undefined
    const nextName = (isNameKept && target?.name) || name
    const nextParentId =
      isPlaceKept && target ? target.parentId : chosenParentId
    return live.find(
      (category) =>
        // A try without an answer can have made this very category.
        category.id !== (targetId ?? newId) &&
        category.parentId === nextParentId &&
        fold(category.name) === fold(nextName),
    )
  }

  /** Shows why a command was refused; the form stays open and keeps what was typed.
   * @example explain(command, outcome)
   */
  const explain = (
    command: WorkspaceCommand,
    { reason, detail }: { reason: string; detail?: string },
  ): void => {
    const typedName = ('name' in command && command.name) || name
    // A detail names another category, so then the typed name is not the one to change.
    const isName =
      detail === undefined &&
      (reason === 'name-taken-local' || reason === 'invalid-name')
    setError({
      text:
        isName && reason === 'name-taken-local'
          ? nameTakenCopy(typedName.trim(), chosenParentId)
          : categoryRefusalCopy(reason, typedName, detail),
      isName,
    })
    if (isName) nameField.current?.focus()
  }

  /** Sends commands one after another and closes the form after the last one.
   * @example await send(editsSince(target.id, shown))
   */
  const send = async (
    commands: WorkspaceCommand[],
    message?: string,
  ): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      for (const command of commands) {
        const outcome = await onCommand(command)
        const isUnanswered = !outcome.ok && UNANSWERED.has(outcome.reason)
        // A refusal settles only its own command: one before it can still be without an answer.
        if (outcome.ok || isUnanswered)
          setUnsettled((current) => {
            const next = new Set(current)
            if (isUnanswered) next.add(command.type)
            else next.delete(command.type)
            return next
          })
        if (command.type === 'categoryCreate')
          setUnanswered(isUnanswered ? command : null)
        if (!outcome.ok) {
          explain(command, outcome)
          return
        }
        if (command.type === 'categoryCreate') setIsCreated(true)
        setShown((current) => ({ ...current, ...fieldsOf(command) }))
      }
      // Letters that were typed into the name since the press would go away with the form. After a deletion, there is
      // no name any more.
      const isTypedOn =
        message === undefined &&
        nameField.current !== null &&
        nameField.current.value !== name
      if (!isTypedOn) onSaved(message)
    } finally {
      setBusy(false)
    }
  }

  /** Lists a command for each field that the writer changed. A field that they left alone keeps what others gave it.
   * @param categoryId - The category to edit.
   * @param before - The values the form showed or sent before.
   * @example const commands = editsSince(target.id, shown)
   */
  const editsSince = (
    categoryId: string,
    before: CategoryFields,
  ): WorkspaceCommand[] => {
    const identity = (): { commandId: string; categoryId: string } => ({
      commandId: crypto.randomUUID(),
      categoryId,
    })
    const commands: WorkspaceCommand[] = []
    if (!isDefault && (name !== before.name || unsettled.has('categoryRename')))
      commands.push({ type: 'categoryRename', ...identity(), name })
    if (color !== before.color || unsettled.has('categoryRecolor'))
      commands.push({
        type: 'categoryRecolor',
        ...identity(),
        color: color,
      })
    if (
      !isDefault &&
      // The place that was deleted is no choice of the writer; another window may have moved the category since.
      ((parentId !== before.parentId && chosenParentId !== before.parentId) ||
        unsettled.has('categoryReparent'))
    )
      commands.push({
        type: 'categoryReparent',
        ...identity(),
        parentId: chosenParentId,
      })
    if (notesOnly !== before.notesOnly || unsettled.has('categorySetNotesOnly'))
      commands.push({ type: 'categorySetNotesOnly', ...identity(), notesOnly })
    return commands
  }

  /** Makes the category, or finds out what became of a first try without an answer.
   * @example await create()
   */
  const create = async (): Promise<void> => {
    const command: CreateCommand = {
      type: 'categoryCreate',
      commandId: crypto.randomUUID(),
      categoryId: newId,
      name,
      color: color,
      parentId: chosenParentId,
      notesOnly,
    }
    if (!unanswered) return send([command])
    setBusy(true)
    setError(null)
    // The same command again cannot make a second category.
    const outcome = await onCommand(unanswered)
    if (outcome.ok) {
      const made = { ...shown, ...fieldsOf(unanswered) }
      setUnanswered(null)
      setIsCreated(true)
      setShown(made)
      return send(editsSince(newId, made))
    }
    // It was never made, so what the form shows now counts.
    if (!UNANSWERED.has(outcome.reason)) return send([command])
    explain(unanswered, outcome)
    setBusy(false)
  }

  // Said while it is typed, and not after a press. A pasted name is not cut without a word.
  const isNameTooLong = name.trim().length > CATEGORY_NAME_MAX_LENGTH
  const nameError = isNameTooLong
    ? `${name.trim().length} characters. A name has at most ${CATEGORY_NAME_MAX_LENGTH}.`
    : error?.isName
      ? error.text
      : null

  const submit = (): void => {
    const taken = findTaken()
    if (taken) {
      setError({
        text: nameTakenCopy(taken.name, taken.parentId),
        isName: true,
      })
      nameField.current?.focus()
      return
    }
    if (mode.kind === 'create' && !isCreated) {
      void create()
      return
    }
    // The list can be read later than the category was made.
    const editedId = target?.id ?? (isCreated ? newId : null)
    if (!editedId) return
    const commands = editsSince(editedId, shown)
    if (!commands.length) {
      onDone()
      return
    }
    void send(commands)
  }

  const remove = (): void => {
    if (!target || !destination) return
    void send(
      [
        {
          type: 'categoryDelete',
          commandId: crypto.randomUUID(),
          categoryId: target.id,
          destinationId: destination.id,
        },
      ],
      `“${target.name}” was deleted. Its writing is in ${paths.get(destination.id) ?? destination.name}.`,
    )
  }

  // Deleted in another window, by an agent, or by a press here whose answer was lost.
  if (mode.kind === 'edit' && !target)
    return (
      <div className="flex flex-col items-start gap-2 p-3 text-sm">
        <p role="status">This category is not on this Mac any more.</p>
        <Button type="button" size="sm" variant="outline" onClick={onDone}>
          Close
        </Button>
      </div>
    )

  return (
    <form
      aria-label={mode.kind === 'create' ? 'New category' : 'Edit category'}
      className="flex flex-col gap-2 p-3 text-sm"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <h2
        // The default category has no field for its name, which would take the focus.
        ref={isDefault ? focusOnMount : undefined}
        tabIndex={-1}
        className="w-fit rounded text-[15px] font-medium wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {mode.kind === 'create' ? 'New category' : `Edit ${target?.name}`}
      </h2>
      {isDefault ? (
        <p id={`${formId}-default`} className="text-muted-foreground">
          {DEFAULT_CATEGORY_DESCRIPTION}
        </p>
      ) : (
        <>
          <label htmlFor={`${formId}-name`}>Name</label>
          <input
            ref={openWithFocus}
            id={`${formId}-name`}
            value={name}
            maxLength={NAME_LIMIT}
            onChange={(event) => {
              setName(event.target.value)
              // It is about the name before.
              if (error?.isName) setError(null)
            }}
            aria-invalid={nameError !== null}
            aria-describedby={nameError ? `${formId}-name-error` : undefined}
            className="h-9 rounded-md border border-control-border bg-background px-2 aria-invalid:border-destructive"
          />
          {nameError && (
            <p
              id={`${formId}-name-error`}
              role="alert"
              className="text-destructive"
            >
              {nameError}
            </p>
          )}
        </>
      )}
      <label htmlFor={`${formId}-color`}>Color</label>
      <SelectField
        id={`${formId}-color`}
        value={color}
        start={<ColorDot color={color} />}
        className="pl-8"
        onChange={(event) => {
          const chosen = CATEGORY_COLORS.find(
            (option) => option === event.target.value,
          )
          if (chosen) setColor(chosen)
        }}
      >
        {CATEGORY_COLORS.map((option) => (
          <option key={option} value={option}>
            {`${option[0]?.toUpperCase()}${option.slice(1)}`}
          </option>
        ))}
      </SelectField>
      {!isDefault && !hasChildren && (
        <>
          <label htmlFor={`${formId}-parent`}>Inside</label>
          <SelectField
            id={`${formId}-parent`}
            value={chosenParentId ?? ''}
            onChange={(event) => {
              setParentId(event.target.value || null)
              // The name can be free in the other place.
              if (error?.isName) setError(null)
            }}
          >
            <option value="">Top level</option>
            {roots.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </SelectField>
        </>
      )}
      <label className="flex items-start gap-2 py-1">
        <input
          type="checkbox"
          checked={notesOnly}
          onChange={(event) => setNotesOnly(event.target.checked)}
          aria-describedby={`${formId}-notes`}
          className="mt-0.5 size-4 shrink-0 accent-primary"
        />
        <span>
          For notes
          <span
            id={`${formId}-notes`}
            className="block text-xs text-muted-foreground"
          >
            {finishKeys()} starts a new line here. No line is finished.
          </span>
        </span>
      </label>
      {error && !(error.isName && !isDefault) && (
        <p role="alert" className="text-destructive">
          {error.text}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={busy || isNameTooLong}
          // The focus stays in the name until the note of the new category takes it, like in `CategoryList` (#481).
          onMouseDown={(event) => {
            if (targetId === null) event.preventDefault()
          }}
        >
          {targetId === null ? 'Create' : 'Save'}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onDone}>
          Cancel
        </Button>
      </div>
      {mode.kind === 'edit' && target && !isDefault && (
        <div className="mt-2 flex flex-col gap-2 border-t pt-2">
          <label htmlFor={`${formId}-destination`}>
            Move its writing to, then delete
          </label>
          <SelectField
            id={`${formId}-destination`}
            value={destination?.id ?? ''}
            onChange={(event) => setDestinationId(event.target.value || null)}
          >
            <option value="">Choose a category</option>
            {destinations.map((category) => (
              <option key={category.id} value={category.id}>
                {paths.get(category.id)}
              </option>
            ))}
          </SelectField>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="self-start text-destructive hover:text-destructive"
            disabled={busy || !destination}
            onClick={remove}
          >
            Delete category
          </Button>
        </div>
      )}
    </form>
  )
}
