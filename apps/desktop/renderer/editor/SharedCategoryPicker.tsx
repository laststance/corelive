'use client'

import type { CategoryColor } from '@corelive/desktop-contract/category'
import type { WorkspaceCommand } from '@corelive/desktop-contract/offline-workspace-v2'
import {
  createCategoryHierarchy,
  searchCategoryHierarchy,
} from '@corelive/live-editor/categoryHierarchy'
import { cn } from '@corelive/live-editor/cn'
import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { isEditorComposing } from '@corelive/live-editor/keep-line'
import { Button } from '@corelive/live-editor/ui/button'
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from '@corelive/live-editor/ui/command'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@corelive/live-editor/ui/popover'
import { Check, ChevronDown, ChevronLeft, Plus, Settings2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'

import type { CategoryCommandOutcome } from './categoryCopy'
import {
  CategoryManagementPanel,
  type CategoryPanelMode,
} from './CategoryManagementPanel'
import { ColorDot } from './ColorDot'
import { focusOnMount } from './focusOnMount'

export interface PickerCategory {
  id: string
  name: string
  parentId?: string | null
  color?: CategoryColor
  isDefault?: boolean
  notesOnly?: boolean
  createdAt?: Date | string
  removed?: boolean
}

interface SharedCategoryPickerProps {
  categories: PickerCategory[]
  activeCategoryId: string | null
  onCategoryValueChange: (value: string) => void
  isLoading?: boolean
  isError?: boolean
  onRetry?: () => void
  /**
   * Sends one category command to main (create/rename/recolor/reparent/delete, D4). When set,
   * the footer offers Create and Manage, which work offline.
   */
  onCategoryCommand?: (
    command: WorkspaceCommand,
  ) => Promise<CategoryCommandOutcome>
  /** A new category was made and is selected now, so the writer goes on in its note. */
  onCreated?: () => void
  triggerRef?: React.RefObject<HTMLButtonElement | null>
  /**
   * Trigger name for an active category that `categories` leaves out on purpose (a migration
   * placeholder): it stays named on the trigger but is never offered for selection or editing.
   */
  unlistedActiveCategoryName?: string
}

/**
 * Lets writing surfaces search parent/child paths, create categories and open their shared manager.
 *
 * @param categories - Current category rows; pending IDs remain visible but unselectable.
 * @param unlistedActiveCategoryName - Trigger name when the active category is deliberately absent from `categories`.
 * @example
 * <SharedCategoryPicker categories={categories} activeCategoryId="0b1f…" onCategoryValueChange={setCategory} />
 */
export function SharedCategoryPicker({
  categories,
  activeCategoryId,
  unlistedActiveCategoryName,
  onCategoryValueChange,
  isLoading = false,
  isError = false,
  onRetry,
  onCategoryCommand,
  onCreated,
  triggerRef: externalTriggerRef,
}: SharedCategoryPickerProps) {
  const internalTriggerRef = useRef<HTMLButtonElement>(null)
  const triggerRef = externalTriggerRef ?? internalTriggerRef
  const [state, setState] = useState<{
    open: boolean
    query: string
    /** `manage` lists categories to edit; the others are the inline forms. */
    panel: CategoryPanelMode | 'manage' | null
  }>({ open: false, query: '', panel: null })
  const menu = useRef<HTMLDivElement>(null)
  // A menu that opens again while it fades out is still the same one, so no field of it is new and takes the focus.
  useCycleEffect(() => {
    if (state.open) menu.current?.querySelector('input')?.focus()
  }, [state.open])
  /** What became of a deleted category, above the list that it is missing from. */
  const [notice, setNotice] = useState<string | null>(null)
  /** The menu closes because a new category was made, so the focus is in its note and does not go back to the button. */
  const isCreated = useRef(false)
  const hierarchy = useMemo(
    () => createCategoryHierarchy(categories),
    [categories],
  )
  const matching = useMemo(
    () => searchCategoryHierarchy(categories, state.query),
    [categories, state.query],
  )
  const active =
    activeCategoryId === null ? undefined : hierarchy.byId.get(activeCategoryId)
  // An unlisted active category (a migration placeholder) keeps its name on the trigger only.
  const activePath = active
    ? (hierarchy.paths.get(active.id) ?? active.name)
    : (unlistedActiveCategoryName ?? 'No categories')
  const activeParent = active?.parentId
    ? hierarchy.byId.get(active.parentId)
    : undefined
  const openAction = (action: 'create' | 'manage'): void => {
    // The forms stay inside the popover so a refusal can keep the typed value (DA8).
    setState((current) => ({
      ...current,
      panel:
        action === 'create'
          ? { kind: 'create', initialName: current.query.trim() }
          : 'manage',
    }))
  }
  // A finished create already selected the new category in main; closing returns to the list.
  const closePanel = (): void =>
    setState((current) => ({ ...current, panel: null }))
  return (
    <>
      <Popover
        open={state.open}
        onOpenChange={(open) => {
          setNotice(null)
          isCreated.current = false
          setState((current) => ({
            ...current,
            open,
            query: open ? '' : current.query,
            panel: null,
          }))
        }}
      >
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            variant="ghost"
            role="combobox"
            aria-expanded={state.open}
            aria-label={`Writing category: ${activePath}`}
            title={activePath}
            className="max-w-full min-w-0 shrink gap-2 px-3 text-[15px] aria-expanded:bg-accent"
          >
            <span className="flex min-w-0 items-center gap-1">
              {activeParent && (
                <span className="max-w-16 truncate font-normal text-muted-foreground max-[400px]:hidden">
                  {activeParent.name} /
                </span>
              )}
              <span className="min-w-0 truncate">
                {active?.removed
                  ? `${active.name} (deleted)`
                  : (active?.name ??
                    unlistedActiveCategoryName ??
                    (isLoading ? 'Loading categories…' : 'No categories'))}
              </span>
            </span>
            <ChevronDown
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          ref={menu}
          align="start"
          collisionPadding={8}
          onInteractOutside={(event) => {
            // Radix counts a press on the button as one outside of the menu, and then Escape gives the focus back to nothing.
            if (
              event.target instanceof Node &&
              triggerRef.current?.contains(event.target)
            )
              event.preventDefault()
          }}
          onCloseAutoFocus={(event) => {
            // It comes a moment after the menu is gone. When that is open again, the focus stays there.
            if (menu.current) event.preventDefault()
            if (!isCreated.current) return
            isCreated.current = false
            event.preventDefault()
            setState((current) => ({ ...current, panel: null }))
          }}
          onEscapeKeyDown={(event) => {
            if (event.isComposing || event.keyCode === 229)
              event.preventDefault()
          }}
          className="max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1rem)] scroll-py-3 overflow-y-auto p-0"
          onFocus={({ target }) => {
            // Tab goes from the last control back to the first without scrolling to it. A click must not
            // scroll: the button would move away before the pointer is released.
            if (target.matches(':focus-visible'))
              target.scrollIntoView({ block: 'nearest' })
          }}
          onKeyDownCapture={(event) => {
            if (
              isEditorComposing(event) &&
              (event.key === 'Enter' ||
                event.key === 'Escape' ||
                event.keyCode === 229)
            ) {
              event.preventDefault()
              event.stopPropagation()
            }
          }}
        >
          {state.panel === 'manage' ? (
            <div className="p-1">
              <div className="flex items-center gap-1 pb-1">
                <Button
                  ref={focusOnMount}
                  variant="ghost"
                  size="icon"
                  aria-label="Back"
                  title="Back"
                  onClick={closePanel}
                >
                  <ChevronLeft aria-hidden="true" />
                </Button>
                <h2 className="text-sm font-medium">Manage categories</h2>
              </div>
              {hierarchy.ordered
                .filter((category) => !category.removed)
                .map((category) => (
                  <Button
                    key={category.id}
                    variant="ghost"
                    className="h-auto min-h-9 w-full justify-start text-left font-normal whitespace-normal pointer-coarse:min-h-11"
                    onClick={() =>
                      setState((current) => ({
                        ...current,
                        panel: { kind: 'edit', categoryId: category.id },
                      }))
                    }
                  >
                    <ColorDot color={category.color} />
                    {hierarchy.paths.get(category.id) ?? category.name}
                  </Button>
                ))}
            </div>
          ) : state.panel && onCategoryCommand ? (
            <CategoryManagementPanel
              key={
                state.panel.kind === 'edit' ? state.panel.categoryId : 'create'
              }
              mode={state.panel}
              categories={categories.map((category) => ({
                id: category.id,
                name: category.name,
                color: category.color ?? 'blue',
                isDefault: category.isDefault ?? false,
                notesOnly: category.notesOnly ?? false,
                parentId: category.parentId ?? null,
                removed: category.removed,
              }))}
              onCommand={onCategoryCommand}
              onDone={closePanel}
              onSaved={
                state.panel.kind === 'create'
                  ? (): void => {
                      isCreated.current = true
                      // The form stays while the menu fades out: the list would take the focus from the note.
                      setState((current) => ({ ...current, open: false }))
                      onCreated?.()
                    }
                  : (message): void => {
                      setNotice(message ?? null)
                      closePanel()
                    }
              }
            />
          ) : (
            <Command
              label="Search categories"
              shouldFilter={false}
              className="h-auto max-h-[min(24rem,var(--radix-popover-content-available-height))] min-h-0"
            >
              {notice && (
                <p role="status" className="px-3 pt-3 text-xs">
                  {notice}
                </p>
              )}
              <CommandInput
                // Also after a form, whose button went away with it.
                ref={focusOnMount}
                placeholder="Search categories…"
                aria-label="Search categories"
                value={state.query}
                onValueChange={(query) =>
                  setState((current) => ({ ...current, query }))
                }
              />
              <CommandList
                className="flex max-h-none min-h-0 flex-1 flex-col overflow-hidden [&_[cmdk-list-sizer]]:flex [&_[cmdk-list-sizer]]:min-h-0 [&_[cmdk-list-sizer]]:flex-1 [&_[cmdk-list-sizer]]:flex-col" // Keep category actions visible while the category list scrolls.
              >
                <div className="min-h-0 flex-1 overflow-y-auto">
                  {isLoading && (
                    <p
                      role="status"
                      className="p-3 text-sm text-muted-foreground"
                    >
                      Loading categories…
                    </p>
                  )}
                  {isError && (
                    <div role="alert" className="p-3 text-sm">
                      Could not load categories.
                      {onRetry && (
                        <Button variant="ghost" onClick={onRetry}>
                          Retry
                        </Button>
                      )}
                    </div>
                  )}
                  {!isLoading && !isError && matching.length === 0 && (
                    <p className="p-3 text-sm text-muted-foreground">
                      {state.query.trim()
                        ? 'No matching categories.'
                        : 'No categories yet.'}
                    </p>
                  )}
                  {matching.map((category) => (
                    <CommandItem
                      key={category.id}
                      value={`category:${category.id}`}
                      aria-label={hierarchy.paths.get(category.id)}
                      aria-description={
                        category.id === activeCategoryId
                          ? 'Current writing category'
                          : undefined
                      }
                      className={cn(
                        'min-h-9 break-words pointer-coarse:min-h-11',
                        !state.query.trim() && category.parentId ? 'pl-6' : '',
                      )}
                      onSelect={() => {
                        onCategoryValueChange(category.id)
                        setState((current) => ({ ...current, open: false }))
                      }}
                    >
                      <ColorDot color={category.color} />
                      <span className="min-w-0 flex-1 whitespace-normal">
                        {state.query.trim()
                          ? hierarchy.paths.get(category.id)
                          : category.name}
                        {category.removed && ' (deleted)'}
                      </span>
                      {category.id === activeCategoryId && (
                        <>
                          <Check className="size-4 shrink-0" />
                          <span className="sr-only">
                            Current writing category
                          </span>
                        </>
                      )}
                    </CommandItem>
                  ))}
                </div>
                {hierarchy.ordered.length === 1 && (
                  <p className="px-3 pb-2.5 type-small text-muted-foreground">
                    Each category has a note of its own, such as one for work
                    and one for home.
                  </p>
                )}
                <div className="shrink-0 border-t p-1">
                  {onCategoryCommand && (
                    <CommandItem
                      value="action:create"
                      className="min-h-9 pointer-coarse:min-h-11"
                      onSelect={() => openAction('create')}
                    >
                      <Plus className="size-4" />
                      New category…
                    </CommandItem>
                  )}
                  {onCategoryCommand && (
                    <CommandItem
                      value="action:manage"
                      className="min-h-9 pointer-coarse:min-h-11"
                      onSelect={() => openAction('manage')}
                    >
                      <Settings2 className="size-4" />
                      Manage categories…
                    </CommandItem>
                  )}
                </div>
              </CommandList>
            </Command>
          )}
        </PopoverContent>
      </Popover>
    </>
  )
}
